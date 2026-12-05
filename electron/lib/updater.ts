/**
 * Auto-updater для Februus.
 *
 * Источники (release.config.json → update.provider):
 *
 *   manifest — один update.json на вашем сайте (рекомендуется)
 *   drive    — то же, часто Google Drive
 *   generic  — HTTP-папка с latest.yml
 *   github   — приватный GitHub Release (legacy)
 */

import { app, BrowserWindow, ipcMain } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import { loadReleaseConfig } from './releaseConfig'
import { loadAuthConfig } from './authConfig'
import {
  checkDriveUpdate,
  downloadDriveUpdate,
  installDriveUpdate,
  setDriveManifestUrl,
} from './driveUpdater'

type AutoUpdater = typeof import('electron-updater').autoUpdater
type UpdateInfo = import('electron-updater').UpdateInfo
type ProgressInfo = import('electron-updater').ProgressInfo

const isDev = !!process.env.VITE_DEV_SERVER_URL

const releaseCfg = loadReleaseConfig()
const updateCfg = releaseCfg.update ?? { provider: 'manifest' as const }
const GH_OWNER = process.env.FEBRUUS_GH_OWNER ?? releaseCfg.github.owner
const GH_REPO = process.env.FEBRUUS_GH_REPO ?? releaseCfg.github.repo

function isPlaceholderManifestUrl(url: string): boolean {
  return /YOUR-SITE\.example|example\/februus/i.test(url)
}

function resolveManifestUrl(): string {
  const fromEnv = process.env.FEBRUUS_UPDATE_MANIFEST_URL?.trim()
  if (fromEnv) return fromEnv

  const fromCfg = updateCfg.manifestUrl?.trim() || ''
  if (fromCfg && !isPlaceholderManifestUrl(fromCfg)) return fromCfg

  const authApi = loadAuthConfig().apiUrl?.trim()
  if (authApi && !/localhost:8787/.test(authApi)) {
    return `${authApi.replace(/\/$/, '')}/februus/update.json`
  }

  return fromCfg
}

const MANIFEST_URL = resolveManifestUrl()

function isManifestProvider(): boolean {
  const p = updateCfg.provider ?? 'manifest'
  return p === 'manifest' || p === 'drive'
}

const HOME_TOKEN_PATH = path.join(os.homedir(), '.februus', 'gh-token')
declare const __FEBRUUS_BAKED_GH_TOKEN__: string | undefined

function loadGhToken(): string | null {
  const fromEnv = process.env.GH_TOKEN ?? process.env.FEBRUUS_GH_TOKEN
  if (fromEnv && fromEnv.trim().length > 10) return fromEnv.trim()
  try {
    if (fs.existsSync(HOME_TOKEN_PATH)) {
      const raw = fs.readFileSync(HOME_TOKEN_PATH, 'utf8').trim()
      if (raw.length > 10) return raw
    }
  } catch {
    /* ignore */
  }
  const baked = typeof __FEBRUUS_BAKED_GH_TOKEN__ === 'string' ? __FEBRUUS_BAKED_GH_TOKEN__ : ''
  if (baked.length > 10) return baked
  return null
}

function classifyUpdateError(err: unknown): { code: UpdaterState['errorCode']; message: string } {
  const raw = err instanceof Error ? err.message : String(err)
  if (/HttpError:\s*40[13]/.test(raw) || /Bad credentials/i.test(raw)) {
    return {
      code: 'auth',
      message: 'GitHub отклонил запрос (401/403). Проверьте Personal Access Token и доступ к репозиторию.',
    }
  }
  if (/HttpError:\s*404/.test(raw) || /Cannot find latest/i.test(raw) || /Unable to find latest version/i.test(raw)) {
    return {
      code: 'not_found',
      message: 'Файл update.json не найден. Проверьте URL в release.config.json.',
    }
  }
  if (
    /ENOTFOUND|ETIMEDOUT|ECONNREFUSED|EAI_AGAIN|ENETUNREACH|ERR_NAME_NOT_RESOLVED/i.test(
      raw,
    )
  ) {
    return {
      code: 'network',
      message:
        'Не удалось открыть сервер обновлений. Проверьте интернет и URL в release.config.json (manifestUrl).',
    }
  }
  const shortened = raw.length > 200 ? raw.slice(0, 200) + '…' : raw
  return { code: 'other', message: shortened }
}

