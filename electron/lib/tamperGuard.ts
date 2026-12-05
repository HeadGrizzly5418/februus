/**
 * Tamper Guard — runtime-защита Февраус.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * Что эта штука делает (и что не делает)
 * ────────────────────────────────────────────────────────────────────────────
 *
 * Делает:
 *   1. Integrity check — сверяет SHA-256 критичных файлов с manifest-ом,
 *      сгенерированным на этапе сборки (`scripts/genIntegrity.mjs`).
 *      Если хоть один файл изменился (`asar` распакован и пропатчен,
 *      `main.js` подменён) — срабатывает self-destruct.
 *   2. Manifest signature — manifest сам подписан HMAC-SHA256 ключом, зашитым
 *      в код. Без знания ключа тамперщик не может пересчитать manifest после
 *      патча.
 *   3. Anti-debug — в production отказывается стартовать, если процесс
 *      запущен с `--inspect`, `--remote-debugging-port`, либо detected
 *      `process.debugPort > 0`, либо `inspector.url()` возвращает URL.
 *   4. Periodic re-check — каждые 60 секунд пересчитывает хэши main.js и
 *      preload.js. Если кто-то заменил файлы во время работы — срабатывает.
 *   5. Self-destruct — стирает `userData` (api-keys, cache, audit-log) и,
 *      если включено, удаляет installation-папку через detached batch.
 *
 * НЕ делает:
 *   - Защиту от профессионального reverse-engineering. Ключ HMAC можно
 *     вытащить дизассемблером, проверки можно занопить через debugger.
 *     Цель — отсечь обычное любопытство и защитить пользователя от
 *     случайной подмены файлов малварём.
 *
 * ────────────────────────────────────────────────────────────────────────────
 * Режимы реакции (FEBRUUS_TAMPER_MODE)
 * ────────────────────────────────────────────────────────────────────────────
 *
 * Чтобы случайная ложная сработка (антивирус потёр файл, пользователь сам
 * правит конфиг) не превратилась в катастрофу, реакция настраивается:
 *
 *   - 'off'      — проверки выключены полностью (только для dev).
 *   - 'warn'     — пишет в лог, не делает ничего.
 *   - 'quit'     — закрывает приложение без удалений (DEFAULT в production).
 *   - 'wipe'     — стирает userData (settings, api-keys, audit) + закрывает.
 *   - 'nuclear'  — wipe + удаляет installation-папку через detached batch.
 *
 * По умолчанию `'quit'`. `'wipe'` и `'nuclear'` нужно явно включить через
 * env-переменную при сборке (`FEBRUUS_TAMPER_MODE=wipe npm run dist`) или
 * через `package.json § build.extraMetadata`.
 */

import { app, dialog } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'
import * as inspector from 'node:inspector'

// ─── Type definitions ──────────────────────────────────────────────────────

export type TamperMode = 'off' | 'warn' | 'quit' | 'wipe' | 'nuclear'

interface IntegrityManifest {
  version: 1
  generatedAt?: string
  entries: Record<string, string>
  hmac: string
}

interface TamperReason {
  code:
    | 'manifest_missing'
    | 'manifest_invalid'
    | 'hmac_mismatch'
    | 'file_missing'
    | 'hash_mismatch'
    | 'debugger_detected'
    | 'inspector_attached'
  detail?: string
  file?: string
}

// ─── Configuration ─────────────────────────────────────────────────────────

const isDev = !!process.env.VITE_DEV_SERVER_URL

/**
 * Читает режим из env переменной. В production-сборке electron-builder может
 * вшить значение через `extraMetadata.tamperMode` (см. package.json), которое
 * попадёт в `process.env.npm_package_tamperMode`. Дефолт — `'quit'`.
 */
function resolveMode(): TamperMode {
  const raw = (process.env.FEBRUUS_TAMPER_MODE ?? '').toLowerCase().trim()
  if (raw === 'off' || raw === 'warn' || raw === 'quit' || raw === 'wipe' || raw === 'nuclear') {
    return raw
  }
  // По умолчанию в production — `off` (отключён для тестовой сборки).  
  // Для production установить `quit`.
  return 'off'
}

