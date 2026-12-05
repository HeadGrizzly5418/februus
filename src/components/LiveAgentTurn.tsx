import { memo, useEffect, useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  ExternalLink,
  FileEdit,
  FileText,
  FolderTree,
  Loader2,
  Search,
  Terminal,
  X,
} from 'lucide-react'
import type { AgentStep, ChatMessage } from '../types'
import { Markdown, stripAgentToolTags } from './Markdown'
import { enhanceChatMarkdown } from '../lib/enhanceChatMarkdown'
import { extractStreamingToolPreviews, stripStreamingToolTail } from '../lib/streamingToolPreview'
import { looksLikeProseOnlyAssistant } from '../lib/buildIntent'
import { isBuildLiveTraceContent } from '../lib/buildLiveTrace'
import { parseTasksFromToolMessages } from '../lib/buildPlan'
import { applyPendingStep, rejectPendingStep } from '../lib/applyPendingStep'
import { SpecProgress } from './SpecProgress'
import { AgentStepCard } from './AgentStepCard'
import { useStore } from '../store'
import { basename } from '../utils'
import { resolveEditPath, flattenTreePaths } from '../codeBlocks'
import { useTr, tr, getLanguage } from '../lib/i18n'

// Smooth rAF typewriter — decoupled from chunk arrival rate (from sharrowkin-ide).
function useTypewriter(full: string, active: boolean): string {
  const [, force] = useState(0)
  const shownLen = useRef(0)
  const targetRef = useRef(full)
  const rafRef = useRef<number | null>(null)
  targetRef.current = full

  useEffect(() => {
    if (full.length < shownLen.current) shownLen.current = 0

    const cancel = () => {
      if (rafRef.current != null) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
    }

    if (!active) {
      cancel()
      shownLen.current = full.length
      force((n) => n + 1)
      return
    }

    const step = () => {
      const target = targetRef.current.length
      if (shownLen.current >= target) {
        rafRef.current = null
        return
      }
      const gap = target - shownLen.current
      const advance = gap > 80 ? Math.ceil(gap / 5) : gap > 12 ? 3 : 1
      shownLen.current = Math.min(shownLen.current + advance, target)
      force((n) => n + 1)
      rafRef.current = requestAnimationFrame(step)
    }

    cancel()
    rafRef.current = requestAnimationFrame(step)
    return cancel
  }, [full, active])

  return active ? full.slice(0, shownLen.current) : full
}

interface ToolRowItem {
  key: string
  tool: string
  label: string
  target?: string
  status: 'running' | 'done' | 'error' | 'pending'
  preview?: string
  messageId?: string
  mutationStep?: Extract<AgentStep, { kind: 'edit' | 'create' | 'delete' }>
}

function stepToToolRow(step: AgentStep, messageId: string): ToolRowItem | null {
  switch (step.kind) {
    case 'search':
      return { key: messageId, tool: 'search_files', label: 'Search', target: step.query, status: 'done' }
    case 'find_files':
      return {
        key: messageId,
        tool: 'find_files',
        label: 'Find',
        target: step.pattern,
        status: 'done',
        preview: `${step.matches.length} files`,
      }
    case 'list':
      return { key: messageId, tool: 'list_files', label: 'List', target: `${step.count} files`, status: 'done' }
    case 'read':
      return {
        key: messageId,
        tool: 'read_file',
        label: 'Read',
        target: step.path,
        status: step.ok ? 'done' : 'error',
      }
    case 'read-many':
      return {
        key: messageId,
        tool: 'read_file',
        label: 'Read',
        target: `${step.paths.length} files`,
        status: step.failed ? 'error' : 'done',
      }
    case 'edit':
      return {
        key: messageId,
        tool: 'str_replace',
        label: step.status === 'pending' ? 'Edit' : 'Edited',
        target: step.path,
        status:
          step.status === 'error'
            ? 'error'
            : step.status === 'pending'
              ? 'pending'
              : step.status === 'rejected'
                ? 'error'
                : 'done',
        messageId: step.status === 'pending' ? messageId : undefined,
        mutationStep: step.status === 'pending' ? step : undefined,
      }
    case 'create':
      return {
        key: messageId,
        tool: 'write_file',
        label: step.status === 'pending' ? 'Create' : 'Created',
        target: step.path,
        status:
          step.status === 'error'
            ? 'error'
            : step.status === 'pending'
              ? 'pending'
              : step.status === 'rejected'
                ? 'error'
                : 'done',
        messageId: step.status === 'pending' ? messageId : undefined,
        mutationStep: step.status === 'pending' ? step : undefined,
      }
    case 'delete':
      return {
        key: messageId,
        tool: 'delete_path',
        label: step.status === 'pending' ? 'Delete' : 'Deleted',
        target: step.path,
        status:
          step.status === 'error'
            ? 'error'
            : step.status === 'pending'
              ? 'pending'
              : step.status === 'rejected'
                ? 'error'
                : 'done',
        messageId: step.status === 'pending' ? messageId : undefined,
        mutationStep: step.status === 'pending' ? step : undefined,
      }
    case 'terminal':
      return {
        key: messageId,
        tool: 'run_command',
        label: step.status === 'awaiting_confirmation' ? tr('Run') : 'Run',
        target: step.command,
        status:
          step.status === 'awaiting_confirmation'
            ? 'pending'
            : step.status === 'running'
              ? 'running'
              : step.status === 'error' || step.status === 'blocked'
                ? 'error'
                : 'done',
      }
    case 'open_url':
      return {
        key: messageId,
        tool: 'open_url',
        label: step.status === 'error' ? 'Open' : 'Opened',
        target: step.url,
        status: step.status === 'error' ? 'error' : 'done',
      }
    case 'note':
      return null
    default:
      return null
  }
}

