/**
 * TerminalConfirm — UI для подтверждения выполнения команды.
 *
 * Requirements 2.5, 9.4
 *
 * Read-only блок с текстом команды + кнопки «Запустить» / «Отменить».
 * Используется в AgentStepCard для шагов типа `run_command`.
 */

import { useState } from 'react'
import {
  Terminal,
  Play,
  X,
  Loader2,
  CheckCircle,
  XCircle,
  Clock,
  AlertTriangle,
  ShieldAlert,
} from 'lucide-react'
import { cn } from '../utils'
import type { TerminalDecision } from '../lib/terminal/classifier'

export interface TerminalConfirmProps {
  /** Full command string (read-only display). */
  cmd: string
  /** Working directory hint. */
  cwd?: string
  /** Current status of the command. */
  status: 'awaiting_confirmation' | 'running' | 'done' | 'user_cancelled' | 'timeout' | 'error'
  /** Output accumulated so far. */
  output?: string
  /** Exit code (when done/error). */
  exitCode?: number
  /**
   * Опционально — структурированное решение классификатора. Когда
   * передано, UI показывает баннер с warnings / blocked-reason. Если
   * не передано (старые call-sites), карточка работает как раньше.
   */
  decision?: TerminalDecision
  /**
   * Опционально — сообщение из command-semantics, например
   * "Совпадений не найдено" для `grep` exit=1. Показывается под
   * Output.
   */
  resultMessage?: string
  /** Called when user clicks «Запустить». */
  onRun?: () => void
  /** Called when user clicks «Отменить». */
  onCancel?: () => void
}

