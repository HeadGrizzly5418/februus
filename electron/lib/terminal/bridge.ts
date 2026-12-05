/**
 * Terminal_Bridge — IPC-сервис для безопасного выполнения команд.
 *
 * Requirements 2.5, 2.6, 2.7, 2.8, 2.12, 9.4
 *
 * Контракт:
 *  - `request(cmd, opts)` → `{ id }` — регистрирует команду, возвращает ID.
 *    Команда НЕ запускается до явного `confirm(id, 'run')`.
 *  - `confirm(id, 'run')` — запускает команду. Текст берётся из сохранённой
 *    записи (не из аргументов confirm) — защита от подмены.
 *  - `confirm(id, 'cancel')` — отменяет без запуска.
 *  - Timeout 120 сек: SIGTERM → SIGKILL через 2 сек, статус `timeout`.
 *  - IPC: `term:request`, `term:confirm`, `term:status` (push).
 *
 * ## Защитные слои (порядок применения)
 *
 *  1. **Pre-registration classifier** (`request`): любая команда, которую
 *     `classifyTerminalCommand` помечает `risk === 'blocked'`, отвергается
 *     ДО создания entry. UI получает структурированный отказ; entry в Map
 *     не создаётся (безопасный паттерн — невозможно подтвердить что-либо
 *     заблокированное через подмену id).
 *  2. **Confirmation flow** (`confirm`): для всех неблокированных команд
 *     требуется явное `decision: 'run'`. Авто-разрешение по `risk='read_only'`
 *     делается на уровне Renderer'а (UI решает не показывать модалку),
 *     bridge сам по себе НЕ авто-выполняет — это сохраняет аудитный след.
 *  3. **Audit log** (`appendAuditEvent`): все запуски и их исходы логируются
 *     даже если confirmation был дан автоматически.
 *
 * Защита **провайдер-агностична**: ни bridge, ни classifier не знают,
 * какой LLM прислал команду. Все источники (Ollama/OpenAI/Anthropic/
 * OpenRouter/Capy) проходят одну и ту же воронку.
 */

import { ipcMain, BrowserWindow } from 'electron'
import { appendAuditEvent } from '../audit/log'
import { classifyTerminalCommand,
  type TerminalDecision,
} from '../../../src/lib/terminal/classifier'
import { interpretCommandResult } from '../../../src/lib/terminal/commandSemantics'
import { runShellCommand } from './shellRunner'
import {
  ensureElevatedWorker,
  isElevatedWorkerRunning,
  stopElevatedWorker,
} from './elevatedWorker'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type TerminalStatus =
  | 'awaiting_confirmation'
  | 'running'
  | 'done'
  | 'user_cancelled'
  | 'timeout'
  | 'error'