/** run_command: не basename — URL ломает отображение (остаётся `www.site" 2>$null`). */
function formatToolTarget(item: ToolRowItem): string {
  const raw = item.target?.trim() ?? ''
  if (!raw) return ''
  if (item.tool === 'run_command' || item.tool === 'terminal') {
    const flat = raw.replace(/\s+/g, ' ')
    if (flat.length <= 100) return flat
    return `${flat.slice(0, 97)}…`
  }
  return basename(raw) || raw
}

function ToolIcon({ tool }: { tool: string }) {
  const cls = 'shrink-0 text-fg-muted'
  if (tool === 'search_files' || tool === 'search_code' || tool === 'find_symbol') {
    return <Search size={12} className={cls} />
  }
  if (tool === 'write_file' || tool === 'str_replace') {
    return <FileEdit size={12} className={cls} />
  }
  if (tool === 'run_command' || tool === 'terminal') {
    return <Terminal size={12} className={cls} />
  }
  if (tool === 'open_url') {
    return <ExternalLink size={12} className={cls} />
  }
  if (tool === 'list_files') {
    return <FolderTree size={12} className={cls} />
  }
  return <FileText size={12} className={cls} />
}

function StatusDot({ status, streaming }: { status: string; streaming?: boolean }) {
  if (status === 'pending') {
    return <span className="shrink-0 w-2 h-2 rounded-full bg-amber-400/90" title={tr('Ожидает подтверждения')} />
  }
  if (status === 'running') {
    if (streaming) {
      return <Loader2 size={12} className="shrink-0 animate-spin text-fg-muted" />
    }
    return <Check size={12} className="shrink-0 text-emerald-400" />
  }
  if (status === 'error') {
    return <span className="shrink-0 text-red-400 text-[11px]">✕</span>
  }
  return <Check size={12} className="shrink-0 text-emerald-400" />
}

