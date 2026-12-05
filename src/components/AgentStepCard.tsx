import { useState } from 'react'
import {
  Search,
  FileText,
  FolderTree,
  FileEdit,
  FilePlus2,
  Trash2,
  Info,
  Check,
  X,
  ChevronRight,
  ChevronDown,
  AlertCircle,
  Terminal,
  CheckCircle2,
  XCircle,
  Clock,
  Ban,
} from 'lucide-react'
import type { AgentStep } from '../types'
import { useStore } from '../store'
import { resolveEditPath, flattenTreePaths } from '../codeBlocks'
import { cn, relativePath } from '../utils'
import { shellOutputPreview } from '../lib/workspaceSearch'
import { tr, getLanguage } from '../lib/i18n'
import { TerminalConfirm } from './TerminalConfirm'
import {
  confirmAndRunShell,
  formatShellObservation,
} from '../lib/terminal/runShell'
import {
  SkillSaveCard,
  SkillUpdateCard,
  SkillListCard,
  MemorySaveCard,
  MemoryRecallCard,
} from './SkillSaveCard'

interface Props {
  step: AgentStep
  conversationId: string
  messageId: string
  onAccept?: (path: string, before: string | null, after: string | null) => void
  onReject?: () => void
}

export function AgentStepCard({ step, conversationId, messageId, onAccept, onReject }: Props) {
  switch (step.kind) {
    case 'search':
      return <SearchCard step={step} />
    case 'find_files':
      return <FindFilesCard step={step} />
    case 'list':
      return <ListCard step={step} />
    case 'read':
      return <ReadCard step={step} />
    case 'read-many':
      return <ReadManyCard step={step} />
    case 'note':
      return <NoteCard step={step} />
    case 'edit':
    case 'create':
    case 'delete':
      return (
        <MutationCard
          step={step}
          conversationId={conversationId}
          messageId={messageId}
          onAccept={onAccept}
          onReject={onReject}
        />
      )
    // v0.9 — Memory + Skills + Self-Learning steps (additive, REQ 21.4).
    case 'memory_save':
      return <MemorySaveCard step={step} />
    case 'memory_recall':
      return <MemoryRecallCard step={step} />
    case 'skill_save':
      return (
        <SkillSaveCard
          step={step}
          conversationId={conversationId}
          messageId={messageId}
        />
      )
    case 'skill_update':
      return (
        <SkillUpdateCard
          step={step}
          conversationId={conversationId}
          messageId={messageId}
        />
      )
    case 'skill_list':
      return <SkillListCard step={step} />
    // v0.11 — Terminal/Shell execution.
    case 'terminal':
      return (
        <TerminalCard
          step={step}
          conversationId={conversationId}
          messageId={messageId}
        />
      )
  }
}