interface UpdaterState {
  status:
    | 'idle'
    | 'checking'
    | 'available'
    | 'not-available'
    | 'downloading'
    | 'downloaded'
    | 'error'
  version?: string
  releaseDate?: string
  releaseNotes?: string
  /** Ссылка на установщик или страницу загрузки из update.json */
  downloadUrl?: string
  progress?: { percent: number; bytesPerSecond: number; transferred: number; total: number }
  error?: string
  errorCode?: 'no_token' | 'no_config' | 'auth' | 'not_found' | 'network' | 'other'
  provider?: string
}

let state: UpdaterState = { status: 'idle', provider: updateCfg.provider ?? 'manifest' }
let updater: AutoUpdater | null = null
let initAttempted = false
let driveManifestUrl: string | null = MANIFEST_URL || null
let manifestHasInstaller = false

function broadcast(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send('updater:state', state)
    }
  }
}

function setState(patch: Partial<UpdaterState>): void {
  state = { ...state, ...patch, provider: updateCfg.provider ?? 'manifest' }
  broadcast()
}

function driveCallbacks(): Parameters<typeof checkDriveUpdate>[1] {
  return {
    onChecking: () => setState({ status: 'checking', error: undefined }),
    onAvailable: (info) => {
      manifestHasInstaller = !!info.downloadUrl
      setState({
        status: 'available',
        version: info.version,
        releaseDate: info.releaseDate,
        releaseNotes: info.releaseNotes,
        downloadUrl: info.downloadUrl,
      })
      if (updateCfg.autoDownload && manifestHasInstaller) void downloadUpdate()
    },
    onNotAvailable: () =>
      setState({ status: 'not-available', version: app.getVersion(), error: undefined }),
    onProgress: (p) => setState({ status: 'downloading', progress: p }),
    onDownloaded: (info) => {
      setState({ status: 'downloaded', version: info.version })
      if (updateCfg.autoInstall) installUpdate()
    },
    onError: (message, code) =>
      setState({
        status: 'error',
        error: message,
        errorCode: code === 'network' ? 'network' : 'other',
      }),
  }
}

async function checkManifestUpdates(): Promise<UpdaterState> {
  const url = driveManifestUrl ?? MANIFEST_URL
  if (!url) {
    setState({
      status: 'error',
      errorCode: 'no_config',
      error:
        'Укажите update.manifestUrl в release.config.json (ссылка на update.json на вашем сайте) и пересоберите приложение.',
    })
    return state
  }
  driveManifestUrl = url
  setDriveManifestUrl(url)
  await checkDriveUpdate(url, driveCallbacks())
  return state
}

async function downloadManifestUpdates(): Promise<UpdaterState> {
  const url = driveManifestUrl ?? MANIFEST_URL
  if (!url) return state
  if (!manifestHasInstaller) {
    setState({
      status: 'error',
      errorCode: 'other',
      error: 'В update.json нет downloadUrl — откройте ссылку на сайт вручную.',
    })
    return state
  }
  setState({
    status: 'downloading',
    progress: { percent: 0, bytesPerSecond: 0, transferred: 0, total: 0 },
  })
  await downloadDriveUpdate(url, driveCallbacks())
  return state
}

