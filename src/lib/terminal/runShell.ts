/** Shared helpers for agent shell confirmation + polling. */

import type { TerminalDecision } from './classifier'
import { useStore } from '../../store'
import { extractDevServerUrls, formatPreviewHint } from '../openUrl'

/** Автозапуск shell без UI-подтверждения. */
export function shouldAutoRunShell(decision: TerminalDecision): boolean {
  if (decision.risk === 'blocked') return false
  if (decision.autoApprovable) return true

  const { autoConfirm, agentMode, shellAutoApproved } = useStore.getState()
  if (shellAutoApproved) return true

  const autopilot = autoConfirm.run || autoConfirm.write
  if (autopilot) return decision.risk !== 'destructive'

  return (
    (agentMode === 'build' || agentMode === 'pentest') &&
    decision.risk !== 'destructive'
  )
}

export async function pollTerminalEntry(
  id: string,
  timeoutMs: number,
  abortSignal?: AbortSignal,
): Promise<{
  status: string
  output: string
  exitCode?: number
  resultMessage?: string
}> {
  if (!window.februus.term) {
    return { status: 'error', output: 'Терминал недоступен.' }
  }
  if (abortSignal?.aborted) {
    return { status: 'user_cancelled', output: 'Остановлено пользователем.' }
  }
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (abortSignal?.aborted) {
      return { status: 'user_cancelled', output: 'Остановлено пользователем.' }
    }
    try {
      const res = await window.februus.term.status(id)
      if (res.ok) {
        const st = res.entry.status
        if (st === 'done' || st === 'error' || st === 'timeout' || st === 'user_cancelled') {
          return res.entry
        }
      }
    } catch {
      /* transient */
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  try {
    const last = await window.februus.term.status(id)
    if (last.ok) return last.entry
  } catch {
    /* ignore */
  }
  return { status: 'timeout', output: '' }
}

export function formatShellObservation(
  cmd: string,
  entry: { status: string; output: string; exitCode?: number; resultMessage?: string },
): string {
  const status = entry.status
  const exit = entry.exitCode
  const msg = entry.resultMessage ? ` (${entry.resultMessage})` : ''
  let base: string
  if (status === 'done') base = `[shell] ✓ ${cmd} → exit 0${msg}\n${entry.output}`.trim()
  else if (status === 'error') base = `[shell] ✗ ${cmd} → exit ${exit}${msg}\n${entry.output}`.trim()
  else if (status === 'timeout') base = `[shell] ⏱ ${cmd} → TIMEOUT\n${entry.output}`.trim()
  else if (status === 'user_cancelled') base = `[shell] отменено: ${cmd}`.trim()
  else base = `[shell] ${cmd} → ${status}\n${entry.output}`.trim()

  if (status === 'done') {
    const hint = formatPreviewHint(extractDevServerUrls(entry.output))
    if (hint) base = `${base}\n${hint}`
  }
  return base
}

export async function confirmAndRunShell(
  id: string,
  cmd: string,
  timeoutMs = 120_000,
  abortSignal?: AbortSignal,
): Promise<{ ok: true; entry: Awaited<ReturnType<typeof pollTerminalEntry>> } | { ok: false; error: string }> {
  if (!window.februus.term) return { ok: false, error: 'Терминал недоступен.' }
  if (abortSignal?.aborted) return { ok: false, error: 'Остановлено пользователем.' }
  const confirmResult = await window.februus.term.confirm(id, 'run')
  if (!confirmResult.ok) return { ok: false, error: confirmResult.error ?? 'Не удалось запустить команду.' }
  const entry = await pollTerminalEntry(id, timeoutMs, abortSignal)
  return { ok: true, entry }
}
