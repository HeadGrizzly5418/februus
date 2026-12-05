import type { ChatMessage } from '../types'

export const MAX_RECOVERY_PASSES = 2
export const MAX_RECOVERY_ROUNDS = 25

export const RECOVERY_CONTINUE_NUDGE =
  'Сессия прервалась (обрыв стрима или лимит провайдера). Продолжи с того места: ' +
  'если правки уже внесены — run_command для проверки и finish_task; ' +
  'если нет — str_replace/write_file минимальный фикс, затем finish_task. ' +
  'Не начинай заново с list_files.'

export const EXPLORATION_STALL_NUDGE =
  'Слишком много read/list без правок. Следующий tool ОБЯЗАТЕЛЬНО write_file или str_replace. ' +
  'Если файлы уже исправлены — run_command и finish_task.'

const MUTATE_TOOLS = new Set(['write_file', 'str_replace', 'create', 'edit'])

export function countSessionToolSteps(messages: ChatMessage[], sinceUserIdx = 0): number {
  let n = 0
  for (let i = sinceUserIdx + 1; i < messages.length; i++) {
    if (messages[i].role === 'tool') n++
  }
  return n
}

export function sessionHadFileEdits(messages: ChatMessage[], sinceUserIdx = 0): boolean {
  for (let i = sinceUserIdx + 1; i < messages.length; i++) {
    const m = messages[i]
    if (m.role !== 'tool') continue
    const step = m.step
    if (step?.kind === 'create' || step?.kind === 'edit') return true
    if (m.toolName && MUTATE_TOOLS.has(m.toolName)) return true
  }
  return false
}

export function lastUserMessageIndex(messages: ChatMessage[]): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user' && !messages[i].hidden) return i
  }
  return -1
}

export interface RecoveryGateInput {
  finished: boolean
  casualChat: boolean
  aborted: boolean
  finishReason: string
  toolSteps: number
  hadEdits: boolean
  recoveryPasses: number
}

/** Cursor keeps going after stream hiccups — Februus should retry a bounded recovery loop. */
export function shouldAttemptAgentRecovery(input: RecoveryGateInput): boolean {
  if (input.finished || input.casualChat || input.aborted) return false
  if (input.recoveryPasses >= MAX_RECOVERY_PASSES) return false
  if (input.finishReason === 'tool-calls') return true
  if (input.finishReason === 'error' && input.toolSteps >= 1) return true
  if (input.hadEdits && input.toolSteps >= 2) return true
  if (input.toolSteps >= 8) return true
  return false
}

export function detectExplorationStall(
  messages: ChatMessage[],
  sinceUserIdx: number,
  threshold = 12,
): boolean {
  if (sessionHadFileEdits(messages, sinceUserIdx)) return false
  let explore = 0
  for (let i = sinceUserIdx + 1; i < messages.length; i++) {
    const m = messages[i]
    if (m.role !== 'tool') continue
    const name = m.toolName ?? m.step?.kind ?? ''
    if (
      name === 'list_files' ||
      name === 'list' ||
      name === 'read_file' ||
      name === 'read' ||
      name === 'search_workspace' ||
      name === 'search' ||
      name === 'find_files'
    ) {
      explore++
      if (explore >= threshold) return true
    } else if (MUTATE_TOOLS.has(String(name)) || m.step?.kind === 'create' || m.step?.kind === 'edit') {
      return false
    }
  }
  return false
}