function ToolRow({
  item,
  idx,
  streaming,
  conversationId,
  onOpen,
}: {
  item: ToolRowItem
  idx: number
  streaming?: boolean
  conversationId: string
  onOpen?: () => void
}) {
  const projectRoot = useStore((s) => s.project.root)
  const autoConfirmWrite = useStore((s) => s.autoConfirm.write)
  const [busy, setBusy] = useState(false)

  const isClickable =
    !!item.target &&
    item.status !== 'pending' &&
    (item.tool === 'open_url' ||
      item.tool === 'write_file' ||
      item.tool === 'str_replace' ||
      item.tool === 'read_file')

  async function accept() {
    if (!item.mutationStep || !item.messageId) return
    setBusy(true)
    try {
      await applyPendingStep(conversationId, item.messageId, item.mutationStep)
    } finally {
      setBusy(false)
    }
  }

  function reject() {
    if (!item.mutationStep || !item.messageId) return
    rejectPendingStep(conversationId, item.messageId, item.mutationStep)
  }

  return (
    <div className="agent-tr-wrap" style={{ animationDelay: `${idx * 25}ms` }}>
      <div
        className={`agent-tr${isClickable ? ' agent-tr-clickable' : ''}${item.status === 'pending' ? ' agent-tr-pending' : ''}`}
        onClick={isClickable ? onOpen : undefined}
        role={isClickable ? 'button' : undefined}
      >
        <StatusDot status={item.status} streaming={streaming} />
        <ToolIcon tool={item.tool} />
        <span className="agent-tr-label">{item.label}</span>
        {item.target && (
          <span
            className={
              item.tool === 'run_command' || item.tool === 'terminal'
                ? 'agent-tr-target agent-tr-target-cmd'
                : 'agent-tr-target'
            }
            title={item.target}
          >
            {formatToolTarget(item)}
          </span>
        )}
        {item.status === 'pending' && !autoConfirmWrite && item.mutationStep && (
          <span className="agent-tr-actions">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                reject()
              }}
              disabled={busy}
              className="agent-tr-btn agent-tr-btn-reject"
              title={tr('Отклонить')}
            >
              <X size={10} />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                void accept()
              }}
              disabled={busy || !projectRoot}
              className="agent-tr-btn agent-tr-btn-accept"
              title={projectRoot ? tr('Применить') : tr('Откройте папку проекта')}
            >
              {busy ? <Loader2 size={10} className="animate-spin" /> : <Check size={10} />}
            </button>
          </span>
        )}
      </div>
      {item.preview && (
        <pre className="agent-tr-code">
          <code>{item.preview}</code>
        </pre>
      )}
    </div>
  )
}