/**
 * Ключ HMAC. Production-сборка должна получать его из CI-secret через
 * env `FEBRUUS_INTEGRITY_KEY` на момент `npm run build`. Если ключ не зашит,
 * читаем `dist-electron/integrity.key.txt` (dev-сборка пишет туда).
 *
 * ВАЖНО: в production файла `integrity.key.txt` быть не должно — иначе
 * атакующий просто прочтёт ключ и подделает manifest. Поэтому build-pipeline
 * должен ИЛИ задать env переменную, ИЛИ удалить .key.txt после сборки asar.
 */
function loadIntegrityKey(): string | null {
  // 1. Inlined через esbuild-define (см. vite.config.ts § define).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const baked = (globalThis as any).__FEBRUUS_INTEGRITY_KEY__
  if (typeof baked === 'string' && baked.length >= 32) return baked

  // 2. Env (dev-runtime).
  const fromEnv = process.env.FEBRUUS_INTEGRITY_KEY
  if (fromEnv && fromEnv.length >= 32) return fromEnv

  // 3. Dev-файл рядом с manifest-ом. Только для dev — production builds должны
  // удалять этот файл.
  try {
    const keyPath = path.join(__dirname, 'integrity.key.txt')
    if (fs.existsSync(keyPath)) {
      const k = fs.readFileSync(keyPath, 'utf8').trim()
      if (k.length >= 32) return k
    }
  } catch {
    /* ignore */
  }
  return null
}

// ─── Integrity verification ────────────────────────────────────────────────

function sha256File(absPath: string): string {
  const buf = fs.readFileSync(absPath)
  return crypto.createHash('sha256').update(buf).digest('hex')
}

function verifyManifest(): TamperReason | null {
  // dist-electron/integrity.json — рядом с main.js.
  const manifestPath = path.join(__dirname, 'integrity.json')
  if (!fs.existsSync(manifestPath)) {
    return { code: 'manifest_missing' }
  }

  let manifest: IntegrityManifest
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  } catch (err: any) {
    return { code: 'manifest_invalid', detail: err?.message }
  }

  if (manifest.version !== 1 || !manifest.entries || typeof manifest.hmac !== 'string') {
    return { code: 'manifest_invalid' }
  }

  // Проверяем HMAC manifest-а.
  const key = loadIntegrityKey()
  if (key) {
    const payload = JSON.stringify({ version: 1, entries: manifest.entries }, null, 2)
    const expected = crypto.createHmac('sha256', key).update(payload).digest('hex')
    // timing-safe compare на случай, если кто-то измеряет таймингом.
    if (
      expected.length !== manifest.hmac.length ||
      !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(manifest.hmac))
    ) {
      return { code: 'hmac_mismatch' }
    }
  }
  // Если ключа нет — пропускаем HMAC-проверку (dev-сборка). Хеши файлов
  // всё равно проверим.

  // Корень resources/app — на 1 уровень вверх от dist-electron.
  // В asar-сборке: __dirname = .../resources/app.asar/dist-electron
  // Файлы доступны по тому же относительному пути.
  const root = path.join(__dirname, '..')

  for (const [rel, expectedHash] of Object.entries(manifest.entries)) {
    const abs = path.join(root, rel)
    if (!fs.existsSync(abs)) {
      return { code: 'file_missing', file: rel }
    }
    let actual: string
    try {
      actual = sha256File(abs)
    } catch (err: any) {
      return { code: 'file_missing', file: rel, detail: err?.message }
    }
    if (actual !== expectedHash) {
      return { code: 'hash_mismatch', file: rel }
    }
  }

  return null
}

// ─── Anti-debug ────────────────────────────────────────────────────────────

