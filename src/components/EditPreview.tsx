import { useMemo, useState, useRef } from 'react'
import { Check, X, FileEdit, FilePlus2, ChevronRight, ChevronDown, Loader2, AlertCircle, Pencil } from 'lucide-react'
import { useStore } from '../store'
import { resolveEditPath, flattenTreePaths } from '../codeBlocks'
import { cn, relativePath } from '../utils'

interface Props {
  rawPath: string
  language: string
  content: string
  /** ID of the assistant message this edit came from. */
  messageId: string
  /** ID of the conversation. */
  conversationId: string
  /** When true, hide Apply button — stream not finished yet. */
  streaming?: boolean
}

type Status = 'idle' | 'applying' | 'applied' | 'rejected' | 'error'

export function EditPreview({ rawPath, language, content, messageId, conversationId, streaming }: Props) {
  const project = useStore((s) => s.project)
  const openTabs = useStore((s) => s.openTabs)
  const openFile = useStore((s) => s.openFile)
  const refreshTree = useStore((s) => s.refreshTree)
  const addCheckpoint = useStore((s) => s.addCheckpoint)
  const conversations = useStore((s) => s.conversations)
  const [status, setStatus] = useState<Status>('idle')
  const [expanded, setExpanded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Allow user to rename the file before applying
  const [customPath, setCustomPath] = useState<string | null>(null)
  const [editingPath, setEditingPath] = useState(false)
  const pathInputRef = useRef<HTMLInputElement>(null)

  const flat = useMemo(() => flattenTreePaths(project.tree), [project.tree])

  // Use customPath if user renamed, otherwise use rawPath
  const effectivePath = customPath ?? rawPath

  const resolved = useMemo(
    () => resolveEditPath(effectivePath, project.root, openTabs, flat),
    [effectivePath, project.root, openTabs, flat],
  )

  // Determine if this looks like a new file
  const exists = useMemo(() => {
    if (!resolved) return false
    if (openTabs.find((t) => t.path === resolved)) return true
    return flat.includes(resolved)
  }, [resolved, openTabs, flat])

  // Already applied?
  const conv = conversations.find((c) => c.id === conversationId)
  const existingCheckpoint = conv?.checkpoints?.find(
    (cp) => cp.messageId === messageId && cp.files.some((f) => f.path === resolved),
  )

  const isApplied = !!existingCheckpoint || status === 'applied'

  async function apply() {
    if (!resolved) {
      setError('Откройте корень проекта чтобы сохранить файл.')
      setStatus('error')
      return
    }
    setStatus('applying')
    setError(null)
    try {
      let before: string | null = null
      const tab = openTabs.find((t) => t.path === resolved)
      if (tab) {
        before = tab.originalContent ?? tab.content
      } else {
        const r = await window.februus.readFile(resolved)
        before = r.ok ? r.content ?? '' : null
      }

      const w = await window.februus.writeFile(resolved, content)
      if (!w.ok) {
        setError(w.error ?? 'Не удалось записать файл')
        setStatus('error')
        return
      }

      addCheckpoint(conversationId, {
        id: crypto.randomUUID(),
        messageId,
        conversationId,
        createdAt: Date.now(),
        label: effectivePath,
        files: [{ path: resolved, before }],
      })

      await openFile(resolved, resolved.split(/[\\/]/).pop() ?? resolved)
      useStore.setState((s) => ({
        openTabs: s.openTabs.map((t) =>
          t.path === resolved ? { ...t, content, originalContent: content, dirty: false } : t,
        ),
      }))

      if (!exists) await refreshTree()
      setStatus('applied')
    } catch (e: any) {
      setError(e?.message ?? 'Ошибка')
      setStatus('error')
    }
  }

  const fileLabel = resolved ? relativePath(project.root, resolved) : effectivePath
  const lines = content.split('\n').length

  return (
    <div className="my-2 rounded-lg border border-border-subtle bg-[#0f0f12] overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-2 px-2.5 py-1.5 bg-bg-subtle/60 border-b border-border-subtle">
        <button
          onClick={() => setExpanded((v) => !v)}
          className="text-fg-subtle hover:text-fg p-0.5 shrink-0"
          title={expanded ? 'Свернуть' : 'Развернуть'}
        >
          {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        </button>

        {exists ? (
          <FileEdit size={12} className="text-amber-300 shrink-0" />
        ) : (
          <FilePlus2 size={12} className="text-emerald-400 shrink-0" />
        )}

        {/* Editable filename */}
        {editingPath ? (
          <input
            ref={pathInputRef}
            defaultValue={effectivePath}
            className="font-mono text-[11.5px] bg-bg-elevated border border-accent/50 rounded px-1.5 py-0.5 text-fg flex-1 min-w-0 outline-none"
            onBlur={(e) => {
              const v = e.target.value.trim()
              if (v) setCustomPath(v)
              setEditingPath(false)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                const v = (e.target as HTMLInputElement).value.trim()
                if (v) setCustomPath(v)
                setEditingPath(false)
              }
              if (e.key === 'Escape') setEditingPath(false)
            }}
            autoFocus
          />
        ) : (
          <button
            className="font-mono text-[11.5px] text-fg truncate flex-1 text-left hover:text-accent transition-colors min-w-0"
            title="Нажми чтобы изменить имя файла"
            onClick={() => {
              setEditingPath(true)
              setTimeout(() => pathInputRef.current?.select(), 10)
            }}
          >
            {fileLabel}
          </button>
        )}

        {/* Rename hint */}
        {!editingPath && !isApplied && status !== 'applying' && !streaming && (
          <button
            onClick={() => setEditingPath(true)}
            className="text-fg-subtle hover:text-fg p-0.5 shrink-0"
            title="Изменить имя файла"
          >
            <Pencil size={10} />
          </button>
        )}

        <span className="text-[10px] text-fg-subtle whitespace-nowrap shrink-0">
          {language || 'text'} · {lines} стр.
        </span>

        {/* Streaming indicator */}
        {streaming && (
          <span className="inline-flex items-center gap-1 text-[11px] text-fg-muted shrink-0">
            <Loader2 size={11} className="animate-spin" /> Пишет…
          </span>
        )}

        {!streaming && !isApplied && status !== 'applying' && (
          <>
            <button
              onClick={() => setStatus('rejected')}
              className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded text-fg-muted hover:text-fg hover:bg-bg-subtle shrink-0"
            >
              <X size={11} />
              Отклонить
            </button>
            <button
              onClick={apply}
              disabled={!project.root}
              title={!project.root ? 'Откройте папку проекта (кнопка слева)' : `Сохранить как ${fileLabel}`}
              className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-accent hover:bg-accent-hover text-white disabled:opacity-40 shrink-0"
            >
              <Check size={11} />
              Применить
            </button>
          </>
        )}
        {status === 'applying' && (
          <span className="inline-flex items-center gap-1 text-[11px] text-fg-muted shrink-0">
            <Loader2 size={11} className="animate-spin" /> Сохраняю…
          </span>
        )}
        {isApplied && (
          <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shrink-0">
            <Check size={11} /> Сохранено
          </span>
        )}
        {status === 'rejected' && (
          <span className="text-[11px] px-2 py-0.5 rounded bg-bg-subtle text-fg-subtle border border-border-subtle shrink-0">
            Отклонено
          </span>
        )}
      </div>

      {/* No project root warning */}
      {!project.root && !isApplied && (
        <div className="flex items-center gap-2 px-3 py-1.5 bg-amber-500/5 border-b border-amber-500/20 text-[11px] text-amber-200/80">
          <AlertCircle size={11} className="shrink-0" />
          Откройте папку проекта (иконка папки слева) чтобы сохранить файл.
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="flex items-start gap-2 px-3 py-2 bg-amber-500/5 border-b border-amber-500/20 text-[11.5px] text-amber-200/90">
          <AlertCircle size={12} className="mt-0.5 shrink-0" />
          {error}
        </div>
      )}

      {/* Body */}
      {expanded && (
        <pre className="!m-0 !rounded-none !border-0 max-h-[320px] overflow-auto">
          <code>{content}</code>
        </pre>
      )}
    </div>
  )
}
