/**
 * API keys: safeStorage (electron) + legacy localStorage fallback.
 */

import type { ProviderConfig } from '../types'

const SECRETS_LS_KEY = 'februus-secrets-v1'
const providerSecretKey = (providerConfigId: string) => `provider:${providerConfigId}`

const inMemorySecrets = new Map<string, string>()
let hydrateStarted = false

function loadSecretsFromStorage(): void {
  if (typeof localStorage === 'undefined') return
  try {
    const raw = localStorage.getItem(SECRETS_LS_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw) as Record<string, string>
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string' && v.length > 0) inMemorySecrets.set(k, v)
      }
    }
  } catch {
    /* ignore */
  }
}

function persistSecretsToStorage(): void {
  if (typeof localStorage === 'undefined') return
  try {
    if (inMemorySecrets.size === 0) {
      localStorage.removeItem(SECRETS_LS_KEY)
      return
    }
    const obj: Record<string, string> = {}
    for (const [k, v] of inMemorySecrets) obj[k] = v
    localStorage.setItem(SECRETS_LS_KEY, JSON.stringify(obj))
  } catch {
    /* ignore */
  }
}

loadSecretsFromStorage()

/**
 * Загрузить ключи из safeStorage и мигрировать legacy localStorage.
 */
export async function hydrateSecretsFromSafeStorage(): Promise<void> {
  if (hydrateStarted) return
  if (typeof window === 'undefined' || !window.februus?.secrets) {
    // Preload может быть ещё не готов — не блокируем повторную попытку.
    return
  }
  hydrateStarted = true

  const avail = await window.februus.secrets.available()
  if (!avail.ok || !avail.available) return

  const list = await window.februus.secrets.list()
  if (list.ok && list.keys.length > 0) {
    for (const key of list.keys) {
      if (!key.startsWith('provider:')) continue
      const providerId = key.slice('provider:'.length)
      const got = await window.februus.secrets.get(key)
      if (got.ok && got.value) inMemorySecrets.set(providerId, got.value)
    }
    return
  }

  // Миграция legacy → safeStorage
  const legacy = [...inMemorySecrets.entries()]
  if (legacy.length === 0) return
  for (const [providerId, apiKey] of legacy) {
    await window.februus.secrets.set(providerSecretKey(providerId), apiKey)
  }
  localStorage.removeItem(SECRETS_LS_KEY)
}

export function getProviderApiKey(p: ProviderConfig): string | undefined {
  const fromShim = inMemorySecrets.get(p.id)
  if (fromShim) return fromShim
  const legacy = (p as unknown as { apiKey?: unknown }).apiKey
  if (typeof legacy === 'string' && legacy.length > 0) {
    inMemorySecrets.set(p.id, legacy)
    void persistAndSyncSecret(p.id, legacy)
    return legacy
  }
  return undefined
}

export function setProviderApiKey(providerConfigId: string, apiKey: string | undefined): void {
  if (apiKey && apiKey.length > 0) inMemorySecrets.set(providerConfigId, apiKey)
  else inMemorySecrets.delete(providerConfigId)
  void persistAndSyncSecret(providerConfigId, apiKey)
}

export function clearProviderApiKey(providerConfigId: string): void {
  inMemorySecrets.delete(providerConfigId)
  void persistAndSyncSecret(providerConfigId, undefined)
}

async function persistAndSyncSecret(
  providerConfigId: string,
  apiKey: string | undefined,
): Promise<void> {
  if (window.februus?.secrets) {
    const avail = await window.februus.secrets.available()
    if (avail.ok && avail.available) {
      const key = providerSecretKey(providerConfigId)
      if (apiKey && apiKey.length > 0) {
        await window.februus.secrets.set(key, apiKey)
      } else {
        await window.februus.secrets.remove(key)
      }
      return
    }
  }
  persistSecretsToStorage()
}
