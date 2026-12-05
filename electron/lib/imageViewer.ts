import { app, BrowserWindow, clipboard, ipcMain, nativeImage } from 'electron'
import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

const openViewers = new Set<BrowserWindow>()

function imageViewerHtmlPath(): string {
  return path.join(__dirname, 'image-viewer.html')
}

function imageViewerPreloadPath(): string {
  return path.join(__dirname, 'imageViewerPreload.js')
}

function extFromDataUrl(dataUrl: string): string {
  const head = dataUrl.slice(0, 64).toLowerCase()
  if (head.includes('image/jpeg') || head.includes('image/jpg')) return '.jpg'
  if (head.includes('image/webp')) return '.webp'
  if (head.includes('image/gif')) return '.gif'
  return '.png'
}

function dataUrlToBuffer(dataUrl: string): Buffer {
  const comma = dataUrl.indexOf(',')
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl
  return Buffer.from(b64, 'base64')
}

async function writeTempImage(dataUrl: string): Promise<string> {
  const tmpPath = path.join(app.getPath('temp'), `februus-img-${randomUUID()}${extFromDataUrl(dataUrl)}`)
  await fs.writeFile(tmpPath, dataUrlToBuffer(dataUrl))
  return tmpPath
}

/** Кладёт картинку в системный буфер — можно вставить Ctrl+V в чат или другое приложение. */
export function copyImageToSystemClipboard(dataUrl: string): boolean {
  try {
    const img = nativeImage.createFromBuffer(dataUrlToBuffer(dataUrl))
    if (img.isEmpty()) return false
    clipboard.writeImage(img)
    return true
  } catch {
    return false
  }
}

export async function copyImageFileToSystemClipboard(filePath: string): Promise<boolean> {
  try {
    const img = nativeImage.createFromPath(filePath)
    if (!img.isEmpty()) {
      clipboard.writeImage(img)
      return true
    }
    const buf = await fs.readFile(filePath)
    const fromBuf = nativeImage.createFromBuffer(buf)
    if (!fromBuf.isEmpty()) {
      clipboard.writeImage(fromBuf)
      return true
    }
    return false
  } catch {
    return false
  }
}

export async function openImageViewerWindow(payload: {
  dataUrl: string
  name?: string
}): Promise<void> {
  const tmpPath = await writeTempImage(payload.dataUrl)
  const title = payload.name?.trim() || 'Изображение'

  const win = new BrowserWindow({
    width: 960,
    height: 720,
    minWidth: 420,
    minHeight: 320,
    title,
    backgroundColor: '#0f0f12',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: imageViewerPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      devTools: false,
      webSecurity: true,
    },
  })

  openViewers.add(win)
  win.on('closed', () => {
    openViewers.delete(win)
    void fs.unlink(tmpPath).catch(() => {})
  })

  await win.loadFile(imageViewerHtmlPath())
  win.webContents.send('image-viewer:open', { filePath: tmpPath, name: title })
  win.once('ready-to-show', () => win.show())
}

export function registerImageViewerIpc(): void {
  ipcMain.handle(
    'window:open-image',
    async (_e, payload: { dataUrl?: string; name?: string }) => {
      if (!payload?.dataUrl?.startsWith('data:image/')) {
        return { ok: false as const, error: 'Invalid image data' }
      }
      await openImageViewerWindow({
        dataUrl: payload.dataUrl,
        name: payload.name,
      })
      return { ok: true as const }
    },
  )

  ipcMain.handle('window:copy-image', async (_e, payload: { dataUrl?: string }) => {
    if (!payload?.dataUrl?.startsWith('data:image/')) {
      return { ok: false as const, error: 'Invalid image data' }
    }
    return copyImageToSystemClipboard(payload.dataUrl)
      ? { ok: true as const }
      : { ok: false as const, error: 'Clipboard write failed' }
  })

  ipcMain.handle('image-viewer:copy', async (_e, filePath: string) => {
    return (await copyImageFileToSystemClipboard(filePath))
      ? { ok: true as const }
      : { ok: false as const }
  })

  ipcMain.handle('image-viewer:close', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    win?.close()
    return { ok: true as const }
  })
}
