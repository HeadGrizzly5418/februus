/**
 * PipelineView — визуализация ролей оркестратора.
 *
 * Requirements 8.1, 8.2, 8.3
 *
 * Показывает каждую роль (Classifier / Planner / Coder / Reviewer) со статусом,
 * моделью, токенами и текстом ошибки (≤ 200 символов).
 */

import { Loader2, Check, X, Circle } from 'lucide-react'
import type { PipelineState, PipelineRoleState, Role } from '../types/orchestrator'
import { cn } from '../utils'

interface Props {
  state: PipelineState | null
  /** Compact mode renders a single-line summary. */
  compact?: boolean
}

const ROLE_LABELS: Record<Role, string> = {
  classifier: 'Классификатор',
  planner: 'Планировщик',
  coder: 'Кодер',
  reviewer: 'Ревьюер',
}

const ROLE_COLORS: Record<Role, string> = {
  classifier: '#5b9dff',
  planner: '#f5a524',
  coder: '#7c5cff',
  reviewer: '#22c55e',
}

export function PipelineView({ state, compact }: Props) {
  if (!state || state.roles.length === 0) return null

  if (compact) {
    return (
      <div className="flex items-center gap-1.5 text-[11px] text-fg-muted">
        {state.roles.map((r, i) => (
          <span key={i} className="inline-flex items-center gap-1">
            <RoleDot status={r.status} role={r.role} />
            <span style={{ color: ROLE_COLORS[r.role] }}>{ROLE_LABELS[r.role]}</span>
          </span>
        ))}
      </div>
    )
  }

  return (
    <div className="my-2 rounded-md border border-border-subtle bg-bg overflow-hidden">
      <div className="px-2.5 py-1.5 text-[11px] uppercase tracking-wider text-fg-subtle border-b border-border-subtle">
        Pipeline · {state.roles.length} {state.roles.length === 1 ? 'роль' : 'ролей'}
      </div>
      <div className="divide-y divide-border-subtle">
        {state.roles.map((r, i) => (
          <RoleRow key={i} role={r} />
        ))}
      </div>
    </div>
  )
}

function RoleRow({ role: r }: { role: PipelineRoleState }) {
  return (
    <div className="px-2.5 py-1.5 flex items-center gap-2">
      <RoleDot status={r.status} role={r.role} />
      <span className="text-[12px]" style={{ color: ROLE_COLORS[r.role] }}>
        {ROLE_LABELS[r.role]}
      </span>
      {r.model && (
        <span className="text-[11px] font-mono text-fg-muted truncate">{r.model}</span>
      )}
      {(r.tokensIn !== undefined || r.tokensOut !== undefined) && (
        <span className="text-[10.5px] text-fg-subtle">
          {r.tokensIn ?? 0}↓ / {r.tokensOut ?? 0}↑
        </span>
      )}
      <div className="flex-1" />
      <StatusBadge status={r.status} />
      {r.error && (
        <span
          className="text-[10.5px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/20 truncate max-w-[280px]"
          title={r.error}
        >
          {r.error}
        </span>
      )}
    </div>
  )
}

function RoleDot({ status, role }: { status: PipelineRoleState['status']; role: Role }) {
  if (status === 'running') {
    return <Loader2 size={11} className="animate-spin" style={{ color: ROLE_COLORS[role] }} />
  }
  if (status === 'done') {
    return <Check size={11} className="text-emerald-400" />
  }
  if (status === 'failed') {
    return <X size={11} className="text-red-400" />
  }
  return <Circle size={9} className="text-fg-subtle" />
}

function StatusBadge({ status }: { status: PipelineRoleState['status'] }) {
  const map: Record<PipelineRoleState['status'], { label: string; cls: string }> = {
    idle: { label: 'idle', cls: 'bg-bg-subtle text-fg-subtle' },
    running: { label: 'выполняется', cls: 'bg-accent/15 text-accent' },
    done: { label: 'готово', cls: 'bg-emerald-500/15 text-emerald-300' },
    failed: { label: 'ошибка', cls: 'bg-red-500/15 text-red-300' },
  }
  const m = map[status]
  return (
    <span className={cn('text-[10.5px] px-1.5 py-0.5 rounded', m.cls)}>{m.label}</span>
  )
}