export function TerminalConfirm({
  cmd,
  cwd,
  status,
  output,
  exitCode,
  decision,
  resultMessage,
  onRun,
  onCancel,
}: TerminalConfirmProps) {
  const isPending = status === 'awaiting_confirmation'
  const isRunning = status === 'running'
  const isDone = status === 'done'
  const isCancelled = status === 'user_cancelled'
  const isTimeout = status === 'timeout'
  const isError = status === 'error'

  // Баннер для destructive/blocked. read_only / mutating без warnings —
  // не показываем (карточка остаётся минималистичной).
  const showBanner =
    decision !== undefined &&
    (decision.risk === 'destructive' ||
      decision.risk === 'blocked' ||
      decision.warnings.length > 0)

  return (
    <div className="rounded-lg border border-border-subtle bg-[#0a0a0d] overflow-hidden text-[12px]">
      {/* Header */}
      <div className="flex items-center gap-2 px-3 py-1.5 bg-bg-subtle/60 border-b border-border-subtle">
        <Terminal size={12} className="text-amber-400 shrink-0" />
        <span className="text-fg-subtle text-[10px] uppercase tracking-wider">Команда</span>
        {cwd && (
          <span className="text-fg-subtle text-[10px] truncate ml-auto" title={cwd}>
            cwd: {cwd}
          </span>
        )}
        <StatusBadge status={status} exitCode={exitCode} />
      </div>

      {/* Decision banner — только при destructive/blocked/warnings */}
      {showBanner && decision && (
        <DecisionBanner decision={decision} />
      )}

      {/* Comment label из первой строки команды (если был # ...) */}
      {decision?.label && (
        <div className="px-3 py-1.5 text-[11px] text-fg-muted bg-bg-subtle/30 border-b border-border-subtle/50 italic">
          {decision.label}
        </div>
      )}

      {/* Command (read-only) */}
      <div className="px-3 py-2 font-mono text-[12px] text-amber-200/90 bg-[#0f0f12] border-b border-border-subtle/50 select-all whitespace-pre-wrap break-all">
        {cmd}
      </div>

      {/* Output */}
      {output && output.trim().length > 0 && (
        <div className="px-3 py-2 font-mono text-[11px] text-fg-subtle max-h-[200px] overflow-auto whitespace-pre-wrap border-b border-border-subtle/50">
          {output}
        </div>
      )}

      {/* Result-message (semantic interpretation) */}
      {resultMessage && (isDone || isError) && (
        <div className="px-3 py-1.5 text-[11px] text-fg-muted border-b border-border-subtle/50">
          {resultMessage}
        </div>
      )}

      {/* Actions */}
      {isPending && decision?.risk !== 'blocked' && (
        <div className="flex items-center gap-2 px-3 py-2">
          <button
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] border border-border-subtle text-fg-muted hover:text-fg hover:bg-bg-subtle transition-colors"
          >
            <X size={11} />
            Отменить
          </button>
          <button
            onClick={onRun}
            className={cn(
              'inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] transition-colors',
              decision?.risk === 'destructive'
                ? 'bg-red-500/15 border border-red-500/40 text-red-300 hover:bg-red-500/25'
                : 'bg-amber-500/15 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25',
            )}
          >
            <Play size={11} />
            {decision?.risk === 'destructive' ? 'Запустить (опасно)' : 'Запустить'}
          </button>
        </div>
      )}

      {/* Blocked: только Cancel-кнопка */}
      {isPending && decision?.risk === 'blocked' && (
        <div className="flex items-center gap-2 px-3 py-2">
          <button
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] border border-border-subtle text-fg-muted hover:text-fg hover:bg-bg-subtle transition-colors"
          >
            <X size={11} />
            Закрыть
          </button>
        </div>
      )}

      {isRunning && (
        <div className="flex items-center gap-2 px-3 py-2 text-[11px] text-fg-muted">
          <Loader2 size={11} className="animate-spin text-amber-400" />
          Выполняется…
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// DecisionBanner — UI-блок с warnings/blocked для верхней части карточки.
// ---------------------------------------------------------------------------

function DecisionBanner({ decision }: { decision: TerminalDecision }) {
  const isBlocked = decision.risk === 'blocked'
  const Icon = isBlocked ? ShieldAlert : AlertTriangle
  const containerClass = isBlocked
    ? 'bg-red-500/10 border-red-500/30 text-red-200'
    : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
  return (
    <div
      className={cn(
        'px-3 py-2 border-b text-[11px] flex items-start gap-2',
        containerClass,
      )}
    >
      <Icon size={13} className="shrink-0 mt-[1px]" />
      <div className="flex-1 min-w-0">
        {isBlocked ? (
          <>
            <div className="font-semibold mb-0.5">Команда заблокирована</div>
            <div className="opacity-80">
              {decision.blockedReason ?? 'Не разрешено политикой безопасности.'}
            </div>
          </>
        ) : (
          <>
            <div className="font-semibold mb-0.5">
              {decision.risk === 'destructive'
                ? 'Опасная операция'
                : 'Внимание'}
            </div>
            <ul className="list-disc list-inside space-y-0.5 opacity-90">
              {decision.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// StatusBadge
// ---------------------------------------------------------------------------

function StatusBadge({
  status,
  exitCode,
}: {
  status: TerminalConfirmProps['status']
  exitCode?: number
}) {
  switch (status) {
    case 'awaiting_confirmation':
      return (
        <span className="ml-auto text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
          Ожидает подтверждения
        </span>
      )
    case 'running':
      return (
        <span className="ml-auto inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300 border border-blue-500/30">
          <Loader2 size={9} className="animate-spin" />
          Выполняется
        </span>
      )
    case 'done':
      return (
        <span className="ml-auto inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
          <CheckCircle size={9} />
          Готово {exitCode !== undefined ? `(exit ${exitCode})` : ''}
        </span>
      )
    case 'user_cancelled':
      return (
        <span className="ml-auto text-[10px] px-1.5 py-0.5 rounded bg-bg-subtle text-fg-subtle border border-border-subtle">
          Отменено
        </span>
      )
    case 'timeout':
      return (
        <span className="ml-auto inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
          <Clock size={9} />
          Таймаут
        </span>
      )
    case 'error':
      return (
        <span className="ml-auto inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/30">
          <XCircle size={9} />
          Ошибка {exitCode !== undefined ? `(exit ${exitCode})` : ''}
        </span>
      )
  }
}
