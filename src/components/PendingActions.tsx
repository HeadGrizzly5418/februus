import { useMemo, useState } from 'react'
import { Check, X, Loader2 } from 'lucide-react'
import { useStore } from '../store'
import type { AgentStep } from '../types'
import { applyPendingStep, rejectPendingStep } from '../lib/applyPendingStep'
import { useTr } from '../lib/i18n'

export function PendingActions({ conversationId }: { conversationId: string }) {
  const conversations = useStore((s) => s.conversations)
  const project = useStore((s) => s.project)
  const [busy, setBusy] = useState(false)
  const tr = useTr()

  const conv = conversations.find((c) => c.id === conversationId)
  const pending = useMemo(() => {
    if (!conv) return []
    return conv.messages.filter(
      (m) =>
        m.role === 'tool' &&
        m.step &&
        (m.step.kind === 'edit' || m.step.kind === 'create' || m.step.kind === 'delete') &&
        (m.step as Extract<AgentStep, { status?: unknown }>).status === 'pending',
    )
  }, [conv])

  if (pending.length === 0) return null

  async function acceptAll() {
    setBusy(true)
    try {
      for (const m of pending) {
        if (!m.step || m.step.kind === 'note') continue
        if (m.step.kind !== 'edit' && m.step.kind !== 'create' && m.step.kind !== 'delete') continue
        await applyPendingStep(conversationId, m.id, m.step)
      }
    } finally {
      setBusy(false)
    }
  }

  function rejectAll() {
    for (const m of pending) {
      if (!m.step) continue
      if (m.step.kind !== 'edit' && m.step.kind !== 'create' && m.step.kind !== 'delete') continue
      rejectPendingStep(conversationId, m.id, m.step)
    }
  }

  return (
    <div className="sticky bottom-0 z-10 -mx-4 px-4 py-2 bg-bg/95 backdrop-blur-sm border-t border-border-subtle flex items-center justify-between gap-2">
      <div className="text-[12px] text-fg-muted">
        {tr('Ожидает подтверждения:')}{' '}
        <span className="text-fg font-medium">{pending.length}</span>
        {!project.root && (
          <span className="text-amber-300/90 ml-1">· {tr('откройте папку проекта')}</span>
        )}
      </div>
      <div className="flex items-center gap-1.5">
        <button
          onClick={rejectAll}
          disabled={busy}
          className="inline-flex items-center gap-1 text-[11.5px] px-2 py-1 rounded text-fg-muted hover:text-fg hover:bg-bg-subtle disabled:opacity-40"
        >
          <X size={11} /> {tr('Отклонить все')}
        </button>
        <button
          onClick={acceptAll}
          disabled={busy || !project.root}
          className="inline-flex items-center gap-1 text-[11.5px] px-2.5 py-1 rounded bg-accent hover:bg-accent-hover text-white disabled:opacity-40"
        >
          {busy ? <Loader2 size={11} className="animate-spin" /> : <Check size={11} />}
          {tr('Принять все')}
        </button>
      </div>
    </div>
  )
}
