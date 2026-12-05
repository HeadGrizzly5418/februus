/**
 * Auto-update через JSON-манифест на любом HTTP-хосте (сайт, Google Drive, CDN).
 *
 * На сервере один файл `update.json`:
 *   {
 *     "version": "0.12.6",
 *     "releaseDate": "2026-06-07",
 *     "releaseNotes": "…",
 *     "downloadUrl": "https://example.com/Februus-Setup.exe"
 *   }
 *
 * Februus сравнивает version с установленной. Если новее — закреплённое
 * уведомление. При наличии downloadUrl (+ sha512) — фоновая загрузка и установка.
 *
 * release.config.json:
 *   "update": {
 *     "provider": "manifest",
 *     "manifestUrl": "https://example.com/februus/update.json"
 *   }
 */

import { app, net } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'

function parseVersion(v: string): number[] {
  return v
    .replace(/^v/i, '')
    .split(/[.-]/)
    .map((part) => {
      const n = parseInt(part.replace(/\D/g, ''), 10)
      return Number.isFinite(n) ? n : 0
    })
}

function isNewerVersion(latest: string, current: string): boolean {
  const a = parseVersion(latest)
  const b = parseVersion(current)
  const len = Math.max(a.length, b.length)
  for (let i = 0; i < len; i++) {
    const x = a[i] ?? 0
    const y = b[i] ?? 0
    if (x > y) return true
    if (x < y) return false
  }
  return false
}

export interface DriveUpdateManifest {
  version: string
  releaseDate?: string
  releaseNotes?: string
  fileName?: string
  /** Прямая ссылка на .exe (uc?export=download&confirm=t&id=…) */
  url?: string
  /** Алиас url — ссылка на страницу или установщик. */
  downloadUrl?: string
  /** ID файла установщика на Google Drive (если url не задан). */
  fileId?: string
  /** Опционально — проверка целостности при загрузке. */
  sha512?: string
  size?: number
}

export interface DriveProgress {
  percent: number
  bytesPerSecond: number
  transferred: number
  total: number
}

export type DriveUpdaterCallbacks = {
  onChecking?: () => void
  onAvailable?: (info: {
    version: string
    releaseDate?: string
    releaseNotes?: string
    downloadUrl?: string
  }) => void
  onNotAvailable?: (version: string) => void
  onProgress?: (p: DriveProgress) => void
  onDownloaded?: (info: { version: string }) => void
  onError?: (message: string, code?: string) => void
}

let cachedManifestUrl: string | null = null
let downloadedInstallerPath: string | null = null

export function setDriveManifestUrl(url: string): void {
  cachedManifestUrl = url
}

/** Преобразует share-ссылку или ID в прямую загрузку Drive. */
export function driveDirectUrl(fileIdOrUrl: string, large = false): string {
  const raw = fileIdOrUrl.trim()
  const idFromUrl =
    raw.match(/\/d\/([a-zA-Z0-9_-]+)/)?.[1] ??
    raw.match(/[?&]id=([a-zA-Z0-9_-]+)/)?.[1] ??
    (/^[a-zA-Z0-9_-]{20,}$/.test(raw) ? raw : null)
  const id = idFromUrl ?? raw
  const confirm = large ? '&confirm=t' : ''
  return `https://drive.google.com/uc?export=download${confirm}&id=${id}`
}

