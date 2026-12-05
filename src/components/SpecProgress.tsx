/**
 * SpecProgress — UI компонент для отображения прогресса выполнения spec.
 *
 * Показывает в чате прогресс по задачам из tasks.md с возможностью
 * раскрыть детали по каждой задаче.
 */

import { useState } from 'react'
import { Check, Circle, Clock, AlertTriangle, ChevronDown, ChevronRight } from 'lucide-react'
import { cn } from '../utils'
import type { SpecTask, TaskStatus } from '../lib/spec/specRunner'

interface Props {
  /** Title shown in header (e.g. "Spec: moto-site"). */
  title: string
  /** Parsed task list. */
  tasks: SpecTask[]
}

export function SpecProgress({ title, tasks }: Props) {
  const [expanded, setExpanded] = useState(true)

  const total = tasks.length
  const done = tasks.filter((t) => t.status === 'done').length
  const inProgress = tasks.filter((t) => t.status === 'in_progress').length
  const failed = tasks.filter((t) => t.status === 'failed').length
  const pending = tasks.filter((t) => t.status === 'pending').length

  const percent = total > 0 ? Math.round((done / total) * 100) : 0

  return (
    <div className="my-2 rounded-lg border border-border-subtle bg-[#0f0f12] overflow-hidden">
      {/* Header */}
      <div
        className="flex items-center gap-2 px-3 py-2 bg-bg-subtle/60 border-b border-border-subtle cursor-pointer hover:bg-bg-subtle/80 transition-colors"
        onClick={() => setExpanded((v) => !v)}
      >
        <button className="text-fg-subtle hover:text-fg p-0.5">
          {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        </button>
        <span className="text-[12px] font-medium text-fg flex-1 truncate">{title}</span>
        <span className="text-[11px] text-fg-subtle">
          {done}/{total} · {percent}%
        </span>
      </div>

      {/* Progress bar */}
      <div className="h-1 bg-bg-subtle relative">
        <div
          className="absolute inset-y-0 left-0 bg-emerald-500 transition-all duration-500"
          style={{ width: `${percent}%` }}
        />
        {inProgress > 0 && (
          <div
            className="absolute inset-y-0 bg-amber-400/60 animate-pulse"
            style={{
              left: `${percent}%`,
              width: `${(inProgress / total) * 100}%`,
            }}
          />
        )}
      </div>

      {/* Tasks list */}
      {expanded && (
        <div className="divide-y divide-border-subtle/50">
          {tasks.map((task) => (
            <TaskRow key={task.id} task={task} />
          ))}
          {tasks.length === 0 && (
            <div className="px-3 py-2 text-[11.5px] text-fg-subtle">Нет задач</div>
          )}
        </div>
      )}

      {/* Summary footer when collapsed */}
      {!expanded && (failed > 0 || pending > 0) && (
        <div className="px-3 py-1.5 text-[10.5px] text-fg-subtle flex items-center gap-3">
          {pending > 0 && (
            <span className="inline-flex items-center gap-1">
              <Circle size={9} /> {pending} в очереди
            </span>
          )}
          {inProgress > 0 && (
            <span className="inline-flex items-center gap-1 text-amber-300">
              <Clock size={9} /> {inProgress} в работе
            </span>
          )}
          {failed > 0 && (
            <span className="inline-flex items-center gap-1 text-red-300">
              <AlertTriangle size={9} /> {failed} ошибок
            </span>
          )}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// TaskRow
// ---------------------------------------------------------------------------

function TaskRow({ task }: { task: SpecTask }) {
  const [showDetails, setShowDetails] = useState(false)
  const hasDetails = !!(task.description || (task.files && task.files.length > 0) || task.error)

  return (
    <div>
      <div
        className={cn(
          'flex items-start gap-2 px-3 py-1.5 text-[12px]',
          hasDetails && 'cursor-pointer hover:bg-bg-subtle/30',
        )}
        onClick={() => hasDetails && setShowDetails((v) => !v)}
      >
        <StatusIcon status={task.status} />
        <span className="text-fg-subtle text-[11px] font-mono shrink-0 w-6">
          #{task.id}
        </span>
        <span
          className={cn(
            'flex-1 leading-snug',
            task.status === 'done' && 'text-fg-muted line-through decoration-fg-subtle/40',
            task.status === 'in_progress' && 'text-amber-200',
            task.status === 'failed' && 'text-red-300',
          )}
        >
          {task.title}
        </span>
        {hasDetails && (
          <button className="text-fg-subtle hover:text-fg shrink-0 mt-0.5">
            {showDetails ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
          </button>
        )}
      </div>

      {showDetails && (
        <div className="px-3 pb-2 pl-12 text-[11px] text-fg-muted space-y-0.5">
          {task.description && <div>{task.description}</div>}
          {task.files && task.files.length > 0 && (
            <div>
              <span className="text-fg-subtle">Файлы:</span>{' '}
              {task.files.map((f, i) => (
                <span key={i}>
                  <code className="font-mono text-[10.5px] bg-bg-subtle px-1 py-0.5 rounded">
                    {f}
                  </code>
                  {i < task.files!.length - 1 && ', '}
                </span>
              ))}
            </div>
          )}
          {task.error && (
            <div className="text-red-300/90">
              <span className="text-red-400">Ошибка:</span> {task.error}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function StatusIcon({ status }: { status: TaskStatus }) {
  switch (status) {
    case 'done':
      return <Check size={13} className="text-emerald-400 shrink-0 mt-0.5" />
    case 'in_progress':
      return (
        <Clock
          size={13}
          className="text-amber-400 shrink-0 mt-0.5 animate-pulse"
        />
      )
    case 'failed':
      return <AlertTriangle size={13} className="text-red-400 shrink-0 mt-0.5" />
    case 'pending':
    default:
      return <Circle size={13} className="text-fg-subtle shrink-0 mt-0.5" />
  }
}