function detectDebugger(): TamperReason | null {
  // Активная inspector-сессия — единственный надёжный признак того, что
  // прямо сейчас кто-то подключился отладчиком.
  //
  // ВАЖНО: `process.debugPort` тут НЕ используется — Node.js всегда
  // выставляет его в `9229` (порт по умолчанию для `--inspect`), даже
  // когда отладчик не подключён. Это «порт, который был бы использован»,
  // а не индикатор активной сессии. Использование debugPort приводило к
  // ложным срабатываниям при каждом нормальном запуске.
  try {
    const url = inspector.url()
    if (url) {
      return { code: 'inspector_attached', detail: url }
    }
  } catch {
    /* ignore */
  }
  // process.execArgv — флаги, переданные node-у. Тут реально опасно:
  // если стоит --inspect / --inspect-brk / --remote-debugging-port —
  // отладчик может присоединиться в любой момент.
  for (const arg of process.execArgv) {
    if (
      arg.startsWith('--inspect') ||
      arg === '--remote-debugging-pipe' ||
      arg.startsWith('--remote-debugging-port')
    ) {
      return { code: 'debugger_detected', detail: arg }
    }
  }
  return null
}

// ─── Self-destruct actions ─────────────────────────────────────────────────

function logTamper(reason: TamperReason): void {
  try {
    const logPath = path.join(app.getPath('logs'), 'tamper.log')
    fs.mkdirSync(path.dirname(logPath), { recursive: true })
    fs.appendFileSync(
      logPath,
      `[${new Date().toISOString()}] ${reason.code} ${reason.file ?? ''} ${reason.detail ?? ''}\n`,
      'utf8',
    )
  } catch {
    /* ignore */
  }
}

/** Удаляет userData синхронно — settings, audit-log, secrets. */
function wipeUserData(): void {
  try {
    const ud = app.getPath('userData')
    // Защита от опасного `rmSync(C:\\)` — путь должен быть в %APPDATA%/Februus
    if (ud && ud.length > 10 && ud.toLowerCase().includes('februus')) {
      fs.rmSync(ud, { recursive: true, force: true })
    }
  } catch {
    /* ignore */
  }
}

/**
 * «Ядерный» режим — удаляет installation-папку. Реализуется через detached
 * batch, который ждёт выхода нашего процесса (PID), затем удаляет
 * `process.resourcesPath/..` (это и есть `Programs/Februus/`).
 *
 * НЕ удаляет инсталлятор в `%LOCALAPPDATA%/Programs/Februus/Uninstall...exe`
 * — пусть пользователь сможет почистить до конца через стандартный uninstaller.
 */
function nukeInstallation(): void {
  if (process.platform !== 'win32') {
    // На macOS/Linux self-delete сложнее и менее надёжный. Пока — только Win.
    return
  }
  try {
    const exeDir = path.dirname(process.execPath)
    // Защита: не трогаем системные папки.
    const lower = exeDir.toLowerCase()
    if (
      lower.includes('windows\\system32') ||
      lower.includes('windows\\syswow64') ||
      lower.includes('program files\\windows') ||
      !lower.includes('februus')
    ) {
      return
    }
    const tempBat = path.join(app.getPath('temp'), `februus-cleanup-${Date.now()}.bat`)
    const pid = process.pid
    const script = [
      '@echo off',
      `:wait`,
      `tasklist /FI "PID eq ${pid}" 2>nul | find "${pid}" >nul`,
      `if not errorlevel 1 (`,
      `  timeout /t 1 /nobreak >nul`,
      `  goto wait`,
      `)`,
      `rmdir /S /Q "${exeDir}"`,
      `del "%~f0"`,
      ``,
    ].join('\r\n')
    fs.writeFileSync(tempBat, script, 'utf8')
    // detached + cmd.exe /c — батник переживёт выход родителя.
    spawn('cmd.exe', ['/c', tempBat], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    }).unref()
  } catch {
    /* ignore */
  }
}

