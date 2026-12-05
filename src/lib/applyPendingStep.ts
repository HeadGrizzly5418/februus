import { resolveEditPath, flattenTreePaths } from '../codeBlocks'
import type { AgentStep } from '../types'
import { useStore } from '../store'

type MutationStep = Extract<AgentStep, { kind: 'edit' | 'create' | 'delete' }>

/** Apply a pending create/edit/delete after user confirmation (Cursor/Kiro-style). */
export async function applyPendingStep(
  conversationId: string,
  messageId: string,
  step: MutationStep,
): Promise<{ ok: boolean; error?: string }> {
  const { project, openTabs, updateMessage, addCheckpoint, openFile, refreshTree } =
    useStore.getState()
  const flat = flattenTreePaths(project.tree)
  const abs = resolveEditPath(step.path, project.root, openTabs, flat) ?? step.path

  if (step.kind === 'delete') {
    const r = await window.februus.deleteFile(abs)
    if (!r.ok) {
      updateMessage(conversationId, messageId, {
        step: { ...step, status: 'error', error: r.error } as MutationStep,
      })
      return { ok: false, error: r.error }
    }
  } else {
    const after = step.kind === 'edit' ? step.after : step.content
    const r = await window.februus.writeFile(abs, after)
    if (!r.ok) {
      updateMessage(conversationId, messageId, {
        step: { ...step, status: 'error', error: r.error } as MutationStep,
      })
      return { ok: false, error: r.error }
    }
    const tab = useStore.getState().openTabs.find((t) => t.path === abs)
    if (tab) {
      useStore.setState((s) => ({
        openTabs: s.openTabs.map((t) =>
          t.path === abs ? { ...t, content: after, originalContent: after, dirty: false } : t,
        ),
      }))
    } else {
      await openFile(abs, abs.split(/[\\/]/).pop() ?? abs)
    }
  }

  updateMessage(conversationId, messageId, {
    step: { ...step, status: 'accepted' } as MutationStep,
  })
  const before = 'before' in step ? step.before : null
  addCheckpoint(conversationId, {
    id: crypto.randomUUID(),
    messageId,
    conversationId,
    createdAt: Date.now(),
    label: step.kind === 'delete' ? `delete ${step.path}` : step.path,
    files: [{ path: abs, before }],
  })
  await refreshTree()
  return { ok: true }
}

export function rejectPendingStep(
  conversationId: string,
  messageId: string,
  step: MutationStep,
): void {
  useStore.getState().updateMessage(conversationId, messageId, {
    step: { ...step, status: 'rejected' } as MutationStep,
  })
}
