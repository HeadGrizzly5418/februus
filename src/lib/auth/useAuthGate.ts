import { useCallback, useEffect, useRef, useState } from 'react'
import { activateAccess, fetchAuthConfig, verifySession } from './authClient'
import { fetchDeviceId } from './deviceId'
import { clearStoredSession, loadStoredSession, saveStoredSession } from './authStorage'
import { clearAdminMessage, peekAdminMessage } from './authRemoteAction'
import type { AuthConfigSnapshot, AuthSession } from './types'

export type AuthGatePhase = 'loading' | 'required' | 'authenticated'

export function useAuthGate(legalAccepted = true) {
  const [phase, setPhase] = useState<AuthGatePhase>('loading')
  const [config, setConfig] = useState<AuthConfigSnapshot | null>(null)
  const [session, setSession] = useState<AuthSession | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [adminNotice, setAdminNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const configRef = useRef(config)
  configRef.current = config

  const showLoginGate = useCallback(() => {
    setSession(null)
    setPhase(configRef.current?.enabled ? 'required' : 'authenticated')
  }, [])

  const logout = useCallback(async () => {
    await clearStoredSession()
    setSession(null)
    setPhase(config?.enabled ? 'required' : 'authenticated')
  }, [config?.enabled])

  const refresh = useCallback(async () => {
    setPhase('loading')
    setError(null)
    const cfg = await fetchAuthConfig()
    setConfig(cfg)
    if (!cfg.enabled) {
      setSession(null)
      setPhase('authenticated')
      return
    }
    const stored = await loadStoredSession()
    if (stored?.token) {
      const deviceId = await fetchDeviceId()
      const user = await verifySession(cfg.apiUrl, stored.token, deviceId)
      if (user) {
        const next = { token: stored.token, user }
        setSession(next)
        setPhase('authenticated')
        return
      }
      await clearStoredSession()
    }
    const adminMsg = peekAdminMessage()
    if (adminMsg) {
      setAdminNotice(adminMsg)
      setError(adminMsg)
      clearAdminMessage()
    }
    setSession(null)
    setPhase('required')
  }, [])

  useEffect(() => {
    if (!legalAccepted) {
      setPhase('loading')
      return
    }
    void refresh()
  }, [refresh, legalAccepted])

  useEffect(() => {
    const onAdminAction = (e: Event) => {
      const detail = (e as CustomEvent<{ message?: string }>).detail
      const msg =
        detail?.message?.trim() ||
        peekAdminMessage()?.trim() ||
        'Доступ отозван администратором.'
      clearAdminMessage()
      setAdminNotice(msg)
      setError(msg)
      showLoginGate()
      void clearStoredSession()
    }
    window.addEventListener('februus:admin-action', onAdminAction)
    return () => window.removeEventListener('februus:admin-action', onAdminAction)
  }, [showLoginGate])

  async function login(email: string, code: string): Promise<boolean> {
    if (!config?.apiUrl) return false
    setBusy(true)
    setError(null)
    setAdminNotice(null)
    const res = await activateAccess(config.apiUrl, email.trim(), code)
    setBusy(false)
    if (!res.ok) {
      setError(res.message || mapAuthError(res.error))
      return false
    }
    await saveStoredSession(res.data)
    setSession(res.data)
    setPhase('authenticated')
    return true
  }

  return { phase, config, session, error, adminNotice, busy, login, logout, refresh }
}

function mapAuthError(code: string): string {
  switch (code) {
    case 'user_not_found':
      return 'Сначала оставьте заявку на сайте Februus.'
    case 'invalid_code':
      return 'Неверный или просроченный код доступа.'
    case 'device_mismatch':
      return 'Этот доступ уже активирован на другом компьютере. Код привязан к одному ПК.'
    case 'device_unavailable':
      return 'Не удалось определить этот компьютер. Перезапустите Februus.'
    case 'blocked':
      return 'Доступ заблокирован. Напишите разработчику.'
    case 'network_error':
    case 'no_net_bridge':
      return 'Нет связи с сервером авторизации. Проверьте интернет и auth.config.json.'
    default:
      return 'Не удалось войти. Попробуйте снова.'
  }
}
