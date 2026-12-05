import { createContext, useContext, type ReactNode } from 'react'
import type { AuthConfigSnapshot, AuthSession } from './types'

export interface AuthContextValue {
  enabled: boolean
  session: AuthSession | null
  config: AuthConfigSnapshot | null
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({
  value,
  children,
}: {
  value: AuthContextValue
  children: ReactNode
}) {
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue | null {
  return useContext(AuthContext)
}