export interface PendingEntry {
  id: string
  cmd: string
  cwd: string
  timeout: number
  status: TerminalStatus
  exitCode?: number
  output: string
  createdAt: number
  shell: 'cmd' | 'powershell' | 'pwsh'
  elevated: boolean
  /**
   * Снимок решения {@link classifyTerminalCommand} в момент регистрации.
   * Сохраняется для аудита и для UI: модалка может показать `warnings`
   * и `label` без повторного парсинга.
   */
  decision: TerminalDecision
  /**
   * Человекочитаемое сообщение о результате — заполняется на стадии
   * `done`/`error` через {@link interpretCommandResult}. UI показывает
   * это поле как «комментарий» к exit-коду (например, для `grep` —
   * "Совпадений не найдено" вместо красного "exit 1").
   */
  resultMessage?: string
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const pending = new Map<string, PendingEntry>()

const DEFAULT_TIMEOUT_MS = 120_000

// ---------------------------------------------------------------------------
// Core API
// ---------------------------------------------------------------------------

/** Результат `request()`. На blocked — `{ blocked: true, decision }`. */
export type RequestResult =
  | { id: string; blocked?: false; decision: TerminalDecision }
  | { id?: undefined; blocked: true; decision: TerminalDecision }

/**
 * Зарегистрировать новую команду на выполнение. Принимает решение
 * классификатора СРАЗУ:
 *
 *  - `risk === 'blocked'` → entry НЕ создаётся, возвращаем
 *    `{ blocked: true, decision }`. Записываем audit-событие чтобы
 *    зафиксировать попытку.
 *  - все остальные → создаём entry в `awaiting_confirmation`, прикрепляем
 *    decision к нему. Renderer на стороне UI смотрит на decision.risk и
 *    решает, открывать модалку или (при включённом auto-флаге для
 *    read-only) сразу слать `confirm(id, 'run')`.
 *
 * Note: даже для read-only команд entry создаётся в
 * `awaiting_confirmation`. Auto-bypass работает на уровне Renderer'а:
 * UI смотрит на `decision.autoApprovable` и сам шлёт `confirm`. Это
 * сохраняет полный аудитный след (entry → run → done) одинаково для
 * confirmed и auto-confirmed команд.
 */
export function request(
  cmd: string,
  opts: {
    cwd?: string
    timeout?: number
    shell?: 'cmd' | 'powershell' | 'pwsh'
    elevated?: boolean
  } = {},
): RequestResult {
  const decision = classifyTerminalCommand(cmd)

  if (decision.risk === 'blocked') {
    void appendAuditEvent({
      ts: Date.now(),
      kind: 'tool',
      tool: 'run_command',
      argsSummary: cmd.slice(0, 120),
      outcome: 'blocked_by_classifier',
      durationMs: 0,
    }).catch(() => {})
    return { blocked: true, decision }
  }

  const shell =
    opts.shell ?? (process.platform === 'win32' ? 'powershell' : 'cmd')
  const elevated = process.platform === 'win32' && !!opts.elevated

  const id = crypto.randomUUID()
  const entry: PendingEntry = {
    id,
    cmd,
    cwd: opts.cwd ?? process.cwd(),
    timeout: opts.timeout ?? DEFAULT_TIMEOUT_MS,
    status: 'awaiting_confirmation',
    output: '',
    createdAt: Date.now(),
    decision,
    shell,
    elevated,
  }
  pending.set(id, entry)
  return { id, decision }
}

export async function confirm(
  id: string,
  decision: 'run' | 'cancel',
): Promise<{ ok: boolean; error?: string }> {
  const entry = pending.get(id)
  if (!entry) return { ok: false, error: `Unknown terminal request id: ${id}` }
  if (entry.status !== 'awaiting_confirmation') {
    return { ok: false, error: `Request ${id} is already in state: ${entry.status}` }
  }

  if (decision === 'cancel') {
    entry.status = 'user_cancelled'
    pushStatus(id)
    return { ok: true }
  }

  // Run — use the stored cmd, NOT any argument from confirm (security invariant).
  entry.status = 'running'
  pushStatus(id)

  await appendAuditEvent({
    ts: Date.now(),
    kind: 'tool',
    tool: 'run_command',
    argsSummary: entry.cmd.slice(0, 120),
    outcome: 'started',
    durationMs: 0,
  }).catch(() => {})

  const startMs = Date.now()

  return new Promise((resolve) => {
    void (async () => {
      const result = await runShellCommand({
        cmd: entry.cmd,
        cwd: entry.cwd,
        timeoutMs: entry.timeout,
        shell: entry.shell,
        elevated: entry.elevated,
        onOutput: (chunk) => {
          entry.output += chunk
          pushStatus(id)
        },
      })

      if (result.spawnError) {
        entry.status = 'error'
        entry.output += `\nSpawn error: ${result.spawnError}`
        pushStatus(id)
        resolve({ ok: false, error: result.spawnError })
        return
      }

      entry.exitCode = result.exitCode
      entry.status = result.timedOut ? 'timeout' : result.exitCode === 0 ? 'done' : 'error'

      if (entry.exitCode !== undefined && !result.timedOut) {
        const semantic = interpretCommandResult(entry.cmd, entry.exitCode)
        entry.resultMessage = semantic.message
        if (!semantic.isError) {
          entry.status = 'done'
        }
      }

      pushStatus(id)

      const durationMs = Date.now() - startMs
      appendAuditEvent({
        ts: Date.now(),
        kind: 'tool',
        tool: 'run_command',
        argsSummary: entry.cmd.slice(0, 120),
        outcome: entry.status,
        durationMs,
      }).catch(() => {})

      resolve({ ok: true })
    })()
  })
}

export function getStatus(id: string): PendingEntry | null {
  return pending.get(id) ?? null
}

// ---------------------------------------------------------------------------
// IPC registration
// ---------------------------------------------------------------------------

export function registerTerminalIPC(): void {
  ipcMain.handle('term:request', async (_e, cmd: string, opts?: {
    cwd?: string
    timeout?: number
    shell?: 'cmd' | 'powershell' | 'pwsh'
    elevated?: boolean
  }) => {
    if (typeof cmd !== 'string' || cmd.trim().length === 0) {
      return { ok: false, error: 'cmd must be a non-empty string' }
    }
    const result = request(cmd, opts ?? {})
    if (result.blocked) {
      return {
        ok: false,
        blocked: true,
        decision: result.decision,
        error: result.decision.blockedReason ?? 'Command blocked by classifier',
      }
    }
    return {
      ok: true,
      id: result.id,
      decision: result.decision,
    }
  })

  ipcMain.handle('term:confirm', async (_e, id: string, decision: 'run' | 'cancel') => {
    if (typeof id !== 'string') return { ok: false, error: 'id must be string' }
    if (decision !== 'run' && decision !== 'cancel') {
      return { ok: false, error: 'decision must be "run" or "cancel"' }
    }
    return await confirm(id, decision)
  })

  ipcMain.handle('term:status', (_e, id: string) => {
    const entry = getStatus(id)
    if (!entry) return { ok: false, error: `Unknown id: ${id}` }
    return { ok: true, entry }
  })

  ipcMain.handle('term:elevated-init', async () => ensureElevatedWorker())

  ipcMain.handle('term:elevated-status', () => ({
    ok: true as const,
    running: isElevatedWorkerRunning(),
    supported: process.platform === 'win32',
  }))

  ipcMain.handle('term:elevated-stop', () => {
    stopElevatedWorker()
    return { ok: true as const }
  })
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function pushStatus(id: string): void {
  const entry = pending.get(id)
  if (!entry) return
  // Push to all renderer windows.
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send('term:status:push', { id, entry })
    }
  }
}

