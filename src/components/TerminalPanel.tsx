/**
 * TerminalPanel — встроенный терминал в нижней части экрана.
 *
 * Две вкладки:
 *  - Terminal — live-ввод команд (как обычный терминал)
 *  - History — все команды, которые ИИ-агент выполнил через <shell>
 *
 * Интегрируется с electron/main.ts bridge (term:request/confirm/status).
 */

import { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import { Terminal, X, Trash2, ChevronDown, ChevronUp, History, Clock, CheckCircle2, XCircle, AlertTriangle, Ban } from 'lucide-react'
import { useStore } from '../store'
import { buildTermRequestOpts } from '../lib/terminal/termRequestOpts'
import { cn } from '../utils'
import type { AgentStep } from '../types'

interface TerminalLine {
  id: string
  cmd: string
  output: string
  status: 'running' | 'done' | 'error' | 'timeout' | 'blocked'
  exitCode?: number
  ts: number
}

interface HistoryEntry {
  cmd: string
  output: string
  status: string
  exitCode?: number
  resultMessage?: string
  ts: number
}

type TabId = 'terminal' | 'history'

interface Props {
  open: boolean
  onClose: () => void
}

export function TerminalPanel({ open, onClose }: Props) {
  const projectRoot = useStore((s) => s.project.root)
  const activeConversationId = useStore((s) => s.activeConversationId)
  const conversations = useStore((s) => s.conversations)
  const [tab, setTab] = useState<TabId>('terminal')
  const [input, setInput] = useState('')
  const [lines, setLines] = useState<TerminalLine[]>([])
  const [history, setHistory] = useState<string[]>([])
  const [historyIdx, setHistoryIdx] = useState(-1)
  const [collapsed, setCollapsed] = useState(false)
  const [selectedHistory, setSelectedHistory] = useState<number | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // Auto-scroll to bottom on new output.
  useEffect(() => {
    if (scrollRef.current && tab === 'terminal') {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [lines, tab])

  // Focus input when panel opens.
  useEffect(() => {
    if (open && !collapsed && tab === 'terminal') {
      requestAnimationFrame(() => inputRef.current?.focus())
    }
  }, [open, collapsed, tab])

  // Extract terminal history from conversation messages.
  const terminalHistory = useMemo(() => {
    if (!activeConversationId) return []
    const conv = conversations.find((c) => c.id === activeConversationId)
    if (!conv) return []

    const entries: HistoryEntry[] = []
    for (const msg of conv.messages) {
      if (msg.role !== 'tool' || !msg.step) continue
      const step = msg.step
      if (step.kind !== 'terminal') continue
      const s = step as Extract<AgentStep, { kind: 'terminal' }>
      entries.push({
        cmd: s.command,
        output: s.output || '',
        status: s.status,
        exitCode: s.exitCode,
        resultMessage: s.resultMessage,
        ts: msg.createdAt,
      })
    }
    return entries
  }, [activeConversationId, conversations])

  const addLine = useCallback((line: TerminalLine) => {
    setLines((prev) => [...prev, line])
  }, [])

  const updateLine = useCallback((id: string, patch: Partial<TerminalLine>) => {
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)))
  }, [])

  const runCommand = useCallback(async (cmd: string) => {
    if (!cmd.trim() || !projectRoot || !window.februus?.term) return

    const id = crypto.randomUUID()
    addLine({ id, cmd, output: '', status: 'running', ts: Date.now() })
    setHistory((prev) => [...prev, cmd])
    setHistoryIdx(-1)
    setInput('')

    try {
      const result = await window.februus.term.request(
        cmd.trim(),
        buildTermRequestOpts({ cwd: projectRoot }),
      )
      if (!result.ok) {
        if ('blocked' in result && result.blocked) {
          updateLine(id, { status: 'blocked', output: result.error })
          return
        }
        updateLine(id, { status: 'error', output: result.error })
        return
      }

      // All commands from terminal panel get auto-approved (user explicitly typed them).
      await window.februus.term.confirm(result.id, 'run')

      // Poll until done.
      const entry = await pollTermStatus(result.id, 120_000)
      updateLine(id, {
        status: entry.status === 'done' ? 'done' : entry.status === 'timeout' ? 'timeout' : 'error',
        output: entry.output || '',
        exitCode: entry.exitCode,
      })
    } catch (e) {
      updateLine(id, { status: 'error', output: e instanceof Error ? e.message : String(e) })
    }
  }, [projectRoot, addLine, updateLine])

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      runCommand(input)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (history.length > 0) {
        const next = historyIdx < history.length - 1 ? historyIdx + 1 : historyIdx
        setHistoryIdx(next)
        setInput(history[history.length - 1 - next] ?? '')
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (historyIdx > 0) {
        const next = historyIdx - 1
        setHistoryIdx(next)
        setInput(history[history.length - 1 - next] ?? '')
      } else {
        setHistoryIdx(-1)
        setInput('')
      }
    } else if (e.key === 'l' && e.ctrlKey) {
      e.preventDefault()
      setLines([])
    } else if (e.key === 'Escape') {
      onClose()
    }
  }, [input, history, historyIdx, runCommand, onClose])

  if (!open) return null

  return (
    <div
      className={cn(
        'border-t border-border-subtle bg-[#0b0b0d] flex flex-col',
        collapsed ? 'h-8' : 'h-[260px]',
      )}
    >
      {/* Header */}
      <div className="flex items-center gap-1 h-8 px-2 border-b border-border-subtle shrink-0">
        <Terminal size={13} className="text-fg-subtle ml-1" />
        {/* Tabs */}
        <button
          onClick={() => setTab('terminal')}
          className={cn(
            'px-2 py-1 text-[11px] rounded transition-colors',
            tab === 'terminal'
              ? 'bg-accent/15 text-accent font-medium'
              : 'text-fg-muted hover:text-fg',
          )}
        >
          Terminal
        </button>
        <button
          onClick={() => setTab('history')}
          className={cn(
            'px-2 py-1 text-[11px] rounded transition-colors inline-flex items-center gap-1',
            tab === 'history'
              ? 'bg-accent/15 text-accent font-medium'
              : 'text-fg-muted hover:text-fg',
          )}
        >
          <History size={11} />
          History
          {terminalHistory.length > 0 && (
            <span className="text-[9px] px-1 py-0 rounded-full bg-fg-subtle/20 text-fg-subtle">
              {terminalHistory.length}
            </span>
          )}
        </button>

        <div className="flex-1" />
        <button
          onClick={() => setCollapsed((v) => !v)}
          className="p-1 text-fg-subtle hover:text-fg transition-colors"
          title={collapsed ? 'Развернуть' : 'Свернуть'}
        >
          {collapsed ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
        {tab === 'terminal' && lines.length > 0 && (
          <button
            onClick={() => setLines([])}
            className="p-1 text-fg-subtle hover:text-fg transition-colors"
            title="Очистить"
          >
            <Trash2 size={13} />
          </button>
        )}
        <button
          onClick={onClose}
          className="p-1 text-fg-subtle hover:text-fg transition-colors"
          title="Закрыть терминал"
        >
          <X size={14} />
        </button>
      </div>

      {/* Content */}
      {!collapsed && (
        <>
          {tab === 'terminal' ? (
            <>
              {/* Live terminal output */}
              <div ref={scrollRef} className="flex-1 overflow-auto px-3 py-2 font-mono text-[12px] leading-relaxed">
                {lines.length === 0 && (
                  <div className="text-fg-muted italic">Введите команду...</div>
                )}
                {lines.map((line) => (
                  <TerminalLineView key={line.id} line={line} />
                ))}
              </div>

              {/* Input */}
              <div className="flex items-center gap-2 px-3 py-1.5 border-t border-border-subtle shrink-0">
                <span className="text-emerald-400 select-none text-[13px]">$</span>
                <input
                  ref={inputRef}
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={projectRoot ? 'Введите команду...' : 'Откройте проект'}
                  disabled={!projectRoot}
                  className="flex-1 bg-transparent text-fg font-mono text-[12px] outline-none placeholder:text-fg-subtle disabled:opacity-40"
                />
              </div>
            </>
          ) : (
            /* History view */
            <div className="flex-1 overflow-auto">
              {terminalHistory.length === 0 ? (
                <div className="px-3 py-4 text-[12px] text-fg-muted italic text-center">
                  История пуста. Команды агента появятся здесь после использования &lt;shell&gt;.
                </div>
              ) : (
                <div className="divide-y divide-border-subtle">
                  {[...terminalHistory].reverse().map((entry, idx) => {
                    const realIdx = terminalHistory.length - 1 - idx
                    const isSelected = selectedHistory === realIdx
                    return (
                      <div
                        key={realIdx}
                        className={cn(
                          'px-3 py-2 cursor-pointer transition-colors',
                          isSelected ? 'bg-accent/10' : 'hover:bg-bg-subtle/50',
                        )}
                        onClick={() => setSelectedHistory(isSelected ? null : realIdx)}
                      >
                        <div className="flex items-center gap-2">
                          <StatusIcon status={entry.status} />
                          <span className="font-mono text-[12px] text-fg truncate flex-1">
                            {entry.cmd}
                          </span>
                          <span className="text-[10px] text-fg-subtle shrink-0">
                            {formatTime(entry.ts)}
                          </span>
                          {entry.exitCode !== undefined && (
                            <span className={cn(
                              'text-[10px] px-1 py-0 rounded',
                              entry.exitCode === 0
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-red-500/15 text-red-300',
                            )}>
                              {entry.exitCode}
                            </span>
                          )}
                        </div>
                        {isSelected && entry.output && (
                          <pre className="mt-2 text-[11px] text-fg-muted whitespace-pre-wrap break-all max-h-[150px] overflow-auto bg-bg-subtle/30 rounded p-2 font-mono">
                            {entry.output}
                          </pre>
                        )}
                        {isSelected && entry.resultMessage && (
                          <div className="mt-1 text-[10px] text-amber-300/80">
                            {entry.resultMessage}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function TerminalLineView({ line }: { line: TerminalLine }) {
  return (
    <div className="mb-2">
      <div className="flex items-center gap-2">
        <span className="text-emerald-400 select-none">$</span>
        <span className="text-fg">{line.cmd}</span>
        {line.status === 'running' && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300 border border-blue-500/30">
            running
          </span>
        )}
        {line.status === 'done' && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
            ✓ {line.exitCode ?? 0}
          </span>
        )}
        {line.status === 'error' && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/30">
            ✗ {line.exitCode ?? '?'}
          </span>
        )}
        {line.status === 'blocked' && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/30">
            blocked
          </span>
        )}
        {line.status === 'timeout' && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
            timeout
          </span>
        )}
      </div>
      {line.output && (
        <pre className="mt-1 text-fg-muted whitespace-pre-wrap break-all max-h-[120px] overflow-auto">
          {line.output}
        </pre>
      )}
    </div>
  )
}

function StatusIcon({ status }: { status: string }) {
  switch (status) {
    case 'done':
      return <CheckCircle2 size={13} className="text-emerald-400 shrink-0" />
    case 'error':
      return <XCircle size={13} className="text-red-400 shrink-0" />
    case 'blocked':
      return <Ban size={13} className="text-red-400 shrink-0" />
    case 'timeout':
      return <Clock size={13} className="text-amber-400 shrink-0" />
    case 'awaiting_confirmation':
    case 'running':
      return <AlertTriangle size={13} className="text-blue-400 shrink-0" />
    default:
      return <Terminal size={13} className="text-fg-subtle shrink-0" />
  }
}

function formatTime(ts: number): string {
  const d = new Date(ts)
  return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

async function pollTermStatus(id: string, timeoutMs: number): Promise<any> {
  if (!window.februus?.term) return { status: 'error', output: '', exitCode: undefined }
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await window.februus.term.status(id)
      if (res.ok) {
        const st = res.entry.status
        if (st === 'done' || st === 'error' || st === 'timeout' || st === 'user_cancelled') {
          return res.entry
        }
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 200))
  }
  return { status: 'timeout', output: '', exitCode: undefined }
}
