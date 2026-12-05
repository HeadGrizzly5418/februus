/**
 * v0.9 — confirmation card для `<skill_save>` / `<skill_update>` тулов и
 * compact summary-view для `<skill_list>` / `<memory_save>` /
 * `<memory_recall>`.
 *
 * Validates: REQ 12.4, 12.6, 13.3, 14.2.
 *
 * SkillSaveCard:
 *   - status === 'pending' → показывает meta (name, category, tags,
 *     description) + markdown-preview body. Кнопки «Принять» / «Отклонить»
 *     меняют step.status на 'accepted' / 'rejected' через
 *     `useStore.updateMessage`. Сами IPC-операции (writeSkill,
 *     skillsLibrary.rebuild) выполняет executeTool после accept; здесь
 *     мы только обновляем state.
 *   - status === 'accepted'/'rejected'/'error' → компактный summary без
 *     кнопок.
 *
 * SkillUpdateCard:
 *   - аналогично, но preview показывает diff `oldBody` vs `newBody` через
 *     наивный side-by-side рендер (без существующего DiffViewer, чтобы
 *     не таскать сюда heavy компонент).
 *
 * MemorySaveCard / MemoryRecallCard / SkillListCard — read-only summary
 * (нет confirmation flow, REQ 5.7, 6.5, 14.5).
 */

import { useState } from 'react'
import {
  Check,
  X,
  Brain,
  BookMarked,
  ChevronRight,
  ChevronDown,
  AlertCircle,
  Sparkles,
  ListChecks,
} from 'lucide-react'
import type { AgentStep } from '../types'
import { useStore } from '../store'

// ---------------------------------------------------------------------------
// Skill_Save confirmation card (REQ 12.4)
// ---------------------------------------------------------------------------