function Wrap({
  icon,
  title,
  badge,
  children,
  open,
  onToggle,
  collapsible = true,
}: {
  icon: React.ReactNode
  title: React.ReactNode
  badge?: React.ReactNode
  children?: React.ReactNode
  open?: boolean
  onToggle?: () => void
  collapsible?: boolean
}) {
  return (
    <div className="my-2 rounded-md border border-border-subtle bg-bg overflow-hidden">
      <div className="flex items-center gap-2 px-2.5 py-1.5">
        {collapsible ? (
          <button onClick={onToggle} className="text-fg-subtle hover:text-fg p-0.5">
            {open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
          </button>
        ) : (
          <span className="w-3" />
        )}
        <span className="shrink-0">{icon}</span>
        <div className="text-[12px] text-fg flex-1 min-w-0 truncate">{title}</div>
        {badge}
      </div>
      {open && children && (
        <div className="border-t border-border-subtle bg-bg-elevated/40 px-2.5 py-1.5">
          {children}
        </div>
      )}
    </div>
  )
}

function SearchCard({ step }: { step: Extract<AgentStep, { kind: 'search' }> }) {
  const [open, setOpen] = useState(false)
  return (
    <Wrap
      icon={<Search size={12} className="text-blue-400" />}
      title={
        <span>
          <span className="text-fg-muted">Searched workspace:</span>{' '}
          <span className="font-mono">"{step.query}"</span>
        </span>
      }
      badge={
        <span className="text-[10.5px] text-fg-subtle">
          {step.results.length}{' '}
          {getLanguage() === 'en'
            ? step.results.length === 1
              ? 'match'
              : 'matches'
            : step.results.length === 1
              ? 'совпадение'
              : 'совпадений'}
        </span>
      }
      open={open}
      onToggle={() => setOpen((v) => !v)}
    >
      {step.results.length === 0 ? (
        <div className="text-[11.5px] text-fg-muted">{tr('Совпадений не найдено.')}</div>
      ) : (
        <div className="space-y-0.5 max-h-44 overflow-auto">
          {step.results.map((r, i) => (
            <div key={i} className="text-[11px] font-mono">
              <span className="text-fg-muted">{r.path}</span>
              <span className="text-fg-subtle">:{r.line}</span>{' '}
              <span className="text-fg">{r.preview}</span>
            </div>
          ))}
        </div>
      )}
    </Wrap>
  )
}

function FindFilesCard({ step }: { step: Extract<AgentStep, { kind: 'find_files' }> }) {
  const [open, setOpen] = useState(false)
  return (
    <Wrap
      icon={<Search size={12} className="text-sky-400" />}
      title={
        <span>
          <span className="text-fg-muted">Find files:</span>{' '}
          <span className="font-mono">{step.pattern}</span>
        </span>
      }
      badge={
        <span className="text-[10.5px] text-fg-subtle">
          {step.matches.length} {getLanguage() === 'en' ? 'hits' : 'файлов'}
        </span>
      }
      open={open}
      onToggle={() => setOpen((v) => !v)}
    >
      {step.matches.length === 0 ? (
        <div className="text-[11.5px] text-fg-muted">{tr('Совпадений не найдено.')}</div>
      ) : (
        <div className="space-y-0.5 max-h-44 overflow-auto text-[11px] font-mono text-fg-muted">
          {step.matches.map((p) => (
            <div key={p}>{p}</div>
          ))}
        </div>
      )}
    </Wrap>
  )
}

function ListCard({ step }: { step: Extract<AgentStep, { kind: 'list' }> }) {
  const [open, setOpen] = useState(false)
  const sample = step.sample ?? []
  return (
    <Wrap
      icon={<FolderTree size={12} className="text-violet-400" />}
      title={
        <span>
          <span className="text-fg-muted">Listed workspace:</span>{' '}
          <span className="font-mono">{step.count} {getLanguage() === 'en' ? 'files' : 'файлов'}</span>
        </span>
      }
      open={open}
      onToggle={() => setOpen((v) => !v)}
    >
      <div className="space-y-0.5 max-h-44 overflow-auto text-[11px] font-mono text-fg-muted">
        {sample.map((p) => (
          <div key={p}>{p}</div>
        ))}
      </div>
    </Wrap>
  )
}

function ReadCard({ step }: { step: Extract<AgentStep, { kind: 'read' }> }) {
  return (
    <Wrap
      icon={<FileText size={12} className="text-emerald-400" />}
      title={
        <span>
          <span className="text-fg-muted">Read file:</span>{' '}
          <span className="font-mono">{step.path}</span>
        </span>
      }
      badge={
        step.ok ? (
          <span className="text-[10.5px] text-fg-subtle">{formatBytes(step.bytes)}</span>
        ) : (
          <span className="text-[10.5px] text-amber-300">{tr('ошибка')}</span>
        )
      }
      collapsible={false}
    />
  )
}

function ReadManyCard({ step }: { step: Extract<AgentStep, { kind: 'read-many' }> }) {
  return (
    <Wrap
      icon={<FileText size={12} className="text-emerald-400" />}
      title={
        <span>
          <span className="text-fg-muted">Read files:</span>{' '}
          <span className="font-mono">{step.paths.length}</span>
        </span>
      }
      badge={
        <span className="text-[10.5px] text-fg-subtle">
          {step.ok} ok{step.failed ? `, ${step.failed} ${getLanguage() === 'en' ? 'errors' : 'ошибок'}` : ''}
        </span>
      }
      collapsible={false}
    />
  )
}

function NoteCard({ step }: { step: Extract<AgentStep, { kind: 'note' }> }) {
  return (
    <div className="my-2 flex items-start gap-2 px-2.5 py-1.5 rounded-md border border-border-subtle bg-bg-elevated/40 text-[12px] text-fg leading-relaxed">
      <Info size={12} className="mt-0.5 text-fg-muted shrink-0" />
      <div className="whitespace-pre-wrap">{step.text}</div>
    </div>
  )
}

function MutationCard({
  step,
  onAccept,
  onReject,
}: {
  step: Extract<AgentStep, { kind: 'edit' | 'create' | 'delete' }>
  conversationId: string
  messageId: string
  onAccept?: (path: string, before: string | null, after: string | null) => void
  onReject?: () => void
}) {
  // v0.9.1 — каждый MutationCard подписывается узко (раньше дёргал
  // `useStore()` без селектора и ре-рендерился от любого изменения чата).
  const project = useStore((s) => s.project)
  const openTabs = useStore((s) => s.openTabs)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [working, setWorking] = useState(false)

  const flat = flattenTreePaths(project.tree)
  const abs = resolveEditPath(step.path, project.root, openTabs, flat) ?? step.path

  const isDelete = step.kind === 'delete'
  const isCreate = step.kind === 'create'
  const after =
    step.kind === 'edit' ? step.after : step.kind === 'create' ? step.content : null
  const before = 'before' in step ? step.before : null
  const lines = after ? after.split('\n').length : 0

  const icon = isDelete ? (
    <Trash2 size={12} className="text-red-400" />
  ) : isCreate ? (
    <FilePlus2 size={12} className="text-emerald-400" />
  ) : (
    <FileEdit size={12} className="text-amber-300" />
  )

  const verbRu = tr(isDelete ? 'Удалить' : isCreate ? 'Создать' : 'Изменить')
  const fileLabel = relativePath(project.root, abs)

  async function accept() {
    setWorking(true)
    setError(null)
    try {
      if (isDelete) {
        const res = await window.februus.deleteFile(abs)
        if (!res.ok) {
          setError(res.error ?? tr('Ошибка удаления'))
          setWorking(false)
          return
        }
        onAccept?.(abs, before, null)
      } else if (after !== null) {
        const res = await window.februus.writeFile(abs, after)
        if (!res.ok) {
          setError(res.error ?? tr('Ошибка записи'))
          setWorking(false)
          return
        }
        onAccept?.(abs, before, after)
      }
    } catch (e: any) {
      setError(e?.message ?? tr('Ошибка'))
    } finally {
      setWorking(false)
    }
  }

  function reject() {
    setError(null)
    onReject?.()
  }

  return (
    <div className="my-2 rounded-md border border-border-subtle bg-bg overflow-hidden">
      <div className="flex items-center gap-2 px-2.5 py-1.5">
        <button
          onClick={() => setOpen((v) => !v)}
          className="text-fg-subtle hover:text-fg p-0.5"
        >
          {open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
        </button>
        {icon}
        <div className="text-[12px] flex-1 min-w-0 truncate">
          <span className="text-fg-muted">{verbRu}:</span>{' '}
          <span className="font-mono text-fg">{fileLabel}</span>
        </div>
        {step.status === 'pending' && (
          <>
            <button
              onClick={reject}
              disabled={working}
              className="inline-flex items-center gap-1 text-[10.5px] px-1.5 py-0.5 rounded text-fg-muted hover:text-fg hover:bg-bg-subtle disabled:opacity-40"
            >
              <X size={10} /> {tr('Отклонить')}
            </button>
            <button
              onClick={accept}
              disabled={working || !project.root}
              title={!project.root ? tr('Откройте корень проекта') : undefined}
              className="inline-flex items-center gap-1 text-[10.5px] px-1.5 py-0.5 rounded bg-accent hover:bg-accent-hover text-white disabled:opacity-40"
            >
              <Check size={10} /> {tr('Применить')}
            </button>
          </>
        )}
        {step.status === 'accepted' && (
          <span className="inline-flex items-center gap-1 text-[10.5px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
            <Check size={10} /> {tr('Принято')}
          </span>
        )}
        {step.status === 'rejected' && (
          <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-bg-subtle text-fg-subtle">
            {tr('Отклонено')}
          </span>
        )}
        {step.status === 'error' && (
          <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/30">
            {tr('Ошибка')}
          </span>
        )}
      </div>
      {error && (
        <div className="flex items-start gap-2 px-2.5 py-1.5 border-t border-amber-500/20 bg-amber-500/5 text-[11px] text-amber-200/90">
          <AlertCircle size={11} className="mt-0.5 shrink-0" />
          {error}
        </div>
      )}
      {open && after !== null && !isDelete && (
        <pre className="!m-0 !rounded-none !border-0 max-h-[260px] overflow-auto text-[11.5px]">
          <code>{after}</code>
        </pre>
      )}
      {open && isDelete && (
        <div className="px-3 py-2 text-[11.5px] text-fg-muted border-t border-border-subtle">
          {getLanguage() === 'en' ? 'File will be deleted: ' : 'Будет удалён файл '}{fileLabel}
          {lines ? (getLanguage() === 'en' ? ` (${lines} lines)` : ` (${lines} строк)`) : ''}.
        </div>
      )}
    </div>
  )
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(2)} MB`
}

// v0.11 — Terminal/Shell step card.
function TerminalCard({
  step,
  conversationId,
  messageId,
}: {
  step: Extract<AgentStep, { kind: 'terminal' }>
  conversationId: string
  messageId: string
}) {
  const projectRoot = useStore((s) => s.project.root)
  const updateMessage = useStore((s) => s.updateMessage)
  const approveShellRuns = useStore((s) => s.approveShellRuns)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const { command, status, output, exitCode, resultMessage, id, decision } = step

  if (status === 'awaiting_confirmation' && id) {
    return (
      <TerminalConfirm
        cmd={command}
        cwd={projectRoot ?? undefined}
        status={status}
        output={output}
        exitCode={exitCode}
        decision={decision}
        resultMessage={resultMessage}
        onRun={
          busy
            ? undefined
            : async () => {
                approveShellRuns()
                setBusy(true)
                try {
                  const run = await confirmAndRunShell(id, command)
                  if (!run.ok) {
                    updateMessage(conversationId, messageId, {
                      content: `[shell] Ошибка: ${run.error}`,
                      step: { ...step, status: 'error', output: run.error },
                    })
                    return
                  }
                  const entry = run.entry
                  const nextStep: Extract<AgentStep, { kind: 'terminal' }> = {
                    ...step,
                    status: entry.status as typeof step.status,
                    output: entry.output,
                    exitCode: entry.exitCode,
                    resultMessage: entry.resultMessage,
                  }
                  updateMessage(conversationId, messageId, {
                    content: formatShellObservation(command, entry),
                    step: nextStep,
                  })
                } finally {
                  setBusy(false)
                }
              }
        }
        onCancel={
          busy
            ? undefined
            : async () => {
                setBusy(true)
                try {
                  if (window.februus.term) {
                    await window.februus.term.confirm(id, 'cancel')
                  }
                  updateMessage(conversationId, messageId, {
                    content: `[shell] отменено: ${command}`,
                    step: { ...step, status: 'user_cancelled' },
                  })
                } finally {
                  setBusy(false)
                }
              }
        }
      />
    )
  }

  const statusIcon = (() => {
    switch (status) {
      case 'done':
        return <CheckCircle2 size={13} className="text-emerald-400" />
      case 'error':
        return <XCircle size={13} className="text-red-400" />
      case 'blocked':
        return <Ban size={13} className="text-red-400" />
      case 'timeout':
        return <Clock size={13} className="text-amber-400" />
      case 'running':
        return <Terminal size={13} className="text-blue-400 animate-pulse" />
      default:
        return <Terminal size={13} className="text-fg-subtle" />
    }
  })()

  const outputPreview =
    status === 'done' || status === 'error' ? shellOutputPreview(output ?? '') : null

  const statusBadge = (() => {
    switch (status) {
      case 'done':
        return (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
            ✓ {exitCode ?? 0}
          </span>
        )
      case 'error':
        return (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/30">
            ✗ {exitCode ?? '?'}
          </span>
        )
      case 'blocked':
        return (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/30">
            blocked
          </span>
        )
      case 'timeout':
        return (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
            timeout
          </span>
        )
      case 'running':
        return (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300 border border-blue-500/30">
            running
          </span>
        )
      default:
        return null
    }
  })()

  return (
    <div className="rounded-lg border border-border-subtle bg-bg-subtle/30 overflow-hidden">
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-2 flex items-center gap-2 text-left hover:bg-bg-subtle/50 transition-colors"
      >
        {statusIcon}
        <span className="text-[11px] font-mono truncate flex-1 min-w-0">
          <span className="text-fg">{command}</span>
          {outputPreview ? (
            <span className="text-fg-subtle"> → {outputPreview}</span>
          ) : status === 'done' && !output?.trim() ? (
            <span className="text-fg-subtle"> → (пустой вывод)</span>
          ) : null}
        </span>
        {statusBadge}
        {open ? <ChevronDown size={12} className="text-fg-subtle shrink-0" /> : <ChevronRight size={12} className="text-fg-subtle shrink-0" />}
      </button>
      {open && (
        <div className="border-t border-border-subtle">
          {output && (
            <pre className="px-3 py-2 text-[11px] text-fg-muted whitespace-pre-wrap break-all max-h-[200px] overflow-auto font-mono">
              {output}
            </pre>
          )}
          {resultMessage && (
            <div className="px-3 py-1.5 text-[10px] text-amber-300/80 border-t border-border-subtle">
              {resultMessage}
            </div>
          )}
          {!output && !resultMessage && (
            <div className="px-3 py-2 text-[11px] text-fg-muted italic">
              {tr('Нет вывода')}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
