import type { AuthSession, AuthUser } from './types'

const TOKEN_KEY = 'februus-auth-token'
const USER_KEY = 'februus-auth-user'

export async function loadStoredSession(): Promise<AuthSession | null> {
  const api = window.februus?.secrets
  if (!api) return null
  const [tokenRes, userRes] = await Promise.all([api.get(TOKEN_KEY), api.get(USER_KEY)])
  if (!tokenRes.ok || !userRes.ok) return null
  const token = tokenRes.value?.trim()
  if (!token) return null
  let user: AuthUser | null = null
  try {
    if (userRes.value) user = JSON.parse(userRes.value) as AuthUser
  } catch {
    user = null
  }
  if (!user?.email) return { token, user: { email: '', name: '', status: 'active' } }
  return { token, user }
}

export async function saveStoredSession(session: AuthSession): Promise<void> {
  const api = window.februus?.secrets
  if (!api) return
  await api.set(TOKEN_KEY, session.token)
  await api.set(USER_KEY, JSON.stringify(session.user))
}

export async function clearStoredSession(): Promise<void> {
  const api = window.februus?.secrets
  if (!api) return
  await api.remove(TOKEN_KEY)
  await api.remove(USER_KEY)
}
