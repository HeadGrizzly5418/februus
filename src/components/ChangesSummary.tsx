/**
 * Changes_Summary — сводная панель всех мутаций (edit/create/delete) в
 * текущем разговоре. Аналог openvibe `Changes.tsx` адаптированный под
 * наш AgentStep-формат.
 *
 * Что делает:
 *   - перебирает все `m.step` с `kind: 'edit' | 'create' | 'delete'` в
 *     текущем `Conversation`;
 *   - считает `+N -M` (added/removed lines) для каждой мутации и общий
 *     суммарный итог;
 *   - рисует разворачиваемые файловые блоки с full-file unified diff;
 *   - показывает текущий статус (pending / accepted / rejected / error).
 *
 * Что НЕ делает:
 *   - не accept'ит ничего сама — это работа `PendingActions` (там одна
 *     кнопка «Принять всё», не дублируем). Пользователь использует
 *     ChangesSummary как «прочитать сводку», а accept/reject жмёт в
 *     sticky-баре снизу.
 *
 * Поэтому компонент полностью read-only и не зависит от store-actions.
 */

import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  FilePlus,
  FilePenLine,
  Trash2,
  X,
} from 'lucide-react'
import { useStore } from '../store'
import { cn, basename } from '../utils'
import type { AgentStep, ChatMessage } from '../types'

interface MutationStep {
  messageId: string
  status: 'pending' | 'accepted' | 'rejected' | 'error'
  step: Extract<AgentStep, { kind: 'edit' | 'create' | 'delete' }>
  /** Already-computed diff stats. */
  added: number
  removed: number
}

interface Props {
  conversationId: string
  open: boolean
  onClose: () => void
}

