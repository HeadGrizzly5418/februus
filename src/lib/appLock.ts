/**
 * App lock — необязательный пароль при запуске Februus.
 *
 * Хранит хеш пароля в localStorage (PBKDF2 + соль через WebCrypto).
 * Само значение пароля никогда не сохраняется. При запуске App.tsx
 * проверяет `isLockEnabled()` и показывает LockScreen, пока пользователь
 * не введёт правильный пароль.
 */

const LS_LOCK = 'februus-lock-v1'
const PBKDF2_ITERATIONS = 120_000

interface LockRecord {
  /** Base64-encoded random salt (16 bytes). */
  salt: string
  /** Base64-encoded PBKDF2 hash (32 bytes). */
  hash: string
  /** PBKDF2 iteration count used when this record was created. */
  iterations: number
  /** Optional hint shown on the lock screen. */
  hint?: string
}

function bytesToBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i])
  return btoa(s)
}
function base64ToBytes(s: string): Uint8Array {
  const bin = atob(s)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function deriveHash(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const enc = new TextEncoder()
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits'],
  )
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    256,
  )
  return new Uint8Array(bits)
}

function readRecord(): LockRecord | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(LS_LOCK)
    if (!raw) return null
    const r = JSON.parse(raw) as LockRecord
    if (!r.salt || !r.hash || !r.iterations) return null
    return r
  } catch {
    return null
  }
}

export function isLockEnabled(): boolean {
  return readRecord() !== null
}

export function getHint(): string | undefined {
  return readRecord()?.hint
}

export async function setPassword(password: string, hint?: string): Promise<void> {
  if (!password || password.length < 1) throw new Error('Пустой пароль')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const hash = await deriveHash(password, salt, PBKDF2_ITERATIONS)
  const record: LockRecord = {
    salt: bytesToBase64(salt),
    hash: bytesToBase64(hash),
    iterations: PBKDF2_ITERATIONS,
    hint: hint?.trim() || undefined,
  }
  localStorage.setItem(LS_LOCK, JSON.stringify(record))
}

export async function verifyPassword(password: string): Promise<boolean> {
  const record = readRecord()
  if (!record) return true // no lock
  const salt = base64ToBytes(record.salt)
  const expected = base64ToBytes(record.hash)
  const got = await deriveHash(password, salt, record.iterations)
  if (got.length !== expected.length) return false
  let diff = 0
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ expected[i]
  return diff === 0
}

export function clearPassword(): void {
  if (typeof localStorage === 'undefined') return
  localStorage.removeItem(LS_LOCK)
}