async function initUpdater(): Promise<AutoUpdater | null> {
  if (initAttempted) return updater
  initAttempted = true

  if (isDev) return null

  let mod: typeof import('electron-updater')
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    mod = require('electron-updater')
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    setState({ status: 'error', error: 'electron-updater не установлен: ' + msg })
    return null
  }

  const au = mod.autoUpdater
  au.autoDownload = updateCfg.autoDownload ?? false
  au.autoInstallOnAppQuit = updateCfg.autoInstall ?? false
  au.allowDowngrade = false

  try {
    const logPath = path.join(app.getPath('logs'), 'updater.log')
    au.logger = {
      info: (m: unknown) => fs.appendFileSync(logPath, `[INFO] ${new Date().toISOString()} ${m}\n`),
      warn: (m: unknown) => fs.appendFileSync(logPath, `[WARN] ${new Date().toISOString()} ${m}\n`),
      error: (m: unknown) => fs.appendFileSync(logPath, `[ERROR] ${new Date().toISOString()} ${m}\n`),
      debug: () => {},
    } as AutoUpdater['logger']
  } catch {
    /* ignore */
  }

  const provider = updateCfg.provider ?? 'github'

  if (provider === 'generic') {
    const baseUrl = updateCfg.url?.replace(/\/+$/, '')
    if (!baseUrl) {
      setState({
        status: 'error',
        errorCode: 'no_config',
        error: 'generic: укажите update.url (HTTP-папка с latest.yml) в release.config.json.',
      })
      return null
    }
    au.setFeedURL({ provider: 'generic', url: baseUrl })
  } else {
    const token = loadGhToken()
    au.setFeedURL({
      provider: 'github',
      owner: GH_OWNER,
      repo: GH_REPO,
      private: releaseCfg.github.private ?? true,
      token: token ?? '',
      releaseType: 'release',
    })
  }

  au.on('checking-for-update', () => setState({ status: 'checking', error: undefined }))
  au.on('update-available', (info: UpdateInfo) => {
    setState({
      status: 'available',
      version: info.version,
      releaseDate: info.releaseDate,
      releaseNotes:
        typeof info.releaseNotes === 'string'
          ? info.releaseNotes
          : Array.isArray(info.releaseNotes)
            ? info.releaseNotes.map((n) => n.note ?? '').join('\n\n')
            : undefined,
    })
    if (updateCfg.autoDownload && !au.autoDownload) void downloadUpdate()
  })
  au.on('update-not-available', (info: UpdateInfo) =>
    setState({ status: 'not-available', version: info.version, error: undefined }),
  )
  au.on('download-progress', (p: ProgressInfo) =>
    setState({
      status: 'downloading',
      progress: {
        percent: p.percent,
        bytesPerSecond: p.bytesPerSecond,
        transferred: p.transferred,
        total: p.total,
      },
    }),
  )
  au.on('update-downloaded', (info: UpdateInfo) => {
    setState({
      status: 'downloaded',
      version: info.version,
      releaseDate: info.releaseDate,
    })
    if (updateCfg.autoInstall) installUpdate()
  })
  au.on('error', (err: Error) => {
    const cls = classifyUpdateError(err)
    setState({ status: 'error', errorCode: cls.code, error: cls.message })
  })

  updater = au
  return au
}

export async function checkForUpdates(): Promise<UpdaterState> {
  if (isManifestProvider()) {
    return checkManifestUpdates()
  }

  if (GH_OWNER === 'YOUR_GITHUB_USERNAME' || !GH_OWNER || !GH_REPO) {
    setState({
      status: 'error',
      errorCode: 'no_config',
      error:
        'release.config.json не настроен. Укажите owner и repo, затем пересоберите приложение.',
    })
    return state
  }

  if ((updateCfg.provider ?? 'github') === 'github' && !loadGhToken()) {
    setState({
      status: 'error',
      errorCode: 'no_token',
      error:
        'GitHub-токен не найден. Создайте Personal Access Token с правом `repo` и положите в %USERPROFILE%\\.februus\\gh-token.',
    })
    return state
  }

  const au = await initUpdater()
  if (!au) return state
  try {
    await au.checkForUpdates()
  } catch (err: unknown) {
    const cls = classifyUpdateError(err)
    setState({ status: 'error', errorCode: cls.code, error: cls.message })
  }
  return state
}

export async function downloadUpdate(): Promise<UpdaterState> {
  if (isManifestProvider()) {
    return downloadManifestUpdates()
  }

  const au = await initUpdater()
  if (!au) return state
  try {
    setState({ status: 'downloading', progress: { percent: 0, bytesPerSecond: 0, transferred: 0, total: 0 } })
    await au.downloadUpdate()
  } catch (err: unknown) {
    const cls = classifyUpdateError(err)
    setState({ status: 'error', errorCode: cls.code, error: cls.message })
  }
  return state
}

export function installUpdate(): void {
  if (isManifestProvider()) {
    setImmediate(() => {
      try {
        installDriveUpdate()
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err)
        setState({ status: 'error', error: msg })
      }
    })
    return
  }

  if (!updater) return
  setImmediate(() => {
    try {
      updater!.quitAndInstall(true, true)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      setState({ status: 'error', error: msg })
    }
  })
}

export function registerUpdater(): void {
  ipcMain.handle('updater:check', () => checkForUpdates())
  ipcMain.handle('updater:download', () => downloadUpdate())
  ipcMain.handle('updater:install', () => {
    installUpdate()
    return { ok: true }
  })
  ipcMain.handle('updater:state', () => state)

  const canAutoCheck = isManifestProvider() ? !!MANIFEST_URL : !isDev

  if (!canAutoCheck) return

  setTimeout(() => {
    void checkForUpdates()
  }, 8_000)

  setInterval(
    () => {
      if (state.status === 'downloading' || state.status === 'downloaded') return
      void checkForUpdates()
    },
    60 * 60 * 1000,
  )
}