export function ChangesSummary({ conversationId, open, onClose }: Props) {
  const conversations = useStore((s) => s.conversations)
  const conv = conversations.find((c) => c.id === conversationId)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})

  const muts = useMemo<MutationStep[]>(() => {
    if (!conv) return []
    return collectMutations(conv.messages)
  }, [conv])

  const totalAdded = muts.reduce((s, m) => s + m.added, 0)
  const totalRemoved = muts.reduce((s, m) => s + m.removed, 0)

  if (!open) return null

  return (
    <div
      className="absolute inset-0 z-30 bg-bg flex flex-col"
      role="dialog"
      aria-modal="true"
      data-solid="true"
    >
      <div className="flex items-center gap-2 h-10 px-3 border-b border-border-subtle bg-bg">
        <span className="text-[12px] font-semibold text-fg flex-1">
          Изменения сессии
        </span>
        <span className="text-[10.5px] text-emerald-300 font-mono">+{totalAdded}</span>
        <span className="text-[10.5px] text-red-300 font-mono">−{totalRemoved}</span>
        <span className="text-[10.5px] text-fg-subtle font-mono">{muts.length} файлов</span>
        <button
          onClick={onClose}
          className="h-7 w-7 inline-flex items-center justify-center rounded text-fg-subtle hover:text-fg hover:bg-bg-subtle"
          title="Закрыть"
        >
          <X size={14} />
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto">
        {muts.length === 0 ? (
          <div className="px-4 py-6 text-center text-[11.5px] text-fg-subtle">
            В этом чате ещё не было правок файлов.
          </div>
        ) : (
          <div className="divide-y divide-border-subtle/40">
            {muts.map((m) => (
              <FileBlock
                key={m.messageId}
                mut={m}
                expanded={!!expanded[m.messageId]}
                onToggle={() =>
                  setExpanded((p) => ({ ...p, [m.messageId]: !p[m.messageId] }))
                }
              />
            ))}
          </div>
        )}
      </div>
      <div className="border-t border-border-subtle px-3 py-1.5 text-[10.5px] text-fg-subtle">
        Сводка только показывает. Принимайте/отклоняйте через панель снизу чата.
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

function FileBlock({
  mut,
  expanded,
  onToggle,
}: {
  mut: MutationStep
  expanded: boolean
  onToggle: () => void
}) {
  const { step } = mut
  const path = step.path
  const lines = useMemo(() => buildDiffLines(mut), [mut])

  return (
    <div className="px-3 py-2">
      <button
        type="button"
        onClick={onToggle}
        className="w-full flex items-center gap-2 text-left"
      >
        {expanded ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
        <KindIcon kind={step.kind} />
        <span className="flex-1 truncate text-[12px] text-fg" title={path}>
          {basename(path)}
        </span>
        <span className="text-[10.5px] text-fg-subtle font-mono truncate max-w-[180px]" title={path}>
          {path}
        </span>
        <span className="text-[10.5px] text-emerald-300 font-mono">+{mut.added}</span>
        <span className="text-[10.5px] text-red-300 font-mono">−{mut.removed}</span>
        <StatusBadge status={mut.status} />
      </button>
      {expanded && lines.length > 0 && (
        <div className="mt-2 max-h-72 overflow-y-auto rounded border border-border-subtle bg-[#0b0b0d] font-mono text-[11px] leading-snug">
          {lines.map((ln, i) => (
            <div
              key={i}
              className={cn(
                'flex items-baseline gap-2 px-2',
                ln.kind === '+' && 'bg-emerald-500/10 text-emerald-200',
                ln.kind === '-' && 'bg-red-500/10 text-red-200',
                ln.kind === ' ' && 'text-fg-subtle',
              )}
            >
              <span className="w-8 text-right shrink-0 text-fg-subtle/70">
                {ln.oldNum ?? ''}
              </span>
              <span className="w-8 text-right shrink-0 text-fg-subtle/70">
                {ln.newNum ?? ''}
              </span>
              <span className="w-3 shrink-0">{ln.kind}</span>
              <span className="whitespace-pre">{ln.text || ' '}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function KindIcon({ kind }: { kind: 'edit' | 'create' | 'delete' }) {
  if (kind === 'create') return <FilePlus size={12} className="text-emerald-400" />
  if (kind === 'delete') return <Trash2 size={12} className="text-red-400" />
  return <FilePenLine size={12} className="text-amber-300" />
}

function StatusBadge({ status }: { status: MutationStep['status'] }) {
  switch (status) {
    case 'accepted':
      return (
        <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
          <Check size={9} />
          accepted
        </span>
      )
    case 'rejected':
      return (
        <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-fg-subtle/15 text-fg-subtle">
          <X size={9} />
          rejected
        </span>
      )
    case 'error':
      return (
        <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-300">
          <AlertTriangle size={9} />
          error
        </span>
      )
    case 'pending':
    default:
      return (
        <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300">
          <Circle size={9} />
          pending
        </span>
      )
  }
}

// ---------------------------------------------------------------------------
// Diff
// ---------------------------------------------------------------------------

interface DiffLine {
  kind: '+' | '-' | ' '
  text: string
  oldNum?: number
  newNum?: number
}

function collectMutations(msgs: ChatMessage[]): MutationStep[] {
  const out: MutationStep[] = []
  for (const m of msgs) {
    if (!m.step) continue
    const s = m.step
    if (s.kind !== 'edit' && s.kind !== 'create' && s.kind !== 'delete') continue
    const lines = buildDiffLinesRaw(s)
    let added = 0
    let removed = 0
    for (const l of lines) {
      if (l.kind === '+') added += 1
      else if (l.kind === '-') removed += 1
    }
    out.push({
      messageId: m.id,
      status: (s as { status?: MutationStep['status'] }).status ?? 'pending',
      step: s as MutationStep['step'],
      added,
      removed,
    })
  }
  return out
}

function buildDiffLines(mut: MutationStep): DiffLine[] {
  return buildDiffLinesRaw(mut.step)
}

function buildDiffLinesRaw(
  step: Extract<AgentStep, { kind: 'edit' | 'create' | 'delete' }>,
): DiffLine[] {
  if (step.kind === 'create') {
    const lines = (step.content ?? '').split('\n')
    return lines.map<DiffLine>((t, i) => ({ kind: '+', text: t, newNum: i + 1 }))
  }
  if (step.kind === 'delete') {
    const before = step.before ?? ''
    const lines = before.split('\n')
    return lines.map<DiffLine>((t, i) => ({ kind: '-', text: t, oldNum: i + 1 }))
  }
  // edit: full-file LCS-diff between before и after.
  const before = step.before ?? ''
  const after = step.after ?? ''
  return computeLcsDiff(before, after)
}

/**
 * LCS-diff между двумя текстами. O(n*m) — для файлов до пары тысяч строк
 * нормально. Для очень больших — fallback'аем на «всё удалено + всё
 * добавлено» (та же стратегия что у openvibe).
 */
function computeLcsDiff(oldText: string, newText: string): DiffLine[] {
  const oldLines = oldText.split('\n')
  const newLines = newText.split('\n')
  const m = oldLines.length
  const n = newLines.length
  if (m * n > 2_000_000) {
    return [
      ...oldLines.map<DiffLine>((t, i) => ({ kind: '-', text: t, oldNum: i + 1 })),
      ...newLines.map<DiffLine>((t, i) => ({ kind: '+', text: t, newNum: i + 1 })),
    ]
  }
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0),
  )
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (oldLines[i] === newLines[j]) dp[i]![j] = dp[i + 1]![j + 1]! + 1
      else dp[i]![j] = Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!)
    }
  }
  const out: DiffLine[] = []
  let i = 0
  let j = 0
  let oldNum = 0
  let newNum = 0
  while (i < m && j < n) {
    if (oldLines[i] === newLines[j]) {
      oldNum += 1
      newNum += 1
      out.push({ kind: ' ', text: oldLines[i]!, oldNum, newNum })
      i += 1
      j += 1
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      oldNum += 1
      out.push({ kind: '-', text: oldLines[i]!, oldNum })
      i += 1
    } else {
      newNum += 1
      out.push({ kind: '+', text: newLines[j]!, newNum })
      j += 1
    }
  }
  while (i < m) {
    oldNum += 1
    out.push({ kind: '-', text: oldLines[i++]!, oldNum })
  }
  while (j < n) {
    newNum += 1
    out.push({ kind: '+', text: newLines[j++]!, newNum })
  }
  return out
}
