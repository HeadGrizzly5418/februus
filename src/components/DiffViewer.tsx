/**
 * DiffViewer — компонент для отображения unified-diff с hunk-level кнопками.
 *
 * Requirements 1.1, 1.3
 *
 * Каждый ханк отображается как коллапсируемый блок с кнопками:
 *  - «Применить ханк» — применяет только этот ханк
 *  - «Отклонить ханк» — отклоняет только этот ханк
 * Глобальная кнопка «Применить все» применяет все ханки сразу.
 *
 * Подсветка строк: зелёный фон для `+`, красный для `-`, нейтральный для ` `.
 */

import { useState, useCallback } from 'react'
import {
  Check,
  X,
  ChevronDown,
  ChevronRight,
  CheckCheck,
  Loader2,
  AlertCircle,
} from 'lucide-react'
import { cn } from '../utils'
import type { Hunk, HunkDecision } from '../types/diff'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface DiffViewerProps {
  /** File path shown in the header. */
  filePath: string
  /** Parsed hunks to display. */
  hunks: Hunk[]
  /** Called when the user confirms decisions. Returns error string or null. */
  onApply: (decisions: HunkDecision[]) => Promise<string | null>
  /** Whether the project root is available (disables apply if not). */
  hasProject?: boolean
}

type HunkStatus = 'pending' | 'applied' | 'rejected' | 'conflict'

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function DiffViewer({ filePath, hunks, onApply, hasProject = true }: DiffViewerProps) {
  const [expanded, setExpanded] = useState<boolean[]>(() => hunks.map(() => true))
  const [decisions, setDecisions] = useState<HunkDecision[]>(() =>
    hunks.map(() => 'apply'),
  )
  const [statuses, setStatuses] = useState<HunkStatus[]>(() => hunks.map(() => 'pending'))
  const [applying, setApplying] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [allDone, setAllDone] = useState(false)

  const toggleExpand = useCallback((i: number) => {
    setExpanded((prev) => prev.map((v, idx) => (idx === i ? !v : v)))
  }, [])

  const setDecision = useCallback((i: number, d: HunkDecision) => {
    setDecisions((prev) => prev.map((v, idx) => (idx === i ? d : v)))
  }, [])

  const handleApplyAll = useCallback(async () => {
    if (!hasProject || applying) return
    setApplying(true)
    setError(null)
    try {
      const err = await onApply(decisions)
      if (err) {
        setError(err)
      } else {
        setAllDone(true)
        setStatuses(decisions.map((d) => (d === 'apply' ? 'applied' : 'rejected')))
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setApplying(false)
    }
  }, [hasProject, applying, onApply, decisions])

  const handleApplySingle = useCallback(
    async (i: number) => {
      if (!hasProject || applying) return
      // Apply only this hunk, reject all others.
      const singleDecisions: HunkDecision[] = hunks.map((_, idx) =>
        idx === i ? 'apply' : 'reject',
      )
      setApplying(true)
      setError(null)
      try {
        const err = await onApply(singleDecisions)
        if (err) {
          setError(err)
        } else {
          setStatuses((prev) =>
            prev.map((s, idx) => (idx === i ? 'applied' : s)),
          )
        }
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        setApplying(false)
      }
    },
    [hasProject, applying, onApply, hunks],
  )

  if (hunks.length === 0) return null

  const pendingCount = decisions.filter((d, i) => d === 'apply' && statuses[i] === 'pending').length

  return (
    <div className="my-2 rounded-lg border border-border-subtle bg-[#0f0f12] overflow-hidden text-[12px]">
      {/* Global header */}
      <div className="flex items-center gap-2 px-3 py-1.5 bg-bg-subtle/60 border-b border-border-subtle">
        <span className="font-mono text-fg truncate flex-1 text-[11.5px]" title={filePath}>
          {filePath}
        </span>
        <span className="text-fg-subtle text-[10px] whitespace-nowrap">
          {hunks.length} {hunks.length === 1 ? 'ханк' : 'ханков'}
        </span>
        {!allDone && !applying && (
          <button
            onClick={handleApplyAll}
            disabled={!hasProject || pendingCount === 0}
            title={!hasProject ? 'Откройте проект' : 'Применить все выбранные ханки'}
            className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-accent hover:bg-accent-hover text-white disabled:opacity-40"
          >
            <CheckCheck size={11} />
            Применить все
          </button>
        )}
        {applying && (
          <span className="inline-flex items-center gap-1 text-[11px] text-fg-muted">
            <Loader2 size={11} className="animate-spin" /> Применяю…
          </span>
        )}
        {allDone && (
          <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
            <Check size={11} /> Применено
          </span>
        )}
      </div>

      {/* Error */}
      {error && (
        <div className="flex items-start gap-2 px-3 py-2 bg-amber-500/5 border-b border-amber-500/20 text-[11.5px] text-amber-200/90">
          <AlertCircle size={12} className="mt-0.5 shrink-0" />
          {error}
        </div>
      )}

      {/* Hunks */}
      {hunks.map((hunk, i) => (
        <HunkBlock
          key={i}
          hunk={hunk}
          index={i}
          expanded={expanded[i]}
          decision={decisions[i]}
          status={statuses[i]}
          allDone={allDone}
          applying={applying}
          hasProject={hasProject}
          onToggleExpand={() => toggleExpand(i)}
          onSetDecision={(d) => setDecision(i, d)}
          onApplySingle={() => handleApplySingle(i)}
        />
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// HunkBlock
// ---------------------------------------------------------------------------

interface HunkBlockProps {
  hunk: Hunk
  index: number
  expanded: boolean
  decision: HunkDecision
  status: HunkStatus
  allDone: boolean
  applying: boolean
  hasProject: boolean
  onToggleExpand: () => void
  onSetDecision: (d: HunkDecision) => void
  onApplySingle: () => void
}

function HunkBlock({
  hunk,
  index,
  expanded,
  decision,
  status,
  allDone,
  applying,
  hasProject,
  onToggleExpand,
  onSetDecision,
  onApplySingle,
}: HunkBlockProps) {
  const addedCount = hunk.lines.filter((l) => l.kind === '+').length
  const removedCount = hunk.lines.filter((l) => l.kind === '-').length
  const isPending = status === 'pending'

  return (
    <div className={cn('border-b border-border-subtle last:border-b-0', !isPending && 'opacity-60')}>
      {/* Hunk header */}
      <div className="flex items-center gap-1.5 px-2.5 py-1 bg-bg-subtle/30">
        <button
          onClick={onToggleExpand}
          className="text-fg-subtle hover:text-fg p-0.5"
          title={expanded ? 'Свернуть' : 'Развернуть'}
        >
          {expanded ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
        </button>

        <span className="font-mono text-fg-subtle text-[10px]">
          @@ -{hunk.oldStart},{hunk.oldLines} +{hunk.newStart},{hunk.newLines} @@
          {hunk.header ? ` ${hunk.header}` : ''}
        </span>

        <span className="ml-1 text-[10px] text-emerald-400">+{addedCount}</span>
        <span className="text-[10px] text-red-400">-{removedCount}</span>

        <div className="flex-1" />

        {/* Per-hunk action buttons */}
        {isPending && !allDone && (
          <>
            <button
              onClick={() => onSetDecision(decision === 'reject' ? 'apply' : 'reject')}
              className={cn(
                'inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border',
                decision === 'reject'
                  ? 'bg-red-500/15 text-red-300 border-red-500/30'
                  : 'text-fg-muted border-border-subtle hover:text-fg hover:bg-bg-subtle',
              )}
              title={decision === 'reject' ? 'Включить ханк' : 'Отклонить ханк'}
            >
              <X size={10} />
              {decision === 'reject' ? 'Отклонён' : 'Отклонить ханк'}
            </button>
            <button
              onClick={onApplySingle}
              disabled={!hasProject || applying}
              className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border border-accent/40 text-accent hover:bg-accent/10 disabled:opacity-40"
              title="Применить только этот ханк"
            >
              <Check size={10} />
              Применить ханк
            </button>
          </>
        )}

        {status === 'applied' && (
          <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
            <Check size={10} /> Применён
          </span>
        )}
        {status === 'rejected' && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-bg-subtle text-fg-subtle border border-border-subtle">
            Отклонён
          </span>
        )}
        {status === 'conflict' && (
          <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
            <AlertCircle size={10} /> Конфликт
          </span>
        )}
      </div>

      {/* Hunk lines */}
      {expanded && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse font-mono text-[11px]">
            <tbody>
              {hunk.lines.map((line, j) => (
                <tr
                  key={j}
                  className={cn(
                    line.kind === '+' && 'bg-emerald-500/10',
                    line.kind === '-' && 'bg-red-500/10',
                  )}
                >
                  <td className="select-none w-6 text-center text-fg-subtle border-r border-border-subtle/40 px-1">
                    {line.kind}
                  </td>
                  <td className="px-2 py-0 whitespace-pre text-fg">
                    <span
                      className={cn(
                        line.kind === '+' && 'text-emerald-300',
                        line.kind === '-' && 'text-red-300',
                        line.kind === ' ' && 'text-fg-subtle',
                      )}
                    >
                      {line.text}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