export const LiveAgentTurn = memo(function LiveAgentTurn({
  assistant,
  toolMessages,
  streaming,
  conversationId,
  labVariant,
}: {
  assistant: ChatMessage
  toolMessages: ChatMessage[]
  streaming: boolean
  conversationId: string
  /** Pentest Lab — different status nudges (no tasks.md planning). */
  labVariant?: boolean
}) {
  const openFile = useStore((s) => s.openFile)
  const project = useStore((s) => s.project)
  const openTabs = useStore((s) => s.openTabs)
  const [toolsOpen, setToolsOpen] = useState(true)
  const tr = useTr()
  const en = getLanguage() === 'en'

  const rawContent = assistant.content ?? ''
  const streamingPreviews = streaming ? extractStreamingToolPreviews(rawContent) : []
  const proseSource = assistant.hidden
    ? ''
    : stripAgentToolTags(stripStreamingToolTail(rawContent))
  const isBuildAgent = assistant.mode === 'build'

  const completedTools: ToolRowItem[] = toolMessages
    .map((m) => (m.step ? stepToToolRow(m.step, m.id) : null))
    .filter((t): t is ToolRowItem => t != null)

  const runningTools: ToolRowItem[] = streamingPreviews.map((p, i) => ({
    key: `stream-${i}`,
    tool: p.tool,
    label: p.label,
    target: p.target,
    status: 'running' as const,
    preview: p.preview,
  }))

  const buildFinalOnly =
    isBuildAgent && /^[✓⚠️]/.test(proseSource.trim())
  const isBuildLiveTrace = isBuildAgent && isBuildLiveTraceContent(proseSource)
  const isTextOnlyBuildTurn =
    isBuildAgent &&
    completedTools.length === 0 &&
    runningTools.length === 0 &&
    streamingPreviews.length === 0 &&
    (isBuildLiveTrace || looksLikeProseOnlyAssistant(stripAgentToolTags(stripStreamingToolTail(rawContent)), true))
  const proseForUi =
    isBuildAgent && !buildFinalOnly && !isBuildLiveTrace && !isTextOnlyBuildTurn ? '' : proseSource
  const visibleContent = useTypewriter(
    proseForUi,
    streaming && !labVariant && (!isBuildAgent || isTextOnlyBuildTurn || isBuildLiveTrace),
  )

  const allTools = [...completedTools, ...runningTools]
  const pendingCount = completedTools.filter((t) => t.status === 'pending').length
  const hasRunning = streaming && runningTools.length > 0
  const hasPending = pendingCount > 0

  useEffect(() => {
    if (!streaming && allTools.length > 0) setToolsOpen(false)
  }, [streaming, allTools.length])

  function openTarget(path?: string) {
    if (!path) return
    if (/^https?:\/\//i.test(path)) {
      void window.februus?.shell?.openExternal(path)
      return
    }
    const flat = flattenTreePaths(project.tree)
    const abs = resolveEditPath(path, project.root, openTabs, flat) ?? path
    void openFile(abs, basename(abs))
  }

  const planFromTools = parseTasksFromToolMessages(toolMessages)
  const planTitle = planFromTools
    ? planFromTools.path.replace(/^.*\.februus[/\\]specs[/\\]/, '').replace(/[/\\]tasks\.md$/i, '')
    : 'Plan'

  const showPlanningNudge =
    !labVariant &&
    streaming &&
    !isBuildAgent &&
    allTools.length === 0 &&
    runningTools.length === 0 &&
    !planFromTools?.tasks?.length &&
    (assistant.hidden || looksLikeProseOnlyAssistant(stripAgentToolTags(stripStreamingToolTail(rawContent)), true))

  const showLabThinking =
    labVariant &&
    streaming &&
    !visibleContent &&
    !rawContent.trim() &&
    allTools.length === 0 &&
    runningTools.length === 0

  const showExecutingNudge =
    streaming &&
    !isBuildAgent &&
    allTools.length > 0 &&
    !visibleContent &&
    runningTools.length === 0 &&
    (planFromTools?.tasks?.length ?? 0) > 0

  const showBuildThinking =
    streaming &&
    isBuildAgent &&
    !visibleContent &&
    allTools.length === 0 &&
    runningTools.length === 0

  const showWorking =
    streaming &&
    !isBuildAgent &&
    !labVariant &&
    !visibleContent &&
    allTools.length === 0 &&
    !showPlanningNudge &&
    !showExecutingNudge

  const markdownContent = isTextOnlyBuildTurn
    ? enhanceChatMarkdown(visibleContent)
    : visibleContent

  return (
    <div className="agent-turn animate-fade-in">
      {toolMessages
        .filter((m) => m.step?.kind === 'note')
        .map((m) => (
          <AgentStepCard
            key={m.id}
            step={m.step!}
            conversationId={conversationId}
            messageId={m.id}
          />
        ))}
      {hasPending && streaming && (
        <div className="agent-status-nudge border border-amber-500/40 bg-amber-500/10 mb-2">
          <span className="agent-status-icon">✋</span>
          {tr('Подтвердите изменения файлов (кнопка ✓) — агент ждёт')}
        </div>
      )}
      {planFromTools && planFromTools.tasks.length > 0 && (
        <SpecProgress title={`Plan: ${planTitle}`} tasks={planFromTools.tasks} />
      )}
      {allTools.length > 0 && (
        <div className="agent-think-wrap">
          <button
            type="button"
            className={`agent-think-toggle${toolsOpen ? ' open' : ''}${streaming ? '' : ' done'}`}
            onClick={() => setToolsOpen((o) => !o)}
          >
            {hasPending ? (
              <>
                <span className="shrink-0 w-2 h-2 rounded-full bg-amber-400/90" />
                {`Review · ${pendingCount} file${pendingCount !== 1 ? 's' : ''}`}
              </>
            ) : hasRunning ? (
              <>
                <Loader2 size={11} className="animate-spin shrink-0" />
                {`Working · ${allTools.length} step${allTools.length !== 1 ? 's' : ''}`}
              </>
            ) : (
              <>
                <Check size={11} className="shrink-0 text-emerald-400" />
                {`Done · ${allTools.length} step${allTools.length !== 1 ? 's' : ''}`}
              </>
            )}
            <ChevronDown size={10} className={`agent-tchev${toolsOpen ? ' open' : ''}`} />
          </button>
          {hasPending && (
            <div className="agent-review-hint text-[11px] text-amber-200/80 px-2 pb-1">
              {tr('Подтвердите изменения — агент продолжит после «Применить»')}
            </div>
          )}
          {toolsOpen && (
            <div className="agent-tools-list">
              {allTools.map((tl, idx) => (
                <ToolRow
                  key={tl.key}
                  item={tl}
                  idx={idx}
                  streaming={streaming}
                  conversationId={conversationId}
                  onOpen={() => openTarget(tl.target)}
                />
              ))}
            </div>
          )}
        </div>
      )}

          {markdownContent && (
        <div
          className={`prose-chat agent-prose${isTextOnlyBuildTurn && !isBuildLiveTrace ? ' chat-reply' : ''}${isBuildLiveTrace ? ' font-mono text-[11.5px] leading-relaxed text-fg-muted whitespace-pre-wrap px-1 py-1' : ''}`}
        >
          {isBuildLiveTrace ? (
            <>
              {visibleContent}
              {streaming && <span className="agent-scursor" />}
            </>
          ) : (
            <>
              <Markdown
                content={markdownContent}
                messageId={assistant.id}
                conversationId={conversationId}
                streaming={streaming}
                mode={assistant.mode}
              />
              {streaming && <span className="agent-scursor" />}
            </>
          )}
        </div>
      )}

      {showBuildThinking && (
        <div className="agent-status-nudge">
          <Loader2 size={12} className="animate-spin shrink-0 text-fg-muted" />
          {tr('Gemma 4 / Ollama: генерирую tool call… (локально 30–180 с)')}
        </div>
      )}

      {showExecutingNudge && (
        <div className="agent-status-nudge">
          <Loader2 size={12} className="animate-spin shrink-0 text-fg-muted" />
          {tr('План готов — выполняю задачу 1…')}
        </div>
      )}

      {showPlanningNudge && (
        <div className="agent-status-nudge">
          <span className="agent-status-icon">📋</span>
          {tr('Составляю план задач…')}
        </div>
      )}

      {showLabThinking && (
        <div className="agent-status-nudge">
          <Loader2 size={12} className="animate-spin shrink-0 text-fg-muted" />
          {tr('Думаю…')}
        </div>
      )}

      {showWorking && (
        <div className="agent-reasoning">
          {tr('Подключаюсь к модели…')}
          <span className="agent-scursor" />
        </div>
      )}
    </div>
  )
})

