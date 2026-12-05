import { useAuth } from '../lib/auth/AuthContext'
import { useAuthHeartbeat } from '../lib/auth/useAuthHeartbeat'

export function AuthHeartbeatBridge() {
  const auth = useAuth()
  useAuthHeartbeat(auth?.session ?? null, auth?.config ?? null, Boolean(auth?.enabled))
  return null
}
