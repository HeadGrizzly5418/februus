import type { AgentMode, ChatMessage, ProviderConfig } from './types'
import type { ToolContext } from './agentTools'
import type { PentestLabMode } from './lib/pentest/pentestLabMode'

export interface AgentLoopOptions {
  conversationId: string
  userMessage: ChatMessage
  provider: ProviderConfig
  ctx: ToolContext
  signal: AbortSignal
  onError: (msg: string) => void
  /** Live status for ChatPane spinner (null = clear). */
  onProgress?: (hint: string | null) => void
  mode?: AgentMode
  /** External-target Pentest Lab session (not project audit). */
  pentestLab?: boolean
  /** Lab workspace directory for reports/artifacts. */
  pentestLabDir?: string
  /** Chat = text only. run = tools + terminal. */
  pentestLabMode?: PentestLabMode
}

/** Februus agent session (Build + Plan). */
export async function runAgentLoop(opts: AgentLoopOptions): Promise<void> {
  const { runAiSession } = await import('./session/runAiSession')
  return runAiSession(opts)
}
