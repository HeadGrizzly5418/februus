export interface AuthUser {
  email: string
  name: string
  status: string
}

export interface AuthConfigSnapshot {
  required: boolean
  enabled: boolean
  apiUrl: string
  landingUrl: string
}

export interface AuthSession {
  token: string
  user: AuthUser
}
