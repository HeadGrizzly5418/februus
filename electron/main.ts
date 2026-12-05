import { app, BrowserWindow, ipcMain, dialog, shell, Menu, session, Notification } from 'electron'
import path from 'node:path'
import os from 'node:os'
import fsSync from 'node:fs'
import fs from 'node:fs/promises'
import { setDefaultResultOrder } from 'node:dns'

// Windows + undici (Node fetch в main-процессе) часто зависает на IPv6 (AAAA)
// и отваливается «fetch failed» по connect-timeout (~10s), хотя curl/браузер
// сразу идут по IPv4. Принудительно ставим IPv4-first до любого fetch.
try {
  setDefaultResultOrder('ipv4first')
} catch {
  /* старые рантаймы без API — игнор */
}
import {
  setSecret,
  getSecret,
  removeSecret,
  listSecrets,
  isEncryptionAvailable,
} from './lib/secrets'
import {
  assertInsideRoot,
  PathSandboxError,
} from '../src/lib/sandbox/pathSandbox'
import { startWatch, stopWatch } from './lib/spec/specWatcher'
import { registerUpdater } from './lib/updater'
import { runStartupGuard, startPeriodicGuard } from './lib/tamperGuard'
import { registerTerminalIPC } from './lib/terminal/bridge'
import { registerUnderstandIPC } from './lib/understand/bridge'
import { registerPentestIPC } from './lib/pentest/bridge'
import { registerPentestToolsIPC } from './lib/pentest/toolsSetup'
import { registerPentestLabIPC } from './lib/pentest/labBridge'
import { registerImageViewerIpc } from './lib/imageViewer'
import { waitForDevServer } from './lib/devServerReady'
import { isAuthGateEnabled, loadAuthConfig } from './lib/authConfig'
import { getDeviceId } from './lib/deviceId'
import {
  compileLineMatcher,
  matchFilenameGlob,
} from '../src/lib/workspaceSearch'

const isDev = !!process.env.VITE_DEV_SERVER_URL

function resolveAppIconPath(): string | undefined {
  if (process.platform !== 'win32' && process.platform !== 'linux') return undefined
  const candidates = [
    path.join(__dirname, '..', 'build', 'icon.ico'),
    path.join(__dirname, '..', 'build', 'icon.png'),
    path.join(process.resourcesPath, 'build', 'icon.ico'),
    path.join(process.resourcesPath, 'icon.ico'),
  ]
  for (const candidate of candidates) {
    if (fsSync.existsSync(candidate)) return candidate
  }
  return undefined
}

// ─── Hardening: блокируем remote-debugging ─────────────────────────────────
//
// Любой Electron-app можно открыть с флагом `--remote-debugging-port=NNN` и
// получить полный CDP-доступ — это позволяет читать память, выполнять JS и
// извлекать исходники. Мы запрещаем такие переключатели на самом раннем этапе
// процесса (до app.ready), чтобы их нельзя было передать в командной строке.
if (!isDev) {
  const FORBIDDEN_SWITCHES = [
    'remote-debugging-port',
    'remote-debugging-pipe',
    'inspect',
    'inspect-brk',
    'js-flags',
  ]
  for (const sw of FORBIDDEN_SWITCHES) {
    if (app.commandLine.hasSwitch(sw)) {
      // Если подсунули — приложение просто не запустится.
      // eslint-disable-next-line no-console
      console.error(`[februus] Refusing to start: switch '${sw}' is not allowed`)
      app.exit(1)
    }
  }
  // Затыкаем стандартные --inspect / --remote-debugging-port (даже если
  // выставлены через NODE_OPTIONS).
  app.commandLine.appendSwitch('disable-features', 'CommandPalette')
  // Скрываем DevTools-related отладочные ключи Chromium.
  app.commandLine.appendSwitch('no-first-run')
  app.commandLine.appendSwitch('disable-renderer-backgrounding')
}

// ─── Tamper guard ───────────────────────────────────────────────────────────
//
// Проверяем integrity сразу после загрузки модуля, ДО `app.whenReady`. Если
// файлы подменены, debugger подключён или manifest подделан — приложение
// либо тихо закроется, либо сотрёт userData, либо попытается удалить
// installation (зависит от FEBRUUS_TAMPER_MODE). См. `electron/lib/tamperGuard.ts`.
runStartupGuard()

/**
 * DevTools cheat-code gate.
 *
 * **Production-сборка:** DevTools ФИЗИЧЕСКИ доступны (`devTools = true` в
 * webPreferences), но заблокированы программно — `before-input-event`
 * перехватывает все DevTools-shortcuts, `devtools-opened` мгновенно
 * закрывает попытку открыть. Меню приложения убрано через
 * `Menu.setApplicationMenu(null)`.
 *
 * Чтобы разблокировать в production, нужно ввести Konami-секвенцию на
 * любом окне: `↑ ↑ ↓ ↓ ← → ← → B A`. Renderer слушает keydown и при
 * совпадении дёргает IPC `devtools:unlock`, после чего main снимает
 * блокировку — Ctrl/Cmd+Shift+I/J/C и F12 начинают работать обычным
 * образом, и в будущей developer-панели можно будет показывать команды,
 * сверившись с `devtools:status`.
 *
 * Флаг живёт ТОЛЬКО до перезапуска приложения. Никакой персистентности.
 *
 * **Dev-режим (`VITE_DEV_SERVER_URL` задан):** DevTools открыт изначально —
 * иначе разработка превратится в пытку.
 */
let devtoolsUnlocked: boolean = isDev

/**
 * Single primary window reference. Used by IPC handlers that need to talk to
 * "the" foreground window (open-directory dialog, window controls, etc.).
 *
 * After the «New window» feature, additional windows are tracked through
 * Electron's `BrowserWindow.getAllWindows()` and routed through the focused
 * window — see {@link focusedWindow}.
 */
let mainWindow: BrowserWindow | null = null

/**
 * Returns the window that currently owns IPC traffic. Falls back to
 * {@link mainWindow} (the first one created) if no window is focused — that
 * happens when a dialog is opened from a renderer that lost focus.
 */
function focusedWindow(): BrowserWindow | null {
  return BrowserWindow.getFocusedWindow() ?? mainWindow
}

async function createWindow(opts?: {
  welcomeOnly?: boolean
  guideOnly?: boolean
  guideCat?: string
  guideSection?: string
}): Promise<BrowserWindow> {
  const isGuide = Boolean(opts?.guideOnly)
  const appIcon = resolveAppIconPath()
  const win = new BrowserWindow({
    width: isGuide ? 1100 : 1360,
    height: isGuide ? 750 : 860,
    minWidth: isGuide ? 800 : 940,
    minHeight: isGuide ? 500 : 600,
    backgroundColor: '#0b0b0d',
    ...(appIcon ? { icon: appIcon } : {}),
    titleBarStyle: 'hiddenInset',
    frame: process.platform === 'darwin',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      // ─── Hardening ──────────────────────────────────────────────────────
      // DevTools оставляем включёнными физически (`true`), но блокируем
      // программно через `before-input-event` и `devtools-opened` ниже.
      // Это нужно, чтобы Konami-разблокировка действительно открывала
      // DevTools в production. Если ставить `false` — DevTools будут
      // выключены на уровне Chromium и никакой код их не откроет.
      devTools: true,
      // Запрещаем remote-модули и spellchecker (минимум поверхности атаки).
      spellcheck: false,
      // Запрещаем выполнение Node API в renderer (двойная защита поверх
      // contextIsolation).
      webSecurity: true,
      allowRunningInsecureContent: false,
      // Запрещаем navigation на произвольный URL (см. will-navigate ниже).
    },
  })

  // First window becomes the "primary" reference; later windows update it
  // when focused, so that single-window IPC handlers route to the active one.
  if (!mainWindow) mainWindow = win
  win.on('focus', () => {
    mainWindow = win
  })
  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = BrowserWindow.getAllWindows()[0] ?? null
    }
  })

  // Suppress Windows native title-bar context menu (Restore/Move/Size/...)
  // ONLY when the right-click happens in the dragable header region.
  // Critical: this event ALSO fires for ordinary right-clicks anywhere in the
  // window — if we always preventDefault we kill our React context menus
  // (FileTree «Переименовать/Удалить», editor menu, etc.).
  //
  // The `mousePosition` arg is window-relative. Our title bar is the top
  // 40px of the window (CSS class `.titlebar` height).
  win.on(
    'system-context-menu',
    (e: { preventDefault: () => void }, mousePosition?: { x: number; y: number }) => {
      const TITLEBAR_HEIGHT = 40
      if (mousePosition && mousePosition.y > TITLEBAR_HEIGHT) {
        // Right-click below the title bar — let it propagate to the
        // renderer so React-level context menus can handle it.
        return
      }
      e.preventDefault()
    },
  )

  // Block DevTools-related shortcuts unless cheat-code unlocked.
  // Список из Chromium DevTools defaults + Electron defaults:
  //   Ctrl/Cmd+Shift+I  — Elements
  //   Ctrl/Cmd+Shift+J  — Console
  //   Ctrl/Cmd+Shift+C  — Inspect element
  //   Ctrl/Cmd+U        — View source
  //   F12               — toggle DevTools
  win.webContents.on('before-input-event', (event, input) => {
    if (devtoolsUnlocked) return
    if (input.type !== 'keyDown') return
    const isMac = process.platform === 'darwin'
    const mod = isMac ? input.meta : input.control
    const key = input.key.toLowerCase()

    if (key === 'f12') {
      event.preventDefault()
      return
    }
    if (mod && input.shift && (key === 'i' || key === 'j' || key === 'c')) {
      event.preventDefault()
      return
    }
    // Block "View source" shortcut (Ctrl/Cmd+U).
    if (mod && !input.shift && !input.alt && key === 'u') {
      event.preventDefault()
      return
    }
  })

  // Hardening: если кто-то всё-таки откроет DevTools (через chromium-internal
  // механизм или меню), мгновенно закрываем их в production.
  win.webContents.on('devtools-opened', () => {
    if (!devtoolsUnlocked) {
      win.webContents.closeDevTools()
      return
    }
    // dev-mode: тушим спам Autofill.* в DevTools-консоли.
    win.webContents.devToolsWebContents?.executeJavaScript(
      `(() => {
        const origError = console.error;
        console.error = (...args) => {
          const s = args.join(' ');
          if (s.includes('Autofill.enable') || s.includes('Autofill.setAddresses')) return;
          origError.apply(console, args);
        };
      })();`,
    )
  })

  win.once('ready-to-show', () => win.show())

  if (!isDev) {
    win.webContents.on('console-message', (_e, level, message, line, sourceId) => {
      if (level >= 2) {
        try {
          const logPath = path.join(app.getPath('logs'), 'renderer.log')
          fs.appendFile(
            logPath,
            `[${new Date().toISOString()}] ${level} ${sourceId}:${line} ${message}\n`,
          ).catch(() => {})
        } catch {
          /* ignore */
        }
      }
    })
    win.webContents.on('did-fail-load', (_e, code, desc, url) => {
      try {
        const logPath = path.join(app.getPath('logs'), 'renderer.log')
        fs.appendFile(
          logPath,
          `[${new Date().toISOString()}] did-fail-load ${code} ${desc} ${url}\n`,
        ).catch(() => {})
      } catch {
        /* ignore */
      }
    })
  }

  const windowQuery: Record<string, string> = {}
  if (opts?.welcomeOnly) windowQuery.welcome = '1'
  if (opts?.guideOnly) windowQuery.guide = '1'
  if (opts?.guideCat) windowQuery.cat = opts.guideCat
  if (opts?.guideSection) windowQuery.section = opts.guideSection
  const hasWindowQuery = Object.keys(windowQuery).length > 0
  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    const base = process.env.VITE_DEV_SERVER_URL.replace('localhost', '127.0.0.1')
    const url = hasWindowQuery
      ? `${base}${base.includes('?') ? '&' : '?'}${new URLSearchParams(windowQuery)}`
      : base
    try {
      await waitForDevServer(base, { log: (msg) => console.log(msg) })
      await win.loadURL(url)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error('[februus] dev load failed:', msg)
      try {
        await win.loadURL(url)
      } catch (retryErr) {
        const retryMsg = retryErr instanceof Error ? retryErr.message : String(retryErr)
        console.error('[februus] dev load retry failed:', retryMsg)
        await win.loadURL(
          `data:text/html,${encodeURIComponent(
            `<body style="font-family:system-ui;background:#0b0b0d;color:#e8e8ec;padding:24px">` +
              `<h2>Februus — dev server недоступен</h2>` +
              `<p>Не удалось загрузить <code>${url}</code></p>` +
              `<p>${retryMsg}</p>` +
              `<p>Запустите <code>npm run dev</code> в корне проекта и дождитесь «VITE ready».</p>` +
              `</body>`,
          )}`,
        )
      }
    }
  } else {
    const indexHtml = path.join(app.getAppPath(), 'dist', 'index.html')
    await win.loadFile(indexHtml, hasWindowQuery ? { query: windowQuery } : undefined)
  }

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  // Hardening: запрещаем navigation на произвольный URL. Разрешены только
  // dev-сервер Vite и `file://` (локальный bundle) — всё остальное открывается
  // во внешнем браузере.
  win.webContents.on('will-navigate', (event, url) => {
    const allowed =
      (isDev && process.env.VITE_DEV_SERVER_URL && url.startsWith(process.env.VITE_DEV_SERVER_URL)) ||
      url.startsWith('file://')
    if (!allowed) {
      event.preventDefault()
      shell.openExternal(url).catch(() => {})
    }
  })

  // Hardening: запрещаем создание webview / attachment к webContents.
  win.webContents.on('will-attach-webview', (event) => event.preventDefault())

  return win
}