async function fetchText(url: string): Promise<string> {
  const res = await net.fetch(url, { redirect: 'follow' })
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} при загрузке ${url.slice(0, 120)}`)
  }
  return res.text()
}

async function fetchJson<T>(url: string): Promise<T> {
  const text = await fetchText(url)
  try {
    return JSON.parse(text) as T
  } catch {
    throw new Error('Ответ не JSON — проверьте, что файл update.json доступен по ссылке «Anyone with the link»')
  }
}

function sha512File(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha512')
    const stream = fs.createReadStream(filePath)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve(hash.digest('base64')))
  })
}

async function downloadFile(
  url: string,
  destPath: string,
  expectedSize: number | undefined,
  onProgress?: (p: DriveProgress) => void,
): Promise<void> {
  const res = await net.fetch(url, { redirect: 'follow' })
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} при загрузке установщика`)
  }
  const total = expectedSize ?? Number(res.headers.get('content-length') ?? 0)
  const body = res.body
  if (!body) throw new Error('Пустой ответ при загрузке установщика')

  fs.mkdirSync(path.dirname(destPath), { recursive: true })
  const out = fs.createWriteStream(destPath)
  const reader = body.getReader()
  let transferred = 0
  let lastAt = Date.now()
  let lastTransferred = 0

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      out.write(Buffer.from(value))
      transferred += value.byteLength
      const now = Date.now()
      if (now - lastAt >= 250) {
        const dt = (now - lastAt) / 1000
        const bps = dt > 0 ? (transferred - lastTransferred) / dt : 0
        onProgress?.({
          percent: total > 0 ? (transferred / total) * 100 : 0,
          bytesPerSecond: bps,
          transferred,
          total: total || transferred,
        })
        lastAt = now
        lastTransferred = transferred
      }
    }
  } finally {
    out.end()
  }

  onProgress?.({
    percent: 100,
    bytesPerSecond: 0,
    transferred,
    total: total || transferred,
  })
}

function installerUrl(manifest: DriveUpdateManifest): string {
  const direct = manifest.downloadUrl ?? manifest.url
  if (direct?.trim()) {
    // Если это Google Drive — конвертируем в прямую ссылку. Иначе возвращаем как есть.
    if (/drive\.google\.com|googleapis\.com/i.test(direct)) {
      return driveDirectUrl(direct, true)
    }
    return direct
  }
  if (manifest.fileId?.trim()) return driveDirectUrl(manifest.fileId, true)
  throw new Error('update.json: укажите downloadUrl, url или fileId установщика')
}

function resolveDownloadPage(manifest: DriveUpdateManifest): string | undefined {
  const direct = manifest.downloadUrl ?? manifest.url
  return direct?.trim() || undefined
}

export async function checkDriveUpdate(
  manifestUrl: string,
  cb: DriveUpdaterCallbacks,
): Promise<'available' | 'not-available' | 'error'> {
  cb.onChecking?.()
  try {
    const manifest = await fetchJson<DriveUpdateManifest>(manifestUrl)
    if (!manifest.version?.trim()) {
      throw new Error('update.json: обязательно поле version')
    }
    const current = app.getVersion()
    if (!isNewerVersion(manifest.version, current)) {
      cb.onNotAvailable?.(current)
      return 'not-available'
    }
    cb.onAvailable?.({
      version: manifest.version,
      releaseDate: manifest.releaseDate,
      releaseNotes: manifest.releaseNotes,
      downloadUrl: resolveDownloadPage(manifest),
    })
    return 'available'
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    cb.onError?.(
      msg,
      /HTTP|JSON|fetch|ERR_NAME_NOT_RESOLVED|ENOTFOUND|ETIMEDOUT|ECONNREFUSED/i.test(msg)
        ? 'network'
        : 'other',
    )
    return 'error'
  }
}

export async function downloadDriveUpdate(
  manifestUrl: string,
  cb: DriveUpdaterCallbacks,
): Promise<boolean> {
  try {
    const manifest = await fetchJson<DriveUpdateManifest>(manifestUrl)
    const url = installerUrl(manifest)
    const fileName = manifest.fileName ?? `Februus-Setup-${manifest.version}.exe`
    const dest = path.join(app.getPath('temp'), 'februus-updates', fileName)

    await downloadFile(url, dest, manifest.size, cb.onProgress)

    const hash = await sha512File(dest)
    if (manifest.sha512 && hash !== manifest.sha512) {
      fs.unlinkSync(dest)
      throw new Error('SHA-512 установщика не совпадает с update.json — загрузка отменена')
    }

    downloadedInstallerPath = dest
    cb.onDownloaded?.({ version: manifest.version })
    return true
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    cb.onError?.(msg, 'other')
    return false
  }
}

/** Запуск NSIS в тихом режиме и выход из приложения. */
export function installDriveUpdate(): void {
  if (!downloadedInstallerPath || !fs.existsSync(downloadedInstallerPath)) {
    throw new Error('Установщик не загружен')
  }
  const installer = downloadedInstallerPath
  spawn(installer, ['/S'], { detached: true, stdio: 'ignore' }).unref()
  setImmediate(() => app.quit())
}

export function clearDriveDownload(): void {
  downloadedInstallerPath = null
}