export function SkillSaveCard({
  step,
  conversationId,
  messageId,
}: {
  step: Extract<AgentStep, { kind: 'skill_save' }>
  conversationId: string
  messageId: string
}) {
  const updateMessage = useStore((s) => s.updateMessage)
  const [open, setOpen] = useState(false)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function accept() {
    setWorking(true)
    setError(null)
    // Меняем status — agentLoop.waitForConfirmation увидит изменение и
    // продолжит. Сама запись на диск выполняется в applyStep handler-е
    // (см. agentLoop.ts), не здесь.
    updateMessage(conversationId, messageId, {
      step: { ...step, status: 'accepted' },
    })
    setWorking(false)
  }

  function reject() {
    setError(null)
    updateMessage(conversationId, messageId, {
      step: { ...step, status: 'rejected' },
    })
  }

  const tags = step.meta.tags.join(', ')

  return (
    <div className="my-2 rounded-md border border-border-subtle bg-bg overflow-hidden">
      <div className="flex items-center gap-2 px-2.5 py-1.5">
        <button
          onClick={() => setOpen((v) => !v)}
          className="text-fg-subtle hover:text-fg p-0.5"
        >
          {open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
        </button>
        <Sparkles size={12} className="text-purple-400" />
        <div className="text-[12px] flex-1 min-w-0 truncate">
          <span className="text-fg-muted">Сохранить skill:</span>{' '}
          <span className="font-mono text-fg">
            {step.meta.category}/{step.meta.name}
          </span>
        </div>
        {step.status === 'pending' && (
          <>
            <button
              onClick={reject}
              disabled={working}
              className="inline-flex items-center gap-1 text-[10.5px] px-1.5 py-0.5 rounded text-fg-muted hover:text-fg hover:bg-bg-subtle disabled:opacity-40"
            >
              <X size={10} /> Отклонить
            </button>
            <button
              onClick={accept}
              disabled={working}
              className="inline-flex items-center gap-1 text-[10.5px] px-1.5 py-0.5 rounded bg-accent hover:bg-accent-hover text-white disabled:opacity-40"
            >
              <Check size={10} /> Принять
            </button>
          </>
        )}
        {step.status === 'accepted' && (
          <span className="inline-flex items-center gap-1 text-[10.5px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
            <Check size={10} /> Сохранено
          </span>
        )}
        {step.status === 'rejected' && (
          <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-bg-subtle text-fg-subtle">
            Отклонено
          </span>
        )}
        {step.status === 'error' && (
          <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/30">
            Ошибка
          </span>
        )}
      </div>
      {error && (
        <div className="flex items-start gap-2 px-2.5 py-1.5 border-t border-amber-500/20 bg-amber-500/5 text-[11px] text-amber-200/90">
          <AlertCircle size={11} className="mt-0.5 shrink-0" />
          {error}
        </div>
      )}
      {step.error && step.status === 'error' && (
        <div className="flex items-start gap-2 px-2.5 py-1.5 border-t border-red-500/20 bg-red-500/5 text-[11px] text-red-200/90">
          <AlertCircle size={11} className="mt-0.5 shrink-0" />
          {step.error}
        </div>
      )}
      {open && (
        <div className="border-t border-border-subtle bg-bg-elevated/40 px-3 py-2 space-y-2">
          <div className="text-[11.5px] text-fg-muted space-y-0.5">
            <div>
              <span className="text-fg-subtle">tags:</span>{' '}
              <span className="font-mono text-fg">{tags || '—'}</span>
            </div>
            <div>
              <span className="text-fg-subtle">description:</span>{' '}
              <span className="text-fg">{step.meta.description || '—'}</span>
            </div>
          </div>
          <pre className="!m-0 !rounded-none !border-0 max-h-[260px] overflow-auto text-[11.5px]">
            <code>{step.preview}</code>
          </pre>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Skill_Update confirmation card (REQ 13.3)
// ---------------------------------------------------------------------------

export function SkillUpdateCard({
  step,
  conversationId,
  messageId,
}: {
  step: Extract<AgentStep, { kind: 'skill_update' }>
  conversationId: string
  messageId: string
}) {
  const updateMessage = useStore((s) => s.updateMessage)
  const [open, setOpen] = useState(false)

  function accept() {
    updateMessage(conversationId, messageId, {
      step: { ...step, status: 'accepted' },
    })
  }
  function reject() {
    updateMessage(conversationId, messageId, {
      step: { ...step, status: 'rejected' },
    })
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
        <Sparkles size={12} className="text-amber-400" />
        <div className="text-[12px] flex-1 min-w-0 truncate">
          <span className="text-fg-muted">Обновить skill:</span>{' '}
          <span className="font-mono text-fg">
            {step.category}/{step.name}
          </span>
        </div>
        {step.status === 'pending' && (
          <>
            <button
              onClick={reject}
              className="inline-flex items-center gap-1 text-[10.5px] px-1.5 py-0.5 rounded text-fg-muted hover:text-fg hover:bg-bg-subtle"
            >
              <X size={10} /> Отклонить
            </button>
            <button
              onClick={accept}
              className="inline-flex items-center gap-1 text-[10.5px] px-1.5 py-0.5 rounded bg-accent hover:bg-accent-hover text-white"
            >
              <Check size={10} /> Принять
            </button>
          </>
        )}
        {step.status === 'accepted' && (
          <span className="inline-flex items-center gap-1 text-[10.5px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
            <Check size={10} /> Обновлено
          </span>
        )}
        {step.status === 'rejected' && (
          <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-bg-subtle text-fg-subtle">
            Отклонено
          </span>
        )}
        {step.status === 'error' && (
          <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/30">
            Ошибка
          </span>
        )}
      </div>
      {step.error && step.status === 'error' && (
        <div className="flex items-start gap-2 px-2.5 py-1.5 border-t border-red-500/20 bg-red-500/5 text-[11px] text-red-200/90">
          <AlertCircle size={11} className="mt-0.5 shrink-0" />
          {step.error}
        </div>
      )}
      {open && (
        <div className="grid grid-cols-2 border-t border-border-subtle bg-bg-elevated/40">
          <div className="border-r border-border-subtle">
            <div className="px-2 py-1 text-[10.5px] text-fg-subtle bg-bg-subtle/50 border-b border-border-subtle">
              старый body
            </div>
            <pre className="!m-0 !rounded-none !border-0 max-h-[260px] overflow-auto text-[11.5px]">
              <code>{step.oldBody}</code>
            </pre>
          </div>
          <div>
            <div className="px-2 py-1 text-[10.5px] text-fg-subtle bg-bg-subtle/50 border-b border-border-subtle">
              новый body
            </div>
            <pre className="!m-0 !rounded-none !border-0 max-h-[260px] overflow-auto text-[11.5px]">
              <code>{step.newBody}</code>
            </pre>
          </div>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Read-only summary cards: memory_save / memory_recall / skill_list
// ---------------------------------------------------------------------------

export function MemorySaveCard({
  step,
}: {
  step: Extract<AgentStep, { kind: 'memory_save' }>
}) {
  return (
    <div className="my-2 flex items-start gap-2 px-2.5 py-1.5 rounded-md border border-border-subtle bg-bg-elevated/40 text-[12px] text-fg leading-relaxed">
      <Brain size={12} className="mt-0.5 text-cyan-400 shrink-0" />
      <div className="flex-1 min-w-0">
        <span className="text-fg-muted">memory_save:</span>{' '}
        <span className="font-mono">{step.key}</span>
        <span className="text-fg-subtle"> → {step.file}.md</span>
        {step.status === 'error' && step.error && (
          <div className="text-[11px] text-red-300 mt-0.5">{step.error}</div>
        )}
      </div>
      {step.status === 'done' ? (
        <Check size={12} className="text-emerald-300 shrink-0" />
      ) : (
        <AlertCircle size={12} className="text-red-300 shrink-0" />
      )}
    </div>
  )
}

export function MemoryRecallCard({
  step,
}: {
  step: Extract<AgentStep, { kind: 'memory_recall' }>
}) {
  return (
    <div className="my-2 flex items-start gap-2 px-2.5 py-1.5 rounded-md border border-border-subtle bg-bg-elevated/40 text-[12px] text-fg leading-relaxed">
      <BookMarked size={12} className="mt-0.5 text-cyan-400 shrink-0" />
      <div className="flex-1 min-w-0">
        <span className="text-fg-muted">memory_recall:</span>{' '}
        <span className="font-mono">{step.key}</span>
        <span className="text-fg-subtle">
          {step.found ? ' — найдено' : ' — нет такой записи'}
        </span>
      </div>
    </div>
  )
}

export function SkillListCard({
  step,
}: {
  step: Extract<AgentStep, { kind: 'skill_list' }>
}) {
  const [open, setOpen] = useState(false)
  const items = step.items ?? []
  return (
    <div className="my-2 rounded-md border border-border-subtle bg-bg overflow-hidden">
      <div className="flex items-center gap-2 px-2.5 py-1.5">
        <button
          onClick={() => setOpen((v) => !v)}
          className="text-fg-subtle hover:text-fg p-0.5"
        >
          {open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
        </button>
        <ListChecks size={12} className="text-purple-400" />
        <div className="text-[12px] flex-1 min-w-0 truncate">
          <span className="text-fg-muted">skill_list:</span>{' '}
          <span className="text-fg">{items.length} skills</span>
        </div>
      </div>
      {open && (
        <div className="border-t border-border-subtle bg-bg-elevated/40 px-2.5 py-1.5">
          {items.length === 0 ? (
            <div className="text-[11.5px] text-fg-muted">
              Skills не найдены.
            </div>
          ) : (
            <div className="space-y-0.5 max-h-44 overflow-auto text-[11.5px]">
              {items.map((it) => (
                <div key={`${it.category}/${it.name}`} className="font-mono">
                  <span className="text-fg-subtle">{it.category}/</span>
                  <span className="text-fg">{it.name}</span>
                  <span className="text-fg-muted"> — {it.description}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
