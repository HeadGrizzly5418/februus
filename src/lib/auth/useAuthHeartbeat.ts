import { useEffect } from 'react'
import { startAuthHeartbeat } from './authHeartbeat'
import type { AuthConfigSnapshot, AuthSession } from './types'

export function useAuthHeartbeat(
  session: AuthSession | null,
  config: AuthConfigSnapshot | null,
  enabled: boolean,
) {
  useEffect(() => {
    if (!enabled || !session?.token || !config?.apiUrl) return
    return startAuthHeartbeat(config.apiUrl, session.token)
  }, [enabled, session?.token, config?.apiUrl])
}