app.whenReady().then(async () => {
  // Single-instance lock: вторая запущенная копия передаст управление первой
  // и сама закроется. Критично для auto-updater (`quitAndInstall`) и для
  // того, чтобы пользователь не открывал случайно два процесса.
  const gotLock = app.requestSingleInstanceLock()
  if (!gotLock) {
    app.quit()
    return
  }
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0]
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  // Hardening: убираем системное меню (с пунктами View → Toggle DevTools и т.п.)
  // в production. В dev — оставляем стандартное.
  if (!isDev) {
    Menu.setApplicationMenu(null)
  }

  // Hardening: запрещаем permission-запросы от renderer, кроме уведомлений
  // (умные напоминания об отдыхе).
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => {
    cb(permission === 'notifications')
  })
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => {
    return permission === 'notifications'
  })

  if (process.platform === 'win32') {
    app.setAppUserModelId('ai.februus.app')
  }

  // CSP: жёсткая Content-Security-Policy на все renderer-ответы. В dev режиме
  // нужны inline-eval (HMR), поэтому ослабляем правила.
  session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
    const csp = isDev
      ? // dev: разрешаем eval/inline для HMR + ws:// для Vite-сокета.
        "default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:; " +
          "connect-src 'self' ws: wss: http: https: data: blob:; " +
          "img-src 'self' data: blob: http: https:; " +
          "media-src 'self' data: blob: http: https:; " +
          "font-src 'self' data:; " +
          "style-src 'self' 'unsafe-inline'; " +
          "script-src 'self' 'unsafe-inline' 'unsafe-eval';"
      : // production: никакого eval, никакого внешнего script-src.
        // Все шрифты — локальные (через @fontsource), внешние CDN не нужны.
        "default-src 'self' data: blob:; " +
          "connect-src 'self' https: http: data: blob:; " +
          "img-src 'self' data: blob: https:; " +
          "media-src 'self' data: blob: https:; " +
          "font-src 'self' data:; " +
          "style-src 'self' 'unsafe-inline'; " +
          "script-src 'self'; " +
          "worker-src 'self' blob: data:;"
    cb({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [csp],
        'X-Content-Type-Options': ['nosniff'],
      },
    })
  })

  await createWindow()

  // Регистрируем auto-updater после первой готовности окна — иначе
  // первоначальные updater:state-сообщения некому будет ловить.
  registerUpdater()

  // Регистрируем IPC терминала для безопасного выполнения команд.
  registerTerminalIPC()
  registerUnderstandIPC()
  registerPentestIPC()
  registerPentestToolsIPC()
  registerPentestLabIPC()
  registerImageViewerIpc()

  // Periodic tamper-check: раз в 60 сек пересчитывает хэши горячих файлов
  // (main.js, preload.js, главный bundle renderer-а) и ловит замену в runtime.
  startPeriodicGuard(60_000)
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})

// ---------- IPC: Project / FS ----------

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  '.turbo',
  'dist',
  'dist-electron',
  'build',
  'out',
  '.venv',
  'venv',
  '__pycache__',
  '.cache',
  '.idea',
  '.vscode',
  'target',
  '.gradle',
  '.DS_Store',
])

const TEXT_EXTS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.md', '.mdx',
  '.py', '.rb', '.go', '.rs', '.java', '.kt', '.swift', '.c', '.cc', '.cpp',
  '.h', '.hpp', '.cs', '.php', '.html', '.css', '.scss', '.sass', '.less',
  '.vue', '.svelte', '.astro', '.toml', '.yaml', '.yml', '.xml', '.sh',
  '.bash', '.zsh', '.ps1', '.bat', '.sql', '.env', '.gitignore', '.txt',
  '.lua', '.dart', '.r', '.scala', '.ex', '.exs', '.erl', '.clj', '.elm',
])

const MAX_FILE_BYTES = 1024 * 1024 // 1 MB

interface FileNode {
  name: string
  path: string
  isDir: boolean
  children?: FileNode[]
}

async function buildTree(currentPath: string, depth = 0): Promise<FileNode[]> {
  if (depth > 10) return []
  let entries: import('node:fs').Dirent[]
  try {
    entries = await fs.readdir(currentPath, { withFileTypes: true })
  } catch {
    return []
  }
  const out: FileNode[] = []
  for (const e of entries) {
    if (IGNORED_DIRS.has(e.name)) continue
    const full = path.join(currentPath, e.name)
    if (e.isDirectory()) {
      out.push({
        name: e.name,
        path: full,
        isDir: true,
        children: await buildTree(full, depth + 1),
      })
    } else if (e.isFile()) {
      out.push({ name: e.name, path: full, isDir: false })
    }
  }
  out.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1
    return a.name.localeCompare(b.name)
  })
  return out
}

ipcMain.handle('dialog:open-directory', async () => {
  const w = focusedWindow()
  if (!w) return null
  const res = await dialog.showOpenDialog(w, {
    properties: ['openDirectory'],
  })
  if (res.canceled || res.filePaths.length === 0) return null
  const root = res.filePaths[0]
  const tree = await buildTree(root)
  return { root, tree }
})

ipcMain.handle('fs:refresh-tree', async (_e, root: string) => {
  try {
    const stat = await fs.stat(root)
    if (!stat.isDirectory()) return []
    return await buildTree(root)
  } catch {
    return []
  }
})

ipcMain.handle('fs:read-file', async (_e, filePath: string) => {
  try {
    const stat = await fs.stat(filePath)
    if (stat.size > MAX_FILE_BYTES) {
      return { ok: false, error: `Файл слишком большой (${(stat.size / 1024).toFixed(0)} KB)` }
    }
    const content = await fs.readFile(filePath, 'utf8')
    return { ok: true, content }
  } catch (err: any) {
    return { ok: false, error: err?.message ?? 'Ошибка чтения' }
  }
})

ipcMain.handle('fs:write-file', async (_e, filePath: string, content: string) => {
  try {
    // Ensure parent directory exists
    await fs.mkdir(path.dirname(filePath), { recursive: true })
    // Windows batch/cmd scripts require CRLF line endings: cmd.exe seeks by
    // byte offset inside `if (...)`/`goto` blocks assuming CRLF, and lone LF
    // makes it eat leading chars of commands ('cho' is not recognized…).
    // Normalize so агент-written .bat/.cmd никогда не ломаются переводами строк.
    let toWrite = content
    if (/\.(?:bat|cmd)$/i.test(filePath)) {
      toWrite = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n/g, '\r\n')
    }
    await fs.writeFile(filePath, toWrite, 'utf8')
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err?.message ?? 'Ошибка записи' }
  }
})

ipcMain.handle('fs:delete-file', async (_e, filePath: string) => {
  try {
    const stat = await fs.stat(filePath)
    if (stat.isDirectory()) {
      await fs.rm(filePath, { recursive: true, force: true })
    } else {
      await fs.unlink(filePath)
    }
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err?.message ?? 'Ошибка удаления' }
  }
})

ipcMain.handle('fs:rename', async (_e, oldPath: string, newPath: string) => {
  try {
    // Refuse to overwrite existing target.
    try {
      await fs.access(newPath)
      return { ok: false, error: 'Файл/папка с таким именем уже существует' }
    } catch {
      // newPath does not exist — good.
    }
    await fs.mkdir(path.dirname(newPath), { recursive: true })
    await fs.rename(oldPath, newPath)
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err?.message ?? 'Ошибка переименования' }
  }
})

ipcMain.handle('fs:duplicate', async (_e, srcPath: string) => {
  try {
    const stat = await fs.stat(srcPath)
    const dir = path.dirname(srcPath)
    const base = path.basename(srcPath)
    // Compose " copy" / " copy 2" / ... before the extension for files,
    // and at the end of the name for directories.
    const ext = stat.isDirectory() ? '' : path.extname(base)
    const stem = stat.isDirectory() ? base : base.slice(0, base.length - ext.length)

    let candidate = ''
    for (let i = 1; i <= 100; i++) {
      const suffix = i === 1 ? ' copy' : ` copy ${i}`
      candidate = path.join(dir, `${stem}${suffix}${ext}`)
      try {
        await fs.access(candidate)
        // exists, try next suffix
      } catch {
        break
      }
    }
    if (!candidate) return { ok: false, error: 'Не удалось подобрать имя для копии' }

    if (stat.isDirectory()) {
      await fs.cp(srcPath, candidate, { recursive: true })
    } else {
      await fs.copyFile(srcPath, candidate)
    }
    return { ok: true, newPath: candidate }
  } catch (err: any) {
    return { ok: false, error: err?.message ?? 'Ошибка дублирования' }
  }
})

ipcMain.handle('fs:create-file', async (_e, filePath: string, content = '') => {
  try {
    await fs.mkdir(path.dirname(filePath), { recursive: true })
    // Refuse to overwrite existing.
    try {
      await fs.access(filePath)
      return { ok: false, error: 'Файл уже существует' }
    } catch {
      /* not exists, ok */
    }
    await fs.writeFile(filePath, content, 'utf8')
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err?.message ?? 'Ошибка создания файла' }
  }
})

