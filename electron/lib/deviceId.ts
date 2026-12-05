/**
 * Stable device fingerprint — one activation per physical PC.
 */
import crypto from 'node:crypto'
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { app } from 'electron'

function readWindowsMachineGuid(): string {
  if (process.platform !== 'win32') return ''
  try {
    const out = execSync(
      'powershell -NoProfile -Command "(Get-CimInstance Win32_ComputerSystemProduct).UUID"',
      { encoding: 'utf8', timeout: 8000 },
    )
    return out.trim()
  } catch {
    return ''
  }
}

function deriveDeviceId(): string {
  const parts = [
    os.platform(),
    os.arch(),
    os.hostname(),
    readWindowsMachineGuid(),
    os.userInfo().username,
  ].filter(Boolean)
  return crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 32)
}

export function getDeviceId(): string {
  const cachePath = path.join(app.getPath('userData'), 'device-id.cache')
  try {
    if (fs.existsSync(cachePath)) {
      const cached = fs.readFileSync(cachePath, 'utf8').trim()
      if (/^[a-f0-9]{32}$/i.test(cached)) return cached.toLowerCase()
    }
  } catch {
    /* regenerate */
  }
  const id = deriveDeviceId()
  try {
    fs.mkdirSync(path.dirname(cachePath), { recursive: true })
    fs.writeFileSync(cachePath, id, 'utf8')
  } catch {
    /* non-fatal */
  }
  return id
}