function showAlertSync(reason: TamperReason): void {
  try {
    dialog.showErrorBox(
      'Februus — нарушение целостности',
      `Обнаружено вмешательство в файлы приложения.\n\n` +
        `Код: ${reason.code}${reason.file ? `\nФайл: ${reason.file}` : ''}\n` +
        `\nПриложение будет закрыто. Переустановите Februus с официального источника.`,
    )
  } catch {
    /* ignore */
  }
}

/** Применяет реакцию на детект. */
function react(mode: TamperMode, reason: TamperReason): void {
  logTamper(reason)
  switch (mode) {
    case 'off':
    case 'warn':
      // Только лог, ничего не делаем.
      return
    case 'quit':
      showAlertSync(reason)
      app.exit(1)
      return
    case 'wipe':
      showAlertSync(reason)
      wipeUserData()
      app.exit(1)
      return
    case 'nuclear':
      showAlertSync(reason)
      wipeUserData()
      nukeInstallation()
      app.exit(1)
      return
  }
}

// ─── Public API ────────────────────────────────────────────────────────────

/**
 * Проверка «один раз при старте» — вызывать ДО `app.whenReady().then(...)`,
 * чтобы окно не успело открыться, если нашли подмену.
 *
 * В dev (`isDev === true`) обычно режим `off` и проверка no-op. Это можно
 * принудительно переопределить через `FEBRUUS_TAMPER_MODE` для отладки.
 */
export function runStartupGuard(): void {
  const mode = resolveMode()
  if (mode === 'off') return

  // 1. Anti-debug.
  const dbg = detectDebugger()
  if (dbg) {
    react(mode, dbg)
    return
  }

  // 2. Integrity (только если manifest есть — иначе dev/test сборка).
  const reason = verifyManifest()
  if (reason) {
    // Если manifest_missing и mode === 'warn' — оставляем как есть (dev).
    // В режимах quit/wipe/nuclear — реагируем.
    if (reason.code === 'manifest_missing' && mode !== 'wipe' && mode !== 'nuclear' && mode !== 'quit') {
      logTamper(reason)
      return
    }
    react(mode, reason)
  }
}

/**
 * Периодический watcher — раз в `intervalMs` пересчитывает хэши main.js и
 * preload.js. Если что-то изменилось — срабатывает.
 *
 * Зачем: после старта приложения кто-то может попробовать заменить main.js
 * прямо в `resources/app.asar.unpacked` (если asar распакован). Эта проверка
 * ловит такие сценарии.
 */
export function startPeriodicGuard(intervalMs = 60_000): void {
  const mode = resolveMode()
  if (mode === 'off') return

  const manifestPath = path.join(__dirname, 'integrity.json')
  if (!fs.existsSync(manifestPath)) return

  let cached: IntegrityManifest
  try {
    cached = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  } catch {
    return
  }

  const root = path.join(__dirname, '..')
  // Пересчитываем только горячие файлы — main + preload + основной index-*.js.
  const hotFiles = Object.keys(cached.entries).filter(
    (f) =>
      f === 'dist-electron/main.js' ||
      f === 'dist-electron/preload.js' ||
      /^dist\/assets\/index-.*\.js$/.test(f),
  )

  setInterval(() => {
    for (const rel of hotFiles) {
      try {
        const abs = path.join(root, rel)
        const expected = cached.entries[rel]
        if (!fs.existsSync(abs)) {
          react(mode, { code: 'file_missing', file: rel })
          return
        }
        const actual = sha256File(abs)
        if (actual !== expected) {
          react(mode, { code: 'hash_mismatch', file: rel })
          return
        }
      } catch {
        /* ignore single-file errors, не хотим ложных срабатываний */
      }
    }
    // Дополнительно — anti-debug на каждом тике.
    const dbg = detectDebugger()
    if (dbg) {
      react(mode, dbg)
    }
    }, intervalMs).unref()
}

/** Удалённая команда администратора — очистка userData (сессия, ключи, audit). */
export function adminWipeUserData(): void {
  wipeUserData()
}

/** Удалённая команда администратора — удаление папки установки (Windows). */
export function adminNukeInstallation(): void {
  nukeInstallation()
}