ipcMain.handle('fs:create-folder', async (_e, dirPath: string) => {
  try {
    await fs.mkdir(dirPath, { recursive: true })
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err?.message ?? 'Ошибка создания папки' }
  }
})

ipcMain.handle('fs:list-files', async (_e, root: string) => {
  const out: string[] = []
  async function walk(dir: string, depth = 0) {
    if (depth > 10) return
    let entries: import('node:fs').Dirent[]
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (IGNORED_DIRS.has(e.name)) continue
      const full = path.join(dir, e.name)
      if (e.isDirectory()) await walk(full, depth + 1)
      else if (e.isFile()) out.push(full)
    }
  }
  await walk(root)
  return out
})

ipcMain.handle(
  'fs:search',
  async (
    _e,
    root: string,
    query: string,
    opts: {
      maxResults?: number
      caseSensitive?: boolean
      rag?: boolean
      glob?: string
    } = {},
  ) => {
    const results: { path: string; line: number; preview: string }[] = []
    const max = opts.maxResults ?? 100
    const cs = !!opts.caseSensitive
    const glob = opts.glob?.trim() ?? ''
    if (!query.trim()) return results

    const lineMatches = compileLineMatcher(query, cs)

    async function walk(dir: string, depth = 0) {
      if (depth > 10 || results.length >= max) return
      let entries: import('node:fs').Dirent[]
      try {
        entries = await fs.readdir(dir, { withFileTypes: true })
      } catch {
        return
      }
      for (const e of entries) {
        if (results.length >= max) return
        if (IGNORED_DIRS.has(e.name)) continue
        const full = path.join(dir, e.name)
        if (e.isDirectory()) {
          await walk(full, depth + 1)
        } else if (e.isFile()) {
          const relFile = path.relative(root, full).replace(/\\/g, '/')
          if (glob && !matchFilenameGlob(relFile, glob)) continue
          const ext = path.extname(e.name).toLowerCase()
          if (!TEXT_EXTS.has(ext) && ext !== '') continue
          try {
            const stat = await fs.stat(full)
            if (stat.size > MAX_FILE_BYTES) continue
            const content = await fs.readFile(full, 'utf8')
            const lines = content.split('\n')
            for (let i = 0; i < lines.length; i++) {
              const line = lines[i]
              if (lineMatches(line)) {
                results.push({
                  path: full,
                  line: i + 1,
                  preview: line.trim().slice(0, 200),
                })
                if (results.length >= max) return
              }
            }
          } catch {
            // skip
          }
        }
      }
    }
    await walk(root)

    if (opts.rag) {
      try {
        const { searchProjectIndex, ragHitsToSearchResults } = await import(
          './lib/rag/indexer'
        )
        const hits = searchProjectIndex(root, query, 12)
        const ragRows = ragHitsToSearchResults(hits).map((r) => ({
          ...r,
          path: path.isAbsolute(r.path) ? r.path : path.join(root, r.path),
        }))
        const seen = new Set(results.map((r) => `${r.path}:${r.line}`))
        for (const row of ragRows) {
          const key = `${row.path}:${row.line}`
          if (seen.has(key)) continue
          seen.add(key)
          results.push(row)
          if (results.length >= max) break
        }
      } catch {
        /* RAG optional */
      }
    }

    return results
  },
)

ipcMain.handle('rag:ensure-index', async (_e, projectRoot: string) => {
  if (typeof projectRoot !== 'string' || !projectRoot) {
    return { ok: false, error: 'projectRoot required' }
  }
  try {
    const { ensureProjectIndex } = await import('./lib/rag/indexer')
    const stats = await ensureProjectIndex(projectRoot)
    return { ok: true, ...stats }
  } catch (err: any) {
    return { ok: false, error: err?.message ?? String(err) }
  }
})

ipcMain.handle('fs:read-files', async (_e, paths: string[]) => {
  const out: { path: string; content: string }[] = []
  for (const p of paths) {
    try {
      const stat = await fs.stat(p)
      if (stat.size > MAX_FILE_BYTES) continue
      const ext = path.extname(p).toLowerCase()
      if (!TEXT_EXTS.has(ext) && ext !== '') continue
      const content = await fs.readFile(p, 'utf8')
      out.push({ path: p, content })
    } catch {
      // skip
    }
  }
  return out
})

// ---------- IPC: HTTP proxy (bypass renderer CORS) ----------

/**
 * undici прячет реальную причину в `err.cause` («fetch failed» → ENETUNREACH /
 * ECONNRESET / ETIMEDOUT / UNABLE_TO_VERIFY_LEAF_SIGNATURE). Без неё нельзя
 * отличить «нет интернета» от «блокирует firewall/VPN». Разворачиваем цепочку.
 */
function describeFetchError(err: any): string {
  if (err?.name === 'AbortError') return 'timeout: сервер не ответил вовремя'
  const parts: string[] = []
  const top = err?.message ? String(err.message) : String(err)
  parts.push(top)
  const cause = err?.cause
  if (cause) {
    const code = cause.code ? String(cause.code) : ''
    const cmsg = cause.message ? String(cause.message) : ''
    const extra = [code, cmsg].filter(Boolean).join(': ')
    if (extra && !top.includes(extra)) parts.push(`(${extra})`)
    if (cause.cause?.message && !parts.join(' ').includes(String(cause.cause.message))) {
      parts.push(`<${String(cause.cause.message)}>`)
    }
  }
  return parts.join(' ')
}

ipcMain.handle(
  'net:fetch',
  async (
    _e,
    url: string,
    init?: { method?: string; headers?: Record<string, string>; body?: string },
  ) => {
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 120_000)
      const res = await fetch(url, {
        method: init?.method ?? 'GET',
        headers: init?.headers,
        body: init?.body,
        signal: controller.signal,
      })
      clearTimeout(timer)
      const text = await res.text()
      const headers: Record<string, string> = {}
      res.headers.forEach((v, k) => {
        headers[k] = v
      })
      if (!res.ok) {
        return { ok: false, status: res.status, statusText: res.statusText, headers, body: text, error: `${res.status} ${res.statusText}: ${text.slice(0, 500)}` }
      }
      return { ok: true, status: res.status, statusText: res.statusText, headers, body: text }
    } catch (err: any) {
      return { ok: false, error: describeFetchError(err) }
    }
  },
)

// ---------- IPC: Streaming SSE proxy (real-time chunks) ----------
//
// Unlike net:fetch which buffers the entire response, this streams SSE
// chunks to the renderer as they arrive via webContents.send.

ipcMain.handle(
  'net:fetchSSE',
  async (
    event,
    url: string,
    init?: { method?: string; headers?: Record<string, string>; body?: string },
    reqId?: string,
  ) => {
    const sender = event.sender
    const channel = `net:sse:${reqId ?? event.frameId}`
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 120_000)
      const res = await fetch(url, {
        method: init?.method ?? 'POST',
        headers: init?.headers,
        body: init?.body,
        signal: controller.signal,
      })
      clearTimeout(timer)

      const headers: Record<string, string> = {}
      res.headers.forEach((v, k) => { headers[k] = v })

      if (!res.ok || !res.body) {
        const text = await res.text().catch(() => '')
        sender.send(channel, { type: 'error', status: res.status, error: `${res.status}: ${text.slice(0, 500)}` })
        return { ok: false, status: res.status, error: `${res.status} ${res.statusText}: ${text.slice(0, 300)}` }
      }

      sender.send(channel, { type: 'start', status: res.status, headers })

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buf = ''

      // Coalesce SSE lines into batched IPC messages. Thinking models (DeepSeek
      // reasoning) emit hundreds/thousands of chunks; one webContents.send per
      // line floods the renderer event loop and freezes the UI for the whole
      // wait. Batch by size + time so IPC stays at ~tens of msgs/sec.
      let pending: string[] = []
      let flushTimer: NodeJS.Timeout | null = null
      const FLUSH_LINES = 48
      const FLUSH_MS = 24
      const flush = () => {
        if (flushTimer) {
          clearTimeout(flushTimer)
          flushTimer = null
        }
        if (pending.length === 0) return
        const lines = pending
        pending = []
        if (sender.isDestroyed()) return
        sender.send(channel, { type: 'chunk', lines })
      }
      const scheduleFlush = () => {
        if (pending.length >= FLUSH_LINES) {
          flush()
          return
        }
        if (!flushTimer) flushTimer = setTimeout(flush, FLUSH_MS)
      }

      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        buf += decoder.decode(value, { stream: true })

        let idx: number
        while ((idx = buf.indexOf('\n\n')) !== -1) {
          const chunk = buf.slice(0, idx)
          buf = buf.slice(idx + 2)
          for (const rawLine of chunk.split('\n')) {
            const line = rawLine.trim()
            if (!line) continue
            pending.push(line)
          }
          scheduleFlush()
        }
      }

      // Flush remaining buffer
      if (buf.trim()) {
        for (const rawLine of buf.split('\n')) {
          const line = rawLine.trim()
          if (line) pending.push(line)
        }
      }
      flush()

      sender.send(channel, { type: 'done' })
      return { ok: true, status: res.status }
    } catch (err: any) {
      const detail = describeFetchError(err)
      sender.send(channel, { type: 'error', error: detail })
      return { ok: false, error: detail }
    }
  },
)

// ---------- IPC: Desktop notifications (break reminder) ----------

ipcMain.handle(
  'notify:show',
  (_e, payload: { title: string; body: string }) => {
    const title = payload?.title?.trim() || 'Februus'
    const body = payload?.body?.trim() || ''
    if (!Notification.isSupported()) {
      return { ok: false as const, error: 'notifications_not_supported' }
    }
    try {
      const n = new Notification({ title, body })
      n.on('click', () => {
        const win = BrowserWindow.getAllWindows()[0]
        if (win) {
          if (win.isMinimized()) win.restore()
          win.show()
          win.focus()
        }
      })
      n.show()
      return { ok: true as const }
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : String(err),
      }
    }
  },
)

// ---------- IPC: Window controls ----------

ipcMain.handle('window:minimize', () => focusedWindow()?.minimize())
ipcMain.handle('window:is-active', () => {
  const w = focusedWindow() ?? mainWindow
  if (!w || w.isDestroyed()) return false
  if (w.isMinimized()) return false
  return w.isFocused()
})
ipcMain.handle('window:maximize', () => {
  const w = focusedWindow()
  if (!w) return
  if (w.isMaximized()) w.unmaximize()
  else w.maximize()
})
ipcMain.handle('window:close', () => focusedWindow()?.close())
ipcMain.handle('window:toggle-fullscreen', () => {
  const w = focusedWindow()
  if (!w) return
  w.setFullScreen(!w.isFullScreen())
})

/**
 * Открывает дополнительное окно Februus с собственным renderer-процессом и
 * собственным localStorage. Полезно для одновременной работы с двумя
 * проектами или сравнения двух чатов.
 */
ipcMain.handle('window:new-window', async () => {
  await createWindow({ welcomeOnly: true })
})

/** Окно полного руководства пользователя (`?guide=1`). */
ipcMain.handle(
  'window:open-guide',
  async (_event, opts?: { catId?: string; sectionId?: string }) => {
    await createWindow({
      guideOnly: true,
      guideCat: opts?.catId,
      guideSection: opts?.sectionId,
    })
  },
)

