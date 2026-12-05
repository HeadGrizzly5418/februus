import fs from 'node:fs'
import path from 'node:path'

export interface AuthConfig {
  required: boolean
  apiUrl: string
  landingUrl: string
  skipInDev: boolean
}

const FALLBACK: AuthConfig = {
  required: false,
  apiUrl: 'http://localhost:8787',
  landingUrl: 'http://localhost:3000/landing/#access',
  skipInDev: true,
}

function configCandidates(): string[] {
  return [
    path.join(__dirname, '..', 'auth.config.json'),
    path.join(__dirname, '..', '..', 'auth.config.json'),
    path.join(process.cwd(), 'auth.config.json'),
  ]
}

export function loadAuthConfig(): AuthConfig {
  for (const p of configCandidates()) {
    try {
      if (!fs.existsSync(p)) continue
      const raw = JSON.parse(fs.readFileSync(p, 'utf8')) as { auth?: Partial<AuthConfig> }
      const auth = raw.auth ?? {}
      return {
        required: Boolean(auth.required),
        apiUrl: String(auth.apiUrl || FALLBACK.apiUrl).replace(/\/$/, ''),
        landingUrl: String(auth.landingUrl || FALLBACK.landingUrl),
        skipInDev: auth.skipInDev !== false,
      }
    } catch {
      /* try next */
    }
  }
  return FALLBACK
}

/** В dev-сборке auth можно отключить через skipInDev. */
export function isAuthGateEnabled(config: AuthConfig, packaged: boolean): boolean {
  if (!config.required) return false
  if (!packaged && config.skipInDev) return false
  return true
}
