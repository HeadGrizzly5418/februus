import { clearStoredSession } from './authStorage'

export type AdminRemoteCommand = 'logout' | 'wipe_data' | 'wipe_app'

export type AdminActionPayload = {
  blocked?: boolean
  command?: AdminRemoteCommand | string
  message?: string
}

let handling = false

export async function handleAdminAction(
  action: AdminActionPayload | null | undefined,
  apiUrl?: string,
  token?: string,
): Promise<'none' | 'logout' | 'wiped'> {
  if (!action || handling) return 'none'
  const commandRaw = String(action.command || (action.blocked ? 'logout' : '')).trim()
  if (!commandRaw || commandRaw === 'none') {
    if (action.blocked) {
      await forceLogout(action.message)
      return 'logout'
    }
    return 'none'
  }

  const command = commandRaw as AdminRemoteCommand
  handling = true
  try {
    const message = action.message || 'Действие администратора.'
    const bridge = window.februus?.auth?.executeRemoteCommand
    if (bridge) {
      const result = await bridge({ command, message })
      if (result.ok && (result.logout || command === 'logout')) {
        await forceLogout(message)
        if (token && apiUrl) void ackCommand(apiUrl, token, command)
        return 'logout'
      }
      if (result.ok && (command === 'wipe_data' || command === 'wipe_app')) {
        await forceLogout(message)
        if (token && apiUrl) void ackCommand(apiUrl, token, command)
        return 'wiped'
      }
    } else if (command === 'logout' || action.blocked) {
      await forceLogout(message)
      return 'logout'
    }
    return 'none'
  } finally {
    handling = false
  }
}

async function forceLogout(message?: string): Promise<void> {
  await clearStoredSession()
  if (message) {
    try {
      sessionStorage.setItem('februus_admin_message', message)
    } catch {
      /* ignore */
    }
  }
  window.dispatchEvent(new CustomEvent('februus:admin-action', { detail: { message } }))
}

async function ackCommand(apiUrl: string, token: string, command: string): Promise<void> {
  const deviceRes = await window.februus?.auth?.getDeviceId?.()
  const deviceId = deviceRes?.ok ? deviceRes.deviceId : ''
  const net = window.februus?.net
  if (!net || !deviceId) return
  try {
    await Promise.race([
      net.fetch(`${apiUrl.replace(/\/$/, '')}/api/auth/ack-command`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Device-Id': deviceId,
        },
        body: JSON.stringify({ command }),
      }),
      new Promise((_, reject) => {
        setTimeout(() => reject(new Error('ack_timeout')), 4000)
      }),
    ])
  } catch {
    /* не блокируем UI из-за ack */
  }
}

export function peekAdminMessage(): string | null {
  try {
    return sessionStorage.getItem('februus_admin_message')
  } catch {
    return null
  }
}

export function clearAdminMessage(): void {
  try {
    sessionStorage.removeItem('februus_admin_message')
  } catch {
    /* ignore */
  }
}
