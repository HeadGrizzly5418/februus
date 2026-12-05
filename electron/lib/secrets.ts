import { app, safeStorage } from 'electron'
import path from 'node:path'
import fs from 'node:fs/promises'

// ----- Types -----

interface SecretsFile {
  version: 1
  entries: Record<string, string> // value = base64 of encrypted blob
}

export type SecretsResult<T> =
  | ({ ok: true } & T)
  | { ok: false; code: SecretsErrorCode; error?: string }

export type SecretsErrorCode =
  | 'no_encryption'
  | 'io_error'
  | 'corrupt'
  | 'invalid_key'

const FILE_VERSION = 1

// ----- Internal state -----

let cached: SecretsFile | null = null
let writeQueue: Promise<unknown> = Promise.resolve()

function secretsFilePath(): string {
  return path.join(app.getPath('userData'), 'secrets.json')
}

function isValidKey(key: unknown): key is string {
  return typeof key === 'string' && key.length > 0 && key.length <= 512
}

function emptyFile(): SecretsFile {
  return { version: FILE_VERSION, entries: {} }
}

async function readFromDisk(): Promise<SecretsFile> {
  const fp = secretsFilePath()
  try {
    const raw = await fs.readFile(fp, 'utf8')
    const parsed = JSON.parse(raw) as unknown
    if (
      parsed &&
      typeof parsed === 'object' &&
      (parsed as SecretsFile).version === FILE_VERSION &&
      typeof (parsed as SecretsFile).entries === 'object' &&
      (parsed as SecretsFile).entries !== null
    ) {
      // shallow validate entries values are strings
      const entries = (parsed as SecretsFile).entries
      const clean: Record<string, string> = {}
      for (const [k, v] of Object.entries(entries)) {
        if (typeof v === 'string') clean[k] = v
      }
      return { version: FILE_VERSION, entries: clean }
    }
    return emptyFile()
  } catch (err: any) {
    if (err && err.code === 'ENOENT') return emptyFile()
    // Corrupted JSON or read error — start with empty in-memory state but
    // do NOT overwrite the file until something is written.
    return emptyFile()
  }
}

async function ensureLoaded(): Promise<SecretsFile> {
  if (!cached) cached = await readFromDisk()
  return cached
}

async function writeToDisk(state: SecretsFile): Promise<void> {
  const fp = secretsFilePath()
  const tmp = `${fp}.tmp`
  await fs.mkdir(path.dirname(fp), { recursive: true })
  const body = JSON.stringify(state)
  await fs.writeFile(tmp, body, 'utf8')
  await fs.rename(tmp, fp)
}

// Serialize all writes through a single chain so concurrent set/remove calls
// don't race on the JSON file.
function enqueueWrite<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(fn, fn)
  writeQueue = next.catch(() => {})
  return next
}

// ----- Public API -----

export function isEncryptionAvailable(): boolean {
  try {
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}

export async function setSecret(
  key: string,
  plaintext: string,
): Promise<SecretsResult<{}>> {
  if (!isValidKey(key)) return { ok: false, code: 'invalid_key' }
  if (typeof plaintext !== 'string') return { ok: false, code: 'invalid_key' }
  if (!isEncryptionAvailable()) return { ok: false, code: 'no_encryption' }

  return enqueueWrite(async () => {
    try {
      const state = await ensureLoaded()
      const encrypted = safeStorage.encryptString(plaintext)
      state.entries[key] = Buffer.from(encrypted).toString('base64')
      await writeToDisk(state)
      return { ok: true } as const
    } catch (err: any) {
      return { ok: false, code: 'io_error', error: err?.message ?? String(err) } as const
    }
  })
}

export async function getSecret(
  key: string,
): Promise<SecretsResult<{ value: string | null }>> {
  if (!isValidKey(key)) return { ok: false, code: 'invalid_key' }
  if (!isEncryptionAvailable()) return { ok: false, code: 'no_encryption' }
  try {
    const state = await ensureLoaded()
    const enc = state.entries[key]
    if (typeof enc !== 'string') return { ok: true, value: null }
    try {
      const buf = Buffer.from(enc, 'base64')
      const plain = safeStorage.decryptString(buf)
      return { ok: true, value: plain }
    } catch (err: any) {
      // Single entry failed to decrypt (e.g. ciphertext corrupted or
      // OS keyring rotated). Other entries remain intact and accessible.
      return { ok: false, code: 'corrupt', error: err?.message ?? String(err) }
    }
  } catch (err: any) {
    return { ok: false, code: 'io_error', error: err?.message ?? String(err) }
  }
}

export async function removeSecret(key: string): Promise<SecretsResult<{}>> {
  if (!isValidKey(key)) return { ok: false, code: 'invalid_key' }
  return enqueueWrite(async () => {
    try {
      const state = await ensureLoaded()
      if (!(key in state.entries)) return { ok: true } as const
      delete state.entries[key]
      await writeToDisk(state)
      return { ok: true } as const
    } catch (err: any) {
      return { ok: false, code: 'io_error', error: err?.message ?? String(err) } as const
    }
  })
}

export async function listSecrets(): Promise<SecretsResult<{ keys: string[] }>> {
  try {
    const state = await ensureLoaded()
    const keys = Object.keys(state.entries).sort()
    return { ok: true, keys }
  } catch (err: any) {
    return { ok: false, code: 'io_error', error: err?.message ?? String(err) }
  }
}

// Reset cache — useful for tests; not exposed via IPC.
export function _resetCacheForTests(): void {
  cached = null
  writeQueue = Promise.resolve()
}