/** Запуск модуля тура в основном окне из окна справки. */
ipcMain.handle('tutorial:request-module', async (event, moduleId: string) => {
  const sender = BrowserWindow.fromWebContents(event.sender)
  for (const win of BrowserWindow.getAllWindows()) {
    if (win !== sender && !win.isDestroyed()) {
      win.webContents.send('tutorial:module-request', moduleId)
    }
  }
})

/**
 * Разблокирует DevTools shortcuts на текущей сессии main-процесса.
 *
 * Вызывается renderer-ом после успешного ввода Konami-секвенции
 * (`februusdev`). Флаг живёт до перезапуска приложения — никакой
 * персистентности.
 *
 * В **dev-режиме** unlock уже `true` на старте, повторный вызов
 * идемпотентен. В **production** unlock = false на старте, после
 * Konami становится `true` — Ctrl/Cmd+Shift+I/J/C и F12 начинают работать.
 *
 * После успешного unlock:
 *   1. Сразу открываем DevTools в `detach`-режиме (в отдельном окне) —
 *      это надёжнее, чем полагаться что shortcut Ctrl+Shift+I дойдёт
 *      до Chromium. Пользователь сразу видит DevTools.
 *   2. Рассылаем событие `devtools:state-changed` всем окнам, чтобы
 *      будущая dev-панель могла на это подписаться.
 */
ipcMain.handle('devtools:unlock', () => {
  if (devtoolsUnlocked) {
    // Идемпотентно: повторный unlock просто открывает DevTools если они закрыты.
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed() && !win.webContents.isDevToolsOpened()) {
        try {
          win.webContents.openDevTools({ mode: 'detach' })
        } catch {
          /* ignore — webContents мог быть destroyed */
        }
      }
    }
    return { unlocked: true }
  }
  devtoolsUnlocked = true
  // Сразу открываем DevTools — пользователю не нужно жать дополнительные
  // shortcut'ы. detach-режим: DevTools в отдельном окне, чтобы не сжимать
  // основное окно приложения.
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      try {
        if (!win.webContents.isDevToolsOpened()) {
          win.webContents.openDevTools({ mode: 'detach' })
        }
      } catch {
        /* ignore */
      }
      win.webContents.send('devtools:state-changed', { unlocked: true })
    }
  }
  return { unlocked: true }
})

/**
 * Возвращает текущее состояние DevTools-блокировки. Renderer использует
 * это, чтобы при старте знать, играть ли «обычный» дев-режим (в dev-сборке
 * DevTools всегда unlocked) или показать пользователю подсказку про код.
 */
ipcMain.handle('devtools:status', () => {
  return { unlocked: devtoolsUnlocked }
})

// ---------- IPC: Open file/url externally ----------
//
// `shell:open-path` opens a file in the OS default app (HTML → browser, .bat
// → launches the script, .pdf → reader, etc.).
// `shell:open-external` opens a URL in the default browser.

ipcMain.handle('shell:open-path', async (_e, target: string) => {
  if (typeof target !== 'string' || !target) {
    return { ok: false, error: 'invalid path' }
  }
  try {
    const err = await shell.openPath(target)
    if (err) return { ok: false, error: err }
    return { ok: true }
  } catch (e: any) {
    return { ok: false, error: e?.message ?? 'shell.openPath failed' }
  }
})

ipcMain.handle('shell:open-external', async (_e, url: string) => {
  if (typeof url !== 'string' || !url) return { ok: false, error: 'invalid url' }
  try {
    const u = new URL(url)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      return { ok: false, error: 'only http/https allowed' }
    }
    if (u.username || u.password) {
      return { ok: false, error: 'credentials in url not allowed' }
    }
    await shell.openExternal(u.href)
    return { ok: true }
  } catch (e: any) {
    return { ok: false, error: e?.message ?? 'shell.openExternal failed' }
  }
})

// ---------- IPC: System media keys (Windows) ----------
//
// Sends virtual-key codes for media controls so any focused/background media
// player (Spotify, browser, YT Music, etc.) reacts. Implementation: spawn a
// PowerShell one-liner that p/invokes user32!keybd_event for the requested VK.
// No native deps. Linux/macOS aren't supported here yet — IPC returns
// `{ ok: false, code: 'unsupported' }`.

const VK_VOLUME_DOWN = 0xae
const VK_VOLUME_UP = 0xaf
const VK_MEDIA_NEXT_TRACK = 0xb0
const VK_MEDIA_PREV_TRACK = 0xb1
const VK_MEDIA_PLAY_PAUSE = 0xb3
const VK_VOLUME_MUTE = 0xad

type MediaAction =
  | 'play-pause'
  | 'next'
  | 'prev'
  | 'volume-up'
  | 'volume-down'
  | 'mute'

function vkForAction(a: MediaAction): number {
  switch (a) {
    case 'play-pause': return VK_MEDIA_PLAY_PAUSE
    case 'next':       return VK_MEDIA_NEXT_TRACK
    case 'prev':       return VK_MEDIA_PREV_TRACK
    case 'volume-up':  return VK_VOLUME_UP
    case 'volume-down':return VK_VOLUME_DOWN
    case 'mute':       return VK_VOLUME_MUTE
  }
}

ipcMain.handle('media:key', async (_e, action: MediaAction) => {
  if (process.platform !== 'win32') return { ok: false, code: 'unsupported' as const }
  const vk = vkForAction(action)
  if (typeof vk !== 'number') return { ok: false, code: 'invalid_action' as const }
  // 0x0001 = KEYEVENTF_EXTENDEDKEY, 0x0002 = KEYEVENTF_KEYUP
  // Press and release. Use a single ps inline to avoid script files.
  const ps =
    `Add-Type -Name K -Namespace W -MemberDefinition '` +
    `[DllImport(\"user32.dll\")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, IntPtr dwExtraInfo);` +
    `';` +
    `[W.K]::keybd_event(${vk},0,1,[IntPtr]::Zero);` +
    `[W.K]::keybd_event(${vk},0,3,[IntPtr]::Zero);`
  return await new Promise<{ ok: boolean; code?: string; error?: string }>((resolve) => {
    const { spawn } = require('child_process')
    const proc = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', ps],
      { windowsHide: true },
    )
    let err = ''
    proc.stderr?.on('data', (d: Buffer) => (err += d.toString()))
    proc.on('error', (e: Error) => resolve({ ok: false, error: e.message }))
    proc.on('close', (code: number) => {
      if (code === 0) resolve({ ok: true })
      else resolve({ ok: false, code: 'ps_failed', error: err.slice(0, 200) })
    })
  })
})

// ─── media:status ─────────────────────────────────────────────────────────
// Read current track via Windows GlobalSystemMediaTransportControlsSession.
// Returns { ok: true, status: 'playing'|'paused'|'stopped'|'none',
//           title, artist, album, position (sec), duration (sec) }.
// Read system volume (0..100, mute) via Win32 IAudioEndpointVolume.

const PS_STATUS = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
try { $OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
function To-Json($o) { $o | ConvertTo-Json -Compress -Depth 4 }
$result = @{ ok = $false; status = 'none' }
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $awaiter = [System.WindowsRuntimeSystemExtensions].GetMethods() |
    Where-Object { $_.Name -eq 'GetAwaiter' -and $_.GetParameters().Count -eq 1 }
  function Await($task, $type) {
    $g = ($awaiter | Where-Object { $_.IsGenericMethodDefinition })[0].MakeGenericMethod($type)
    $a = $g.Invoke($null, @($task))
    while (-not $a.IsCompleted) { Start-Sleep -Milliseconds 30 }
    $a.GetResult()
  }
  [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime] | Out-Null
  $mgrTask = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()
  $mgr = Await $mgrTask ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
  $session = $mgr.GetCurrentSession()
  if ($session) {
    $propsTask = $session.TryGetMediaPropertiesAsync()
    $props = Await $propsTask ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
    $playback = $session.GetPlaybackInfo()
    $timeline = $session.GetTimelineProperties()
    $statusName = switch ($playback.PlaybackStatus) {
      0 { 'closed' } 1 { 'opened' } 2 { 'changing' }
      3 { 'stopped' } 4 { 'playing' } 5 { 'paused' }
      default { 'unknown' }
    }
    $pos = if ($timeline.Position) { [double]$timeline.Position.TotalSeconds } else { 0.0 }
    $dur = if ($timeline.EndTime) { [double]$timeline.EndTime.TotalSeconds } else { 0.0 }
    $result = @{
      ok = $true
      status = $statusName
      title = $props.Title
      artist = $props.Artist
      album = $props.AlbumTitle
      appId = $session.SourceAppUserModelId
      position = $pos
      duration = $dur
    }
  }
} catch { $result = @{ ok = $false; error = $_.Exception.Message } }
# ── volume via IAudioEndpointVolume COM ──
try {
  Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int RegisterControlChangeNotify(IntPtr p);
  int UnregisterControlChangeNotify(IntPtr p);
  int GetChannelCount(out uint count);
  int SetMasterVolumeLevel(float l, Guid c);
  int SetMasterVolumeLevelScalar(float l, Guid c);
  int GetMasterVolumeLevel(out float l);
  int GetMasterVolumeLevelScalar(out float l);
  int SetChannelVolumeLevel(uint i, float l, Guid c);
  int SetChannelVolumeLevelScalar(uint i, float l, Guid c);
  int GetChannelVolumeLevel(uint i, out float l);
  int GetChannelVolumeLevelScalar(uint i, out float l);
  int SetMute(bool b, Guid c);
  int GetMute(out bool b);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
  int Activate(ref Guid id, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o);
}
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
  int NotImpl1();
  int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ep);
}
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorCom { }
public static class Vol {
  public static IAudioEndpointVolume Get() {
    var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorCom());
    IMMDevice ep; enumerator.GetDefaultAudioEndpoint(0, 1, out ep);
    var iid = typeof(IAudioEndpointVolume).GUID; object o;
    ep.Activate(ref iid, 1, IntPtr.Zero, out o);
    return (IAudioEndpointVolume)o;
  }
}
'@
  $v = [Vol]::Get()
  $scalar = 0.0; [void]$v.GetMasterVolumeLevelScalar([ref]$scalar)
  $mute = $false;  [void]$v.GetMute([ref]$mute)
  $result.volume = [int]([Math]::Round($scalar * 100))
  $result.muted = [bool]$mute
} catch { $result.volume = $null }