/** Group flat message list into user bubbles and agent turns (build mode). */
export type ChatTurnItem =
  | { kind: 'user'; message: ChatMessage }
  | { kind: 'agent'; assistant: ChatMessage; tools: ChatMessage[]; turnKey: string }

export function groupMessagesIntoTurns(messages: ChatMessage[]): ChatTurnItem[] {
  const items: ChatTurnItem[] = []
  let i = 0
  while (i < messages.length) {
    const m = messages[i]
    if (m.role === 'system') {
      i++
      continue
    }
    if (m.role === 'user') {
      if (!m.hidden) items.push({ kind: 'user', message: m })
      i++
      continue
    }

    // Tool messages before assistant (e.g. auto-seeded tasks.md plan)
    if (m.role === 'tool') {
      const leadingTools: ChatMessage[] = []
      while (i < messages.length && messages[i].role === 'tool') {
        const cur = messages[i]
        if (!cur.hidden && cur.step) leadingTools.push(cur)
        i++
      }
      if (i < messages.length && messages[i].role === 'assistant') {
        const assistants: ChatMessage[] = [messages[i]]
        i++
        const tools = [...leadingTools]
        while (i < messages.length && (messages[i].role === 'tool' || messages[i].role === 'assistant')) {
          const cur = messages[i]
          if (cur.role === 'tool') {
            if (!cur.hidden && cur.step) tools.push(cur)
            i++
          } else {
            assistants.push(cur)
            i++
          }
        }
        const visible =
          [...assistants].reverse().find((a) => !a.hidden && stripAgentToolTags(a.content ?? '').trim()) ??
          [...assistants].reverse().find((a) => !a.hidden) ??
          assistants[assistants.length - 1]
        const visibleText = stripAgentToolTags(visible.content ?? '').trim()
        if (!visibleText && tools.length === 0 && visible.hidden) continue
        items.push({ kind: 'agent', assistant: visible, tools, turnKey: assistants[0].id })
        continue
      }
      if (leadingTools.length > 0) {
        items.push({
          kind: 'agent',
          assistant: {
            id: `tools-${leadingTools[0].id}`,
            role: 'assistant',
            content: '',
            createdAt: leadingTools[0].createdAt,
          },
          tools: leadingTools,
          turnKey: leadingTools[0].id,
        })
      }
      continue
    }

    if (m.role === 'assistant') {
      const assistants: ChatMessage[] = [m]
      const tools: ChatMessage[] = []
      i++
      while (i < messages.length && (messages[i].role === 'tool' || messages[i].role === 'assistant')) {
        const cur = messages[i]
        if (cur.role === 'tool') {
          if (!cur.hidden && cur.step) tools.push(cur)
          i++
        } else {
          assistants.push(cur)
          i++
        }
      }
      const visible =
        [...assistants].reverse().find((a) => !a.hidden && stripAgentToolTags(a.content ?? '').trim()) ??
        [...assistants].reverse().find((a) => !a.hidden) ??
        assistants[assistants.length - 1]
      const visibleText = stripAgentToolTags(visible.content ?? '').trim()
      if (!visibleText && tools.length === 0 && visible.hidden) continue
      items.push({ kind: 'agent', assistant: visible, tools, turnKey: assistants[0].id })
      continue
    }
    i++
  }
  return items
}
