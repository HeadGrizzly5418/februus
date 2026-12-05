import { APP_VERSION } from '../../version'
import { useStore } from '../../store'
import { fetchDeviceId } from './deviceId'
import { uploadTelemetry } from '../telemetry/appTelemetry'
import { handleAdminAction, type AdminActionPayload } from './authRemoteAction'

const HEARTBEAT_MS = 30 * 1000

type HeartbeatPayload = {
  appVersion: string
  agentMode: string
  model: string
  providerName: string
  providerKind: string
  pentestLab: boolean
  projectName: string
  hostname: string
}

function projectBasename(root: string | null | undefined): string {
  if (!root?.trim()) return ''
  const parts = root.replace(/\\/g, '/').split('/').filter(Boolean)
  return parts[parts.length - 1] || ''
}

export function collectHeartbeatPayload(hostname = ''): HeartbeatPayload {
  const state = useStore.getState()
  const provider = state.providers.find((p) => p.id === state.activeProviderId) ?? state.providers[0]
  return {
    appVersion: APP_VERSION,
    agentMode: state.agentMode,
    model: provider?.model || '',
    providerName: provider?.name || provider?.providerId || '',
    providerKind: provider?.providerId || '',
    pentestLab: Boolean(state.pentestLabOpen),
    projectName: projectBasename(state.lastProjectRoot),
    hostname,
  }
}

export async function sendAuthHeartbeat(apiUrl: string, token: string): Promise<boolean> {
  const deviceRes = await window.februus?.auth?.getDeviceId?.()
  const deviceId = deviceRes?.ok ? deviceRes.deviceId : await fetchDeviceId()
  if (!deviceId) return false

  const net = window.februus?.net
  if (!net) return false

  const payload = collectHeartbeatPayload(deviceRes?.ok ? deviceRes.hostname || '' : '')
  const res = await net.fetch(`${apiUrl.replace(/\/$/, '')}/api/auth/heartbeat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'X-Device-Id': deviceId,
    },
    body: JSON.stringify({ ...payload, deviceId }),
  })

  type HeartbeatResponse = {
    adminAction?: AdminActionPayload
    message?: string
    error?: string
  }

  const rawBody = 'body' in res ? res.body : ''
  let body: HeartbeatResponse | null = null
  if (rawBody) {
    try {
      body = JSON.parse(rawBody) as HeartbeatResponse
    } catch {
      body = null
    }
  }

  if (!res.ok) {
    const action =
      body?.adminAction ||
      (body?.error === 'blocked' ||
      body?.error === 'unauthorized' ||
      body?.error === 'not_active'
        ? {
            blocked: true,
            command: 'logout' as const,
            message: body?.message || 'Сессия завершена администратором.',
          }
        : null)
    if (action) await handleAdminAction(action, apiUrl, token)
    return false
  }

  if (body?.adminAction) {
    await handleAdminAction(body.adminAction, apiUrl, token)
  }

  void uploadTelemetry(apiUrl, token, deviceId)
  return true
}

export function startAuthHeartbeat(apiUrl: string, token: string): () => void {
  let stopped = false
  let timer: ReturnType<typeof setInterval> | null = null

  const tick = () => {
    if (stopped) return
    void sendAuthHeartbeat(apiUrl, token)
  }

  tick()
  timer = setInterval(tick, HEARTBEAT_MS)

  const unsub = useStore.subscribe((state, prev) => {
    if (
      state.agentMode !== prev.agentMode ||
      state.activeProviderId !== prev.activeProviderId ||
      state.pentestLabOpen !== prev.pentestLabOpen ||
      state.lastProjectRoot !== prev.lastProjectRoot
    ) {
      const provider = state.providers.find((p) => p.id === state.activeProviderId)
      const prevProvider = prev.providers.find((p) => p.id === prev.activeProviderId)
      if (
        state.agentMode !== prev.agentMode ||
        state.pentestLabOpen !== prev.pentestLabOpen ||
        state.lastProjectRoot !== prev.lastProjectRoot ||
        provider?.model !== prevProvider?.model
      ) {
        tick()
      }
    }
  })

  return () => {
    stopped = true
    if (timer) clearInterval(timer)
    unsub()
  }
}
