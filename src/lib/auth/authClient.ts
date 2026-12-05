import type { AuthConfigSnapshot, AuthSession, AuthUser } from './types'
import { fetchDeviceId } from './deviceId'
import type { AdminActionPayload } from './authRemoteAction'

type JsonResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; message?: string; adminAction?: AdminActionPayload }

type ApiErrorBody = {
  ok?: boolean
  error?: string
  message?: string
  adminAction?: AdminActionPayload
}

function parseApiBody(raw: string): ApiErrorBody | null {
  if (!raw) return null
  try {
    return JSON.parse(raw) as ApiErrorBody
  } catch {
    return null
  }
}

async function authFetch<T>(
  apiUrl: string,
  path: string,
  init?: { method?: string; body?: unknown; token?: string; deviceId?: string | null },
): Promise<JsonResult<T>> {
  const net = window.februus?.net
  if (!net) return { ok: false, error: 'no_net_bridge' }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (init?.token) headers.Authorization = `Bearer ${init.token}`
  if (init?.deviceId) headers['X-Device-Id'] = init.deviceId

  const res = await net.fetch(`${apiUrl}${path}`, {
    method: init?.method ?? 'GET',
    headers,
    body: init?.body != null ? JSON.stringify(init.body) : undefined,
  })

  const rawBody = 'body' in res ? res.body : ''
  const parsed = parseApiBody(rawBody)

  if (!res.ok) {
    return {
      ok: false,
      error: parsed?.error || res.error || 'network_error',
      message: parsed?.message,
      adminAction: parsed?.adminAction,
    }
  }

  if (!parsed) return { ok: false, error: 'invalid_json' }

  if (!parsed.ok) {
    return {
      ok: false,
      error: parsed.error || 'request_failed',
      message: parsed.message,
      adminAction: parsed.adminAction,
    }
  }

  return { ok: true, data: parsed as T }
}

async function applyAuthFailure(
  res: { error: string; message?: string; adminAction?: AdminActionPayload },
  apiUrl?: string,
  token?: string,
): Promise<void> {
  const action =
    res.adminAction ||
    (res.error === 'blocked' || res.error === 'unauthorized' || res.error === 'not_active'
      ? {
          blocked: true,
          command: 'logout' as const,
          message: res.message || 'Сессия завершена администратором.',
        }
      : null)
  if (!action) return
  const { handleAdminAction } = await import('./authRemoteAction')
  await handleAdminAction(action, apiUrl, token)
}

export async function fetchAuthConfig(): Promise<AuthConfigSnapshot> {
  const bridge = window.februus?.auth
  if (bridge?.getConfig) return bridge.getConfig()
  return {
    required: false,
    enabled: false,
    apiUrl: 'http://localhost:8787',
    landingUrl: 'http://localhost:3000/landing/#access',
  }
}

export async function verifySession(
  apiUrl: string,
  token: string,
  deviceId?: string | null,
): Promise<AuthUser | null> {
  const res = await authFetch<{ user: AuthUser; adminAction?: { command?: string; message?: string; blocked?: boolean } }>(
    apiUrl,
    '/api/auth/me',
    { token, deviceId },
  )
  if (!res.ok) {
    await applyAuthFailure(res, apiUrl, token)
    return null
  }
  if (res.data.adminAction) {
    const { handleAdminAction } = await import('./authRemoteAction')
    await handleAdminAction(res.data.adminAction, apiUrl, token)
    return null
  }
  return res.data.user
}

export async function activateAccess(
  apiUrl: string,
  email: string,
  code: string,
): Promise<JsonResult<AuthSession>> {
  const deviceId = await fetchDeviceId()
  if (!deviceId) return { ok: false, error: 'device_unavailable', message: 'Не удалось определить этот компьютер.' }
  const res = await authFetch<{ token: string; user: AuthUser }>(apiUrl, '/api/auth/activate', {
    method: 'POST',
    body: { email, code, deviceId },
  })
  if (!res.ok) return res
  return {
    ok: true,
    data: { token: res.data.token, user: res.data.user },
  }
}

export function normalizeCodeInput(code: string): string {
  return code.trim().toUpperCase().replace(/\s+/g, '')
}