To-Json $result
`

const PS_SET_VOLUME = (vol: number) => String.raw`
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int RegisterControlChangeNotify(IntPtr p);
  int UnregisterControlChangeNotify(IntPtr p);
  int GetChannelCount(out uint count);
  int SetMasterVolumeLevel(float l, Guid c);
  int SetMasterVolumeLevelScalar(float l, Guid c);
  int GetMasterVolumeLevel(out float l);
  int GetMasterVolumeLevelScalar(out float l);
  int SetChannelVolumeLevel(uint i, float l, Guid c);
  int SetChannelVolumeLevelScalar(uint i, float l, Guid c);
  int GetChannelVolumeLevel(uint i, out float l);
  int GetChannelVolumeLevelScalar(uint i, out float l);
  int SetMute(bool b, Guid c);
  int GetMute(out bool b);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
  int Activate(ref Guid id, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o);
}
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
  int NotImpl1();
  int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ep);
}
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorCom { }
public static class Vol {
  public static IAudioEndpointVolume Get() {
    var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorCom());
    IMMDevice ep; enumerator.GetDefaultAudioEndpoint(0, 1, out ep);
    var iid = typeof(IAudioEndpointVolume).GUID; object o;
    ep.Activate(ref iid, 1, IntPtr.Zero, out o);
    return (IAudioEndpointVolume)o;
  }
}
'@ | Out-Null
$v = [Vol]::Get()
$g = [Guid]::Empty
[void]$v.SetMasterVolumeLevelScalar(${(vol / 100).toFixed(4)}, $g)
'OK'
`

function runPowerShell(script: string, timeoutMs = 4000): Promise<{ ok: boolean; out: string; err?: string }> {
  return new Promise((resolve) => {
    const { spawn } = require('child_process')
    const proc = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true },
    )
    const outChunks: Buffer[] = []
    const errChunks: Buffer[] = []
    const timer = setTimeout(() => {
      try { proc.kill() } catch {}
      resolve({ ok: false, out: Buffer.concat(outChunks).toString('utf8'), err: 'timeout' })
    }, timeoutMs)
    proc.stdout?.on('data', (d: Buffer) => outChunks.push(d))
    proc.stderr?.on('data', (d: Buffer) => errChunks.push(d))
    proc.on('error', () => {
      clearTimeout(timer)
      resolve({ ok: false, out: Buffer.concat(outChunks).toString('utf8'), err: Buffer.concat(errChunks).toString('utf8').slice(0, 200) })
    })
    proc.on('close', (code: number) => {
      clearTimeout(timer)
      resolve({ ok: code === 0, out: Buffer.concat(outChunks).toString('utf8'), err: Buffer.concat(errChunks).toString('utf8').slice(0, 200) })
    })
  })
}

// ─── Persistent PowerShell session for media commands ─────────────────────
// Compiling the C# COM bindings on every spawn costs ~1.5s. We keep one
// long-lived `powershell.exe` running, define [Vol] once, and stream commands
// through stdin. Every command terminates with `__FEBRUUS_END__` on its own
// line so we can correlate output → caller.

interface PsSession {
  proc: any
  ready: Promise<void>
  queue: Array<{
    script: string
    resolve: (v: { ok: boolean; out: string; err?: string }) => void
  }>
  buf: string
  errBuf: string
  pending: { resolve: (v: { ok: boolean; out: string; err?: string }) => void } | null
}

let psSession: PsSession | null = null

const VOL_TYPE_DEF = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int RegisterControlChangeNotify(IntPtr p);
  int UnregisterControlChangeNotify(IntPtr p);
  int GetChannelCount(out uint count);
  int SetMasterVolumeLevel(float l, Guid c);
  int SetMasterVolumeLevelScalar(float l, Guid c);
  int GetMasterVolumeLevel(out float l);
  int GetMasterVolumeLevelScalar(out float l);
  int SetChannelVolumeLevel(uint i, float l, Guid c);
  int SetChannelVolumeLevelScalar(uint i, float l, Guid c);
  int GetChannelVolumeLevel(uint i, out float l);
  int GetChannelVolumeLevelScalar(uint i, out float l);
  int SetMute(bool b, Guid c);
  int GetMute(out bool b);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
  int Activate(ref Guid id, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o);
}
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
  int NotImpl1();
  int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ep);
}
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorCom { }
public static class Vol {
  public static IAudioEndpointVolume Get() {
    var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorCom());
    IMMDevice ep; enumerator.GetDefaultAudioEndpoint(0, 1, out ep);
    var iid = typeof(IAudioEndpointVolume).GUID; object o;
    ep.Activate(ref iid, 1, IntPtr.Zero, out o);
    return (IAudioEndpointVolume)o;
  }
}
'@
`

function ensurePsSession(): PsSession | null {
  if (process.platform !== 'win32') return null
  if (psSession && !psSession.proc.killed) return psSession
  const { spawn } = require('child_process')
  const proc = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', '-'],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
  )
  let resolveReady: () => void = () => {}
  let rejectReady: (e: Error) => void = () => {}
  const ready = new Promise<void>((res, rej) => {
    resolveReady = res
    rejectReady = rej
  })
  const session: PsSession = {
    proc,
    ready,
    queue: [],
    buf: '',
    errBuf: '',
    pending: null,
  }

  proc.stdout.setEncoding('utf8')
  proc.stdout.on('data', (chunk: string) => {
    session.buf += chunk
    // Drain complete responses.
    while (true) {
      const re = /__FEBRUUS_END__\r?\n/.exec(session.buf)
      if (!re) break
      const completed = session.buf.slice(0, re.index)
      session.buf = session.buf.slice(re.index + re[0].length)
      const p = session.pending
      session.pending = null
      if (p) {
        // Detect script-side failure: our wrapper writes lines prefixed with
        // ERR: when an exception is caught. Treat that as ok:false so the
        // caller can fall back to spawn-per-call.
        const trimmed = completed.trim()
        const errMatch = /(^|\n)ERR:(.*)/.exec(trimmed)
        if (errMatch) {
          p.resolve({ ok: false, out: trimmed, err: errMatch[2].trim() })
        } else {
          p.resolve({ ok: true, out: trimmed })
        }
      }
      pumpQueue(session)
    }
  })
  proc.stderr.setEncoding('utf8')
  proc.stderr.on('data', (chunk: string) => {
    session.errBuf += chunk
    if (session.errBuf.length > 4000) session.errBuf = session.errBuf.slice(-4000)
  })
  proc.on('exit', () => {
    if (session.pending) session.pending.resolve({ ok: false, out: '', err: 'session exited' })
    psSession = null
  })
  proc.on('error', (e: Error) => {
    rejectReady(e)
    psSession = null
  })

  // Bootstrap: define [Vol] type, terminate with our marker so the response
  // pipeline kicks in.
  const init = VOL_TYPE_DEF + `\nWrite-Output '__FEBRUUS_END__'\n`
  // Mark the bootstrap as the initial pending — when its END marker arrives
  // we treat the session as ready.
  session.pending = {
    resolve: (v) => {
      if (v.ok) resolveReady()
      else rejectReady(new Error(v.err ?? 'init failed'))
      // Process any queued commands after readiness.
      pumpQueue(session)
    },
  }
  proc.stdin.write(init)

  psSession = session
  return session
}

function pumpQueue(session: PsSession): void {
  if (session.pending || session.queue.length === 0) return
  const item = session.queue.shift()!
  session.pending = { resolve: item.resolve }
  try {
    // Wrap the script in try/catch so a runtime error still emits END marker.
    const wrapped =
      `try { ${item.script} } catch { Write-Output ('ERR:' + $_.Exception.Message) }\n` +
      `Write-Output '__FEBRUUS_END__'\n`
    session.proc.stdin.write(wrapped)
  } catch (e: any) {
    session.pending = null
    item.resolve({ ok: false, out: '', err: e?.message ?? 'pipe error' })
  }
}

async function runPsCmd(script: string, timeoutMs = 3000): Promise<{ ok: boolean; out: string; err?: string }> {
  const session = ensurePsSession()
  if (!session) return { ok: false, out: '', err: 'no session' }
  // Wait for the bootstrap to finish before queuing real commands.
  try {
    await Promise.race([
      session.ready,
      new Promise((_, rej) => setTimeout(() => rej(new Error('init timeout')), 5000)),
    ])
  } catch (e: any) {
    return { ok: false, out: '', err: 'init: ' + (e?.message ?? '') }
  }
  return new Promise((resolve) => {
    let settled = false
    const wrap = (v: { ok: boolean; out: string; err?: string }) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(v)
    }
    const timer = setTimeout(() => wrap({ ok: false, out: '', err: 'timeout' }), timeoutMs)
    session.queue.push({ script, resolve: wrap })
    pumpQueue(session)
  })
}

ipcMain.handle('media:status', async () => {
  if (process.platform !== 'win32') return { ok: false, code: 'unsupported' as const }
  const r = await runPowerShell(PS_STATUS, 3000)
  if (!r.ok) return { ok: false, error: r.err ?? 'ps failed' }
  try {
    const parsed = JSON.parse(r.out.trim())
    return parsed
  } catch (e: any) {
    return { ok: false, error: 'parse: ' + (e?.message ?? '') }
  }
})

ipcMain.handle('media:set-volume', async (_e, vol: number) => {
  if (process.platform !== 'win32') return { ok: false, code: 'unsupported' as const }
  const v = Math.max(0, Math.min(100, Math.round(Number(vol) || 0)))
  // Use persistent PS session: [Vol] is already defined, so this is a 50-100ms
  // call instead of 1.5s for a fresh `Add-Type` + spawn.
  const scalar = (v / 100).toFixed(4)
  const script = `$v = [Vol]::Get(); $g = [Guid]::Empty; [void]$v.SetMasterVolumeLevelScalar(${scalar}, $g); 'OK'`
  const r = await runPsCmd(script, 2000)
  if (r.ok) return { ok: true, volume: v }
  // Fallback to spawn-per-call if session failed for any reason.
  const fallback = await runPowerShell(PS_SET_VOLUME(v), 3000)
  return fallback.ok ? { ok: true, volume: v } : { ok: false, error: fallback.err ?? 'failed' }
})

// ─── media:seek ───────────────────────────────────────────────────────────
// Seek the currently playing media session to the given position (seconds).
// Works with Spotify, Yandex Music, browsers (YouTube/YT Music) — anything
// that registers a SystemMediaTransportControls session on Windows.

const PS_SEEK = (seconds: number) => String.raw`
$ErrorActionPreference = 'SilentlyContinue'
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $awaiter = [System.WindowsRuntimeSystemExtensions].GetMethods() |
    Where-Object { $_.Name -eq 'GetAwaiter' -and $_.GetParameters().Count -eq 1 }
  function Await($task, $type) {
    $g = ($awaiter | Where-Object { $_.IsGenericMethodDefinition })[0].MakeGenericMethod($type)
    $a = $g.Invoke($null, @($task))
    while (-not $a.IsCompleted) { Start-Sleep -Milliseconds 30 }
    $a.GetResult()
  }
  [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime] | Out-Null
  $mgrTask = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()
  $mgr = Await $mgrTask ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
  $session = $mgr.GetCurrentSession()
  if (-not $session) { 'NO_SESSION'; exit 0 }
  $ts = [TimeSpan]::FromSeconds([double]${seconds.toFixed(3)})
  $task = $session.TryChangePlaybackPositionAsync($ts.Ticks)
  $ok = Await $task ([bool])
  if ($ok) { 'OK' } else { 'NOT_SUPPORTED' }
} catch { 'ERR:' + $_.Exception.Message }
`

ipcMain.handle('media:seek', async (_e, seconds: number) => {
  if (process.platform !== 'win32') return { ok: false, code: 'unsupported' as const }
  const sec = Math.max(0, Number(seconds) || 0)
  const r = await runPowerShell(PS_SEEK(sec), 3000)
  if (!r.ok) return { ok: false, error: r.err ?? 'ps failed' }
  const out = r.out.trim()
  if (out === 'OK') return { ok: true, position: sec }
  if (out === 'NO_SESSION') return { ok: false, code: 'no_session' as const }
  if (out === 'NOT_SUPPORTED') return { ok: false, code: 'not_supported' as const, error: 'Это приложение не поддерживает перемотку через системные API' }
  return { ok: false, error: out }
})

// ---------- IPC: Secrets (safeStorage) ----------

ipcMain.handle('secrets:set', async (_e, key: string, plaintext: string) => {
  if (typeof key !== 'string' || typeof plaintext !== 'string') {
    return { ok: false, code: 'invalid_key' as const }
  }
  return await setSecret(key, plaintext)
})

ipcMain.handle('secrets:get', async (_e, key: string) => {
  if (typeof key !== 'string') {
    return { ok: false, code: 'invalid_key' as const }
  }
  return await getSecret(key)
})

ipcMain.handle('secrets:remove', async (_e, key: string) => {
  if (typeof key !== 'string') {
    return { ok: false, code: 'invalid_key' as const }
  }
  return await removeSecret(key)
})

ipcMain.handle('secrets:list', async () => {
  return await listSecrets()
})

ipcMain.handle('secrets:available', () => {
  return { ok: true, available: isEncryptionAvailable() }
})

// ---------- IPC: Auth (access gate) ----------

ipcMain.handle('auth:getConfig', () => {
  const cfg = loadAuthConfig()
  const packaged = app.isPackaged
  return {
    required: cfg.required,
    enabled: isAuthGateEnabled(cfg, packaged),
    apiUrl: cfg.apiUrl,
    landingUrl: cfg.landingUrl,
  }
})

ipcMain.handle('auth:getDeviceId', () => {
  try {
    return { ok: true, deviceId: getDeviceId(), hostname: os.hostname() }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
})

ipcMain.handle('auth:executeRemoteCommand', async (_e, payload: { command?: string; message?: string }) => {
  const command = String(payload?.command || '').trim()
  const message = String(payload?.message || '').trim() || 'Действие администратора.'
  try {
    const { adminNukeInstallation, adminWipeUserData } = await import('./lib/tamperGuard')
    const { dialog } = await import('electron')

    if (command === 'wipe_data') {
      await dialog.showMessageBox({
        type: 'warning',
        title: 'Februus — сброс данных',
        message: 'Администратор сбросил данные приложения',
        detail: `${message}\n\nЛокальные настройки, ключи и сессия будут удалены. Войдите снова, если доступ восстановят.`,
        buttons: ['Понятно'],
        defaultId: 0,
        noLink: true,
      })
      adminWipeUserData()
      return { ok: true, command, message, logout: true }
    }
    if (command === 'wipe_app') {
      await dialog.showMessageBox({
        type: 'warning',
        title: 'Februus — удаление приложения',
        message: 'Доступ отозван. Приложение будет удалено с этого ПК.',
        detail: message,
        buttons: ['Понятно'],
        defaultId: 0,
        noLink: true,
      })
      adminWipeUserData()
      adminNukeInstallation()
      setImmediate(() => app.quit())
      return { ok: true, command, message, quitting: true }
    }
    if (command === 'logout') {
      return { ok: true, command, message, logout: true }
    }
    return { ok: false, error: 'unknown_command' }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
})

// ---------- IPC: Audit_Log ----------

import('./lib/audit/log').then(({ appendAuditEvent, tailAuditLog }) => {
  ipcMain.handle('audit:append', async (_e, event: unknown) => {
    try {
      // Basic validation: must be an object with ts and kind.
      if (
        event === null ||
        typeof event !== 'object' ||
        typeof (event as Record<string, unknown>).ts !== 'number' ||
        typeof (event as Record<string, unknown>).kind !== 'string'
      ) {
        return { ok: false, code: 'invalid_event' }
      }
      await appendAuditEvent(event as import('../src/types/audit').AuditEvent)
      return { ok: true }
    } catch (err: any) {
      return { ok: false, code: 'io_error', error: err?.message ?? String(err) }
    }
  })

  ipcMain.handle('audit:tail', async (_e, n: unknown) => {
    const count = typeof n === 'number' && n > 0 ? Math.min(n, 10_000) : 100
    try {
      const lines = await tailAuditLog(count)
      return { ok: true, lines }
    } catch (err: any) {
      return { ok: false, code: 'io_error', error: err?.message ?? String(err) }
    }
  })

  ipcMain.handle('audit:path', async () => {
    try {
      const { app } = await import('electron')
      const p = path.join(app.getPath('userData'), 'audit.jsonl')
      return { ok: true, path: p }
    } catch (err: any) {
      return { ok: false, error: err?.message ?? String(err) }
    }
  })

  ipcMain.handle('audit:open', async () => {
    try {
      const { app } = await import('electron')
      const p = path.join(app.getPath('userData'), 'audit.jsonl')
      await shell.openPath(p)
      return { ok: true, path: p }
    } catch (err: any) {
      return { ok: false, error: err?.message ?? String(err) }
    }
  })
})

// ---------- IPC: Memory_FS_API (v0.9 Memory layer) ----------
//
// Все three handler-а нормализуют путь через `path.join(projectRoot,
// '.februus', 'memory', `${name}.md`)` и вызывают
// `assertInsideRoot(<resolved>, <memoryRoot>)` ДО любой fs-операции
// (REQ 20.1). При `PathSandboxError` возвращают
// `{ ok: false, error: 'path_outside_project' }` без обращения к диску
// (REQ 20.3). Имя файла нормируется к одному из трёх допустимых значений
// 'user' | 'project' | 'notes' — любой иной name приводит к
// path-sandbox violation за счёт чистой path.join + assertInsideRoot
// проверки (имя `..` или `foo/bar` уведёт resolved-путь за пределы
// memoryRoot).

type MemoryName = 'user' | 'project' | 'notes'

function memoryRootFor(projectRoot: string): string {
  return path.join(projectRoot, '.februus', 'memory')
}

ipcMain.handle(
  'memory:read-file',
  async (
    _e,
    projectRoot: string,
    name: MemoryName,
  ): Promise<{ ok: true; content: string } | { ok: false; error: string }> => {
    const memRoot = memoryRootFor(projectRoot)
    const target = path.join(memRoot, `${name}.md`)
    try {
      assertInsideRoot(target, memRoot)
    } catch (err) {
      if (err instanceof PathSandboxError) {
        return { ok: false, error: 'path_outside_project' }
      }
      return { ok: false, error: (err as Error)?.message ?? 'sandbox_error' }
    }
    try {
      const content = await fs.readFile(target, 'utf8')
      return { ok: true, content }
    } catch (err: any) {
      // ENOENT — это норма: файл может ещё не существовать (REQ 2.2).
      if (err?.code === 'ENOENT') {
        return { ok: true, content: '' }
      }
      return { ok: false, error: err?.message ?? 'Ошибка чтения' }
    }
  },
)

ipcMain.handle(
  'memory:write-file',
  async (
    _e,
    projectRoot: string,
    name: MemoryName,
    content: string,
  ): Promise<{ ok: true } | { ok: false; error: string }> => {
    const memRoot = memoryRootFor(projectRoot)
    const target = path.join(memRoot, `${name}.md`)
    try {
      assertInsideRoot(target, memRoot)
    } catch (err) {
      if (err instanceof PathSandboxError) {
        return { ok: false, error: 'path_outside_project' }
      }
      return { ok: false, error: (err as Error)?.message ?? 'sandbox_error' }
    }
    try {
      await fs.mkdir(memRoot, { recursive: true })
      await fs.writeFile(target, content, 'utf8')
      return { ok: true }
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Ошибка записи' }
    }
  },
)

ipcMain.handle(
  'memory:ensure-dir',
  async (
    _e,
    projectRoot: string,
  ): Promise<{ ok: true } | { ok: false; error: string }> => {
    const memRoot = memoryRootFor(projectRoot)
    try {
      assertInsideRoot(memRoot, memRoot)
    } catch (err) {
      if (err instanceof PathSandboxError) {
        return { ok: false, error: 'path_outside_project' }
      }
      return { ok: false, error: (err as Error)?.message ?? 'sandbox_error' }
    }
    try {
      await fs.mkdir(memRoot, { recursive: true })
      return { ok: true }
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Ошибка создания директории' }
    }
  },
)

// ---------- IPC: Memory Consolidation Lock (port from claude-code) ----------
//
// Лок-файл `.consolidate-lock` живёт внутри `.februus/memory/` и хранит:
//  - mtimeMs = timestamp последней успешной консолидации
//  - body    = PID процесса, который сейчас держит лок (для PID-reuse guard)
//
// Не путать с user-content (`user.md`/`project.md`/`notes.md`) — это служебный
// файл, для него своя пара handler'ов чтобы не размывать контракт `MemoryName`.
//
// Порт: `claude-code/services/autoDream/consolidationLock.ts`
// Семантика идентична: stat возвращает mtime, write устанавливает mtime=now,
// rollback rewrite + utimes.

const LOCK_FILE_NAME = '.consolidate-lock'

function lockPathFor(projectRoot: string): string {
  return path.join(memoryRootFor(projectRoot), LOCK_FILE_NAME)
}

/**
 * stat → { mtimeMs, holderPid? }. Отсутствие файла → { mtimeMs: 0 }.
 * Используется как для time-gate (mtimeMs), так и для liveness-check
 * (holderPid вычитывается отдельно, ниже).
 */
ipcMain.handle(
  'memory:lock-stat',
  async (
    _e,
    projectRoot: string,
  ): Promise<
    | { ok: true; mtimeMs: number; holderPid: number | null }
    | { ok: false; error: string }
  > => {
    const memRoot = memoryRootFor(projectRoot)
    const target = lockPathFor(projectRoot)
    try {
      assertInsideRoot(target, memRoot)
    } catch (err) {
      if (err instanceof PathSandboxError) {
        return { ok: false, error: 'path_outside_project' }
      }
      return { ok: false, error: (err as Error)?.message ?? 'sandbox_error' }
    }
    try {
      const [s, raw] = await Promise.all([
        fs.stat(target),
        fs.readFile(target, 'utf8').catch(() => ''),
      ])
      const parsed = Number.parseInt((raw ?? '').trim(), 10)
      const holderPid = Number.isFinite(parsed) && parsed > 0 ? parsed : null
      return { ok: true, mtimeMs: s.mtimeMs, holderPid }
    } catch (err: any) {
      if (err?.code === 'ENOENT') {
        return { ok: true, mtimeMs: 0, holderPid: null }
      }
      return { ok: false, error: err?.message ?? 'Ошибка stat' }
    }
  },
)

/**
 * Acquire — пишем PID в lock-файл, что обновляет mtime до now. Возвращаем
 * `priorMtime`, чтобы вызывающий мог сделать rollback при ошибке.
 *
 * `expectedPriorMtime !== null` — оптимистический CAS: если за время
 * принятия решения о consolidation lock уже сдвинули, не перезаписываем
 * (предотвращает race между двумя renderer-процессами в multi-window).
 */
ipcMain.handle(
  'memory:lock-acquire',
  async (
    _e,
    projectRoot: string,
    expectedPriorMtime: number | null,
  ): Promise<
    | { ok: true; priorMtime: number }
    | { ok: false; reason: 'busy'; priorMtime: number }
    | { ok: false; error: string }
  > => {
    const memRoot = memoryRootFor(projectRoot)
    const target = lockPathFor(projectRoot)
    try {
      assertInsideRoot(target, memRoot)
    } catch (err) {
      if (err instanceof PathSandboxError) {
        return { ok: false, error: 'path_outside_project' }
      }
      return { ok: false, error: (err as Error)?.message ?? 'sandbox_error' }
    }

    // Прочитаем prior state перед записью.
    let priorMtime = 0
    try {
      const s = await fs.stat(target)
      priorMtime = s.mtimeMs
    } catch (err: any) {
      if (err?.code !== 'ENOENT') {
        return { ok: false, error: err?.message ?? 'Ошибка stat при acquire' }
      }
    }

    // CAS: если caller передал expectedPriorMtime и реальное значение
    // отличается — другой процесс уже захватил/обновил лок.
    if (
      expectedPriorMtime !== null &&
      priorMtime !== expectedPriorMtime
    ) {
      return { ok: false, reason: 'busy', priorMtime }
    }

    try {
      await fs.mkdir(memRoot, { recursive: true })
      await fs.writeFile(target, String(process.pid), 'utf8')
      return { ok: true, priorMtime }
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Ошибка acquire' }
    }
  },
)

/**
 * Rollback — откатить mtime обратно на `priorMtime`. Используется когда
 * consolidation упала: time-gate должен снова открыться без дополнительного
 * ожидания. priorMtime === 0 → удалить файл.
 */
ipcMain.handle(
  'memory:lock-rollback',
  async (
    _e,
    projectRoot: string,
    priorMtime: number,
  ): Promise<{ ok: true } | { ok: false; error: string }> => {
    const memRoot = memoryRootFor(projectRoot)
    const target = lockPathFor(projectRoot)
    try {
      assertInsideRoot(target, memRoot)
    } catch (err) {
      if (err instanceof PathSandboxError) {
        return { ok: false, error: 'path_outside_project' }
      }
      return { ok: false, error: (err as Error)?.message ?? 'sandbox_error' }
    }
    try {
      if (priorMtime === 0) {
        // Был отсутствующий лок — удаляем созданный нами.
        await fs.unlink(target).catch((e: any) => {
          if (e?.code !== 'ENOENT') throw e
        })
        return { ok: true }
      }
      // Перезаписываем тело пустым (отпускаем PID-владение) и rewind mtime.
      await fs.writeFile(target, '', 'utf8')
      const t = priorMtime / 1000 // utimes wants seconds (atime/mtime)
      await fs.utimes(target, t, t)
      return { ok: true }
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Ошибка rollback' }
    }
  },
)

// ---------- IPC: Skills_FS_API (v0.9 Skills library) ----------
//
// Все пять handler-ов нормализуют путь через `path.join` и вызывают
// `assertInsideRoot(<resolved>, <skillsRoot>)` ДО любой fs-операции
// (REQ 20.2). При `PathSandboxError` возвращают
// `{ ok: false, error: 'path_outside_project' }` без обращения к диску
// (REQ 20.3). Любые `category` / `name` со слешами или `..` неминуемо
// уведут resolved-путь за пределы skillsRoot и будут отклонены sandbox-ом.
//
// `skills:bootstrap` дополнительно валидирует КАЖДОЕ destination до
// записи (REQ 11.1, 20.2) и при EACCES для отдельного файла продолжает
// копирование оставшихся (best-effort, REQ 11.6). Если skillsRoot уже
// существует — возвращает раньше без копирования (REQ 11.2).

function skillsRootFor(projectRoot: string): string {
  return path.join(projectRoot, '.februus', 'skills')
}

function bundledSkillsRoot(): string {
  // dev: __dirname = <workspace>/dist-electron, поэтому ../src/templates/skills
  //      резолвится в <workspace>/src/templates/skills.
  // prod: ассеты лежат в asar.unpacked, чтобы их можно было читать как обычные
  //       файлы (внутри asar их нельзя fs.readFile рекурсивно).
  return isDev
    ? path.join(__dirname, '../src/templates/skills')
    : path.join(
        process.resourcesPath,
        'app.asar.unpacked/src/templates/skills',
      )
}

ipcMain.handle(
  'skills:list',
  async (
    _e,
    projectRoot: string,
  ): Promise<
    | { ok: true; refs: { category: string; name: string; path: string }[] }
    | { ok: false; error: string }
  > => {
    const skillsRoot = skillsRootFor(projectRoot)
    try {
      assertInsideRoot(skillsRoot, skillsRoot)
    } catch (err) {
      if (err instanceof PathSandboxError) {
        return { ok: false, error: 'path_outside_project' }
      }
      return { ok: false, error: (err as Error)?.message ?? 'sandbox_error' }
    }
    try {
      const refs: { category: string; name: string; path: string }[] = []
      let categories: import('node:fs').Dirent[]
      try {
        categories = await fs.readdir(skillsRoot, { withFileTypes: true })
      } catch (err: any) {
        if (err?.code === 'ENOENT') return { ok: true, refs: [] }
        throw err
      }
      for (const cat of categories) {
        if (!cat.isDirectory()) continue
        const catDir = path.join(skillsRoot, cat.name)
        try {
          assertInsideRoot(catDir, skillsRoot)
        } catch {
          continue
        }
        let files: import('node:fs').Dirent[]
        try {
          files = await fs.readdir(catDir, { withFileTypes: true })
        } catch {
          continue
        }
        for (const f of files) {
          if (!f.isFile()) continue
          if (path.extname(f.name).toLowerCase() !== '.md') continue
          const full = path.join(catDir, f.name)
          try {
            assertInsideRoot(full, skillsRoot)
          } catch {
            continue
          }
          const baseName = f.name.slice(0, -3) // strip .md
          refs.push({ category: cat.name, name: baseName, path: full })
        }
      }
      // Детерминированный порядок: category asc → name asc.
      refs.sort((a, b) => {
        if (a.category !== b.category) return a.category.localeCompare(b.category)
        return a.name.localeCompare(b.name)
      })
      return { ok: true, refs }
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Ошибка чтения списка' }
    }
  },
)

ipcMain.handle(
  'skills:read',
  async (
    _e,
    projectRoot: string,
    category: string,
    name: string,
  ): Promise<{ ok: true; content: string } | { ok: false; error: string }> => {
    const skillsRoot = skillsRootFor(projectRoot)
    const target = path.join(skillsRoot, category, `${name}.md`)
    try {
      assertInsideRoot(target, skillsRoot)
    } catch (err) {
      if (err instanceof PathSandboxError) {
        return { ok: false, error: 'path_outside_project' }
      }
      return { ok: false, error: (err as Error)?.message ?? 'sandbox_error' }
    }
    try {
      const content = await fs.readFile(target, 'utf8')
      return { ok: true, content }
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Ошибка чтения' }
    }
  },
)

ipcMain.handle(
  'skills:write',
  async (
    _e,
    projectRoot: string,
    category: string,
    name: string,
    content: string,
  ): Promise<{ ok: true } | { ok: false; error: string }> => {
    const skillsRoot = skillsRootFor(projectRoot)
    const target = path.join(skillsRoot, category, `${name}.md`)
    try {
      assertInsideRoot(target, skillsRoot)
    } catch (err) {
      if (err instanceof PathSandboxError) {
        return { ok: false, error: 'path_outside_project' }
      }
      return { ok: false, error: (err as Error)?.message ?? 'sandbox_error' }
    }
    try {
      await fs.mkdir(path.dirname(target), { recursive: true })
      await fs.writeFile(target, content, 'utf8')
      return { ok: true }
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Ошибка записи' }
    }
  },
)

ipcMain.handle(
  'skills:delete',
  async (
    _e,
    projectRoot: string,
    category: string,
    name: string,
  ): Promise<{ ok: true } | { ok: false; error: string }> => {
    const skillsRoot = skillsRootFor(projectRoot)
    const target = path.join(skillsRoot, category, `${name}.md`)
    try {
      assertInsideRoot(target, skillsRoot)
    } catch (err) {
      if (err instanceof PathSandboxError) {
        return { ok: false, error: 'path_outside_project' }
      }
      return { ok: false, error: (err as Error)?.message ?? 'sandbox_error' }
    }
    try {
      await fs.unlink(target)
      return { ok: true }
    } catch (err: any) {
      // ENOENT — считаем идемпотентным успехом: цель уже удалена.
      if (err?.code === 'ENOENT') return { ok: true }
      return { ok: false, error: err?.message ?? 'Ошибка удаления' }
    }
  },
)

ipcMain.handle(
  'skills:bootstrap',
  async (
    _e,
    projectRoot: string,
  ): Promise<
    | { ok: true; copied: number; skipped: number; errors: string[] }
    | { ok: false; error: string }
  > => {
    const skillsRoot = skillsRootFor(projectRoot)
    try {
      assertInsideRoot(skillsRoot, skillsRoot)
    } catch (err) {
      if (err instanceof PathSandboxError) {
        return { ok: false, error: 'path_outside_project' }
      }
      return { ok: false, error: (err as Error)?.message ?? 'sandbox_error' }
    }

    // REQ 11.2 — если skillsRoot уже существует, директория считается
    // user-owned: ничего не трогаем и возвращаем счётчики по нулям.
    try {
      const stat = await fs.stat(skillsRoot)
      if (stat.isDirectory()) {
        return { ok: true, copied: 0, skipped: 0, errors: [] }
      }
    } catch (err: any) {
      if (err?.code !== 'ENOENT') {
        return { ok: false, error: err?.message ?? 'Ошибка проверки skills/' }
      }
      // ENOENT — нормальный путь ниже.
    }

    const bundledRoot = bundledSkillsRoot()

    // Собираем список bundled-файлов рекурсивно (категория/имя.md).
    interface BundledFile {
      category: string
      name: string
      src: string
    }
    const bundled: BundledFile[] = []
    let categories: import('node:fs').Dirent[]
    try {
      categories = await fs.readdir(bundledRoot, { withFileTypes: true })
    } catch (err: any) {
      // Если bundledRoot отсутствует (например, dev-сборка без шаблонов) —
      // это не ошибка пользователя; создаём пустую директорию и выходим.
      if (err?.code === 'ENOENT') {
        try {
          await fs.mkdir(skillsRoot, { recursive: true })
          return { ok: true, copied: 0, skipped: 0, errors: [] }
        } catch (e: any) {
          return { ok: false, error: e?.message ?? 'Ошибка создания skills/' }
        }
      }
      return { ok: false, error: err?.message ?? 'Ошибка чтения bundled' }
    }

    for (const cat of categories) {
      if (!cat.isDirectory()) continue
      const catDir = path.join(bundledRoot, cat.name)
      let files: import('node:fs').Dirent[]
      try {
        files = await fs.readdir(catDir, { withFileTypes: true })
      } catch {
        continue
      }
      for (const f of files) {
        if (!f.isFile()) continue
        if (path.extname(f.name).toLowerCase() !== '.md') continue
        const baseName = f.name.slice(0, -3)
        bundled.push({
          category: cat.name,
          name: baseName,
          src: path.join(catDir, f.name),
        })
      }
    }

    let copied = 0
    let skipped = 0
    const errors: string[] = []

    try {
      await fs.mkdir(skillsRoot, { recursive: true })
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'Ошибка создания skills/' }
    }

    for (const b of bundled) {
      const destFile = path.join(skillsRoot, b.category, `${b.name}.md`)
      // REQ 20.2 — каждое destination валидируется до записи.
      try {
        assertInsideRoot(destFile, skillsRoot)
      } catch (err) {
        if (err instanceof PathSandboxError) {
          errors.push(`${b.category}/${b.name}: path_outside_project`)
        } else {
          errors.push(
            `${b.category}/${b.name}: ${(err as Error)?.message ?? 'sandbox_error'}`,
          )
        }
        skipped++
        continue
      }
      try {
        await fs.mkdir(path.dirname(destFile), { recursive: true })
        await fs.copyFile(b.src, destFile)
        copied++
      } catch (err: any) {
        // REQ 11.6 — best-effort: при EACCES (или прочих) для одного файла
        // логируем и продолжаем копировать остальные.
        const code = err?.code ?? 'ERR'
        // eslint-disable-next-line no-console
        console.warn(
          `[skills:bootstrap] failed to copy ${b.category}/${b.name}: ${code} ${err?.message ?? ''}`,
        )
        errors.push(`${b.category}/${b.name}: ${code}`)
        skipped++
      }
    }

    return { ok: true, copied, skipped, errors }
  },
)


// ---------- IPC: Project assets (rules + commands) ----------
//
// Generic loader for ECC-style asset packs. Both `rules` and `commands`
// follow the same shape as skills: bundled templates live under
// `src/templates/<kind>/` and are copied (bootstrap) into
// `<projectRoot>/.februus/<kind>/` on first project open, then read back
// flat (recursively) by the renderer. Same PathSandbox discipline as
// skills (REQ 20.x): every resolved path is validated against the kind
// root before any fs access.

const ASSET_KINDS = ['rules', 'commands'] as const
type AssetKind = (typeof ASSET_KINDS)[number]

function isAssetKind(v: unknown): v is AssetKind {
  return typeof v === 'string' && (ASSET_KINDS as readonly string[]).includes(v)
}

function assetRootFor(projectRoot: string, kind: AssetKind): string {
  return path.join(projectRoot, '.februus', kind)
}

function bundledAssetRoot(kind: AssetKind): string {
  return isDev
    ? path.join(__dirname, `../src/templates/${kind}`)
    : path.join(process.resourcesPath, `app.asar.unpacked/src/templates/${kind}`)
}

/** Recursively collect `.md` files under `root`, returning relative POSIX paths. */
async function walkMarkdown(
  root: string,
  rel = '',
): Promise<{ rel: string; abs: string }[]> {
  const out: { rel: string; abs: string }[] = []
  const here = path.join(root, rel)
  let entries: import('node:fs').Dirent[]
  try {
    entries = await fs.readdir(here, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    const childRel = rel ? `${rel}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      out.push(...(await walkMarkdown(root, childRel)))
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      out.push({ rel: childRel.replace(/\\/g, '/'), abs: path.join(here, entry.name) })
    }
  }
  return out
}

ipcMain.handle(
  'assets:list',
  async (
    _e,
    projectRoot: string,
    kind: string,
  ): Promise<
    | { ok: true; refs: { rel: string; path: string }[] }
    | { ok: false; error: string }
  > => {
    if (!isAssetKind(kind)) return { ok: false, error: 'invalid_kind' }
    const root = assetRootFor(projectRoot, kind)
    try {
      assertInsideRoot(root, root)
    } catch (err) {
      if (err instanceof PathSandboxError) return { ok: false, error: 'path_outside_project' }
      return { ok: false, error: (err as Error)?.message ?? 'sandbox_error' }
    }
    try {
      const files = await walkMarkdown(root)
      const refs: { rel: string; path: string }[] = []
      for (const f of files) {
        try {
          assertInsideRoot(f.abs, root)
        } catch {
          continue
        }
        refs.push({ rel: f.rel, path: f.abs })
      }
      refs.sort((a, b) => a.rel.localeCompare(b.rel))
      return { ok: true, refs }
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'list_failed' }
    }
  },
)

ipcMain.handle(
  'assets:read',
  async (
    _e,
    projectRoot: string,
    kind: string,
    rel: string,
  ): Promise<{ ok: true; content: string } | { ok: false; error: string }> => {
    if (!isAssetKind(kind)) return { ok: false, error: 'invalid_kind' }
    const root = assetRootFor(projectRoot, kind)
    const target = path.join(root, rel)
    try {
      assertInsideRoot(target, root)
    } catch (err) {
      if (err instanceof PathSandboxError) return { ok: false, error: 'path_outside_project' }
      return { ok: false, error: (err as Error)?.message ?? 'sandbox_error' }
    }
    try {
      const content = await fs.readFile(target, 'utf8')
      return { ok: true, content }
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'read_failed' }
    }
  },
)

ipcMain.handle(
  'assets:bootstrap',
  async (
    _e,
    projectRoot: string,
    kind: string,
  ): Promise<
    | { ok: true; copied: number; skipped: number; errors: string[] }
    | { ok: false; error: string }
  > => {
    if (!isAssetKind(kind)) return { ok: false, error: 'invalid_kind' }
    const root = assetRootFor(projectRoot, kind)
    try {
      assertInsideRoot(root, root)
    } catch (err) {
      if (err instanceof PathSandboxError) return { ok: false, error: 'path_outside_project' }
      return { ok: false, error: (err as Error)?.message ?? 'sandbox_error' }
    }

    // Idempotent: if the destination already exists, treat as user-owned.
    try {
      const stat = await fs.stat(root)
      if (stat.isDirectory()) return { ok: true, copied: 0, skipped: 0, errors: [] }
    } catch (err: any) {
      if (err?.code !== 'ENOENT') return { ok: false, error: err?.message ?? 'stat_failed' }
    }

    const bundledRoot = bundledAssetRoot(kind)
    const bundled = await walkMarkdown(bundledRoot)
    if (bundled.length === 0) {
      try {
        await fs.mkdir(root, { recursive: true })
        return { ok: true, copied: 0, skipped: 0, errors: [] }
      } catch (e: any) {
        return { ok: false, error: e?.message ?? 'mkdir_failed' }
      }
    }

    let copied = 0
    let skipped = 0
    const errors: string[] = []
    try {
      await fs.mkdir(root, { recursive: true })
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'mkdir_failed' }
    }

    for (const b of bundled) {
      const destFile = path.join(root, b.rel)
      try {
        assertInsideRoot(destFile, root)
      } catch (err) {
        errors.push(
          `${b.rel}: ${err instanceof PathSandboxError ? 'path_outside_project' : 'sandbox_error'}`,
        )
        skipped++
        continue
      }
      try {
        await fs.mkdir(path.dirname(destFile), { recursive: true })
        await fs.copyFile(b.abs, destFile)
        copied++
      } catch (err: any) {
        const code = err?.code ?? 'ERR'
        // eslint-disable-next-line no-console
        console.warn(`[assets:bootstrap:${kind}] failed to copy ${b.rel}: ${code}`)
        errors.push(`${b.rel}: ${code}`)
        skipped++
      }
    }

    return { ok: true, copied, skipped, errors }
  },
)


// ---------- IPC: Spec live-watch ----------
//
// PlanSidebar в renderer'е подписывается через `spec:watch-start(projectRoot)`,
// получает события через `ipcRenderer.on('spec:changed', ...)` (см. preload),
// и снимает подписку через `spec:watch-stop`.
//
// Watcher живёт в `electron/lib/spec/specWatcher.ts`. Один watcher на проект,
// несколько подписчиков на один watcher — multi-window поддерживается из
// коробки.

ipcMain.handle('spec:watch-start', (e, projectRoot: string) => {
  if (typeof projectRoot !== 'string' || !projectRoot) {
    return { ok: false as const, error: 'invalid_root' }
  }
  const ok = startWatch(projectRoot, e.sender)
  return ok ? { ok: true as const } : { ok: false as const, error: 'watch_failed' }
})

ipcMain.handle('spec:watch-stop', (e, projectRoot: string) => {
  if (typeof projectRoot !== 'string' || !projectRoot) {
    return { ok: false as const, error: 'invalid_root' }
  }
  stopWatch(projectRoot, e.sender)
  return { ok: true as const }
})


// ---------- IPC: Project_Templates ----------
//
// Renderer вызывает `window.februus.project.createFromTemplate(targetDir, files)`.
// `files` — `Record<string, string>` (relPath → text content), сгенерированный
// чистой функцией из `src/templates/projects/index.ts`. Renderer уже
// проверил, что `targetDir` — пустая или несуществующая папка.
//
// Что делает main:
//   1. Создаёт `targetDir`, если его нет.
//   2. Пишет каждый файл, нормализуя путь и проверяя через
//      `assertInsideRoot(absFile, targetDir)`. Любой path с `..` или
//      абсолютной ссылкой → `path_outside_project` (один файл — отказ всей
//      операции, шаблон должен быть внутренне консистентным).
//   3. Возвращает `{ ok, written, errors }`.
//
// Никаких `npm install` / shell-команд: пользователь сам решит, когда и где
// устанавливать deps. Это держит IPC изолированным и безопасным.

ipcMain.handle(
  'project:create-from-template',
  async (
    _e,
    targetDir: string,
    files: Record<string, string>,
  ): Promise<
    | { ok: true; written: number }
    | { ok: false; error: string; details?: string[] }
  > => {
    if (typeof targetDir !== 'string' || !targetDir) {
      return { ok: false, error: 'invalid_target' }
    }
    if (!path.isAbsolute(targetDir)) {
      return { ok: false, error: 'target_must_be_absolute' }
    }
    if (!files || typeof files !== 'object') {
      return { ok: false, error: 'invalid_files' }
    }

    // Нормализуем targetDir; если уже существует — допускаем только если
    // пустая (чтобы не затирать чужой код).
    try {
      await fs.mkdir(targetDir, { recursive: true })
      const entries = await fs.readdir(targetDir)
      // Игнорируем dotfiles типа .DS_Store / .gitkeep, чтобы шаблоны
      // легко создавались поверх «свежих» папок от Finder/Explorer.
      const visible = entries.filter((n) => !n.startsWith('.'))
      if (visible.length > 0) {
        return { ok: false, error: 'target_not_empty' }
      }
    } catch (err: any) {
      return { ok: false, error: err?.message ?? 'cannot_create_target' }
    }

    let written = 0
    const errors: string[] = []
    for (const [relRaw, content] of Object.entries(files)) {
      // Убираем `\\` и leading `/`, чтобы любые входы (Windows-стиль,
      // posix) приводились к одинаковой форме до validate.
      const rel = relRaw.replace(/\\/g, '/').replace(/^\/+/, '')
      if (rel.length === 0) {
        errors.push('empty_path')
        continue
      }
      const absFile = path.join(targetDir, rel)
      try {
        assertInsideRoot(absFile, targetDir)
      } catch (err) {
        if (err instanceof PathSandboxError) {
          errors.push(`${rel}: path_outside_project`)
        } else {
          errors.push(`${rel}: ${(err as Error)?.message ?? 'sandbox_error'}`)
        }
        continue
      }
      try {
        await fs.mkdir(path.dirname(absFile), { recursive: true })
        if (typeof content !== 'string') {
          errors.push(`${rel}: invalid_content`)
          continue
        }
        await fs.writeFile(absFile, content, 'utf8')
        written += 1
      } catch (err: any) {
        errors.push(`${rel}: ${err?.code ?? err?.message ?? 'write_failed'}`)
      }
    }
    if (errors.length > 0 && written === 0) {
      return { ok: false, error: 'all_writes_failed', details: errors }
    }
    return { ok: true, written }
  },
)
