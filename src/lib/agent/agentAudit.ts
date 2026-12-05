import type { ProviderConfig, AgentMode } from '../../types'
import { useStore } from '../../store'
import type { AuditAgentEvent } from '../../types/audit'

function now(): number {
  return Date.now()
}

function safeSlice(s: string, max = 4000): string {
  const t = String(s ?? '')
  return t.length > max ? t.slice(0, max) + `…(+${t.length - max})` : t
}

function activeFlagsSnapshot(): Record<string, unknown> {
  const st = useStore.getState()
  return {
    flags: st.flags,
    orchestrator: st.orchestrator,
    autoConfirm: st.autoConfirm,
    autoModel: st.autoModel,
    activeProviderId: st.activeProviderId,
  }
}

export async function auditAgentEvent(e: Omit<AuditAgentEvent, 'ts' | 'kind'>): Promise<void> {
  const event: AuditAgentEvent = { ts: now(), kind: 'agent', ...e }
  try {
    await window.februus?.audit?.append(event)
  } catch {
    // If audit subsystem is unavailable, never break the chat.
  }
}

export async function auditUserSend(args: {
  conversationId: string
  mode: AgentMode
  provider: ProviderConfig
  text: string
}): Promise<void> {
  return auditAgentEvent({
    phase: 'user_send',
    conversationId: args.conversationId,
    mode: args.mode,
    providerId: args.provider.providerId,
    model: args.provider.model,
    message: safeSlice(args.text, 6000),
    flags: activeFlagsSnapshot(),
  })
}

export async function auditAgentLoopStart(args: {
  conversationId: string
  mode: AgentMode
  provider: ProviderConfig
}): Promise<void> {
  return auditAgentEvent({
    phase: 'agent_loop_start',
    conversationId: args.conversationId,
    mode: args.mode,
    providerId: args.provider.providerId,
    model: args.provider.model,
    flags: activeFlagsSnapshot(),
  })
}

export async function auditAgentLoopEnd(args: {
  conversationId: string
  mode: AgentMode
  provider: ProviderConfig
  outcome: string
}): Promise<void> {
  return auditAgentEvent({
    phase: 'agent_loop_end',
    conversationId: args.conversationId,
    mode: args.mode,
    providerId: args.provider.providerId,
    model: args.provider.model,
    outcome: safeSlice(args.outcome, 2000),
  })
}

/** Free-form note (router/model decisions, prompt composition, rounds, preflight…). */
export async function auditNote(args: {
  conversationId?: string
  mode?: AgentMode
  provider?: ProviderConfig
  message: string
  flags?: Record<string, unknown>
}): Promise<void> {
  return auditAgentEvent({
    phase: 'note',
    conversationId: args.conversationId,
    mode: args.mode,
    providerId: args.provider?.providerId,
    model: args.provider?.model,
    message: safeSlice(args.message, 4000),
    flags: args.flags,
  })
}

/** Why this model/provider was chosen (auto-model, Plan-Run switch, manual). */
export async function auditModelDecision(args: {
  conversationId?: string
  mode?: AgentMode
  provider?: ProviderConfig
  reason: string
}): Promise<void> {
  return auditNote({
    conversationId: args.conversationId,
    mode: args.mode,
    provider: args.provider,
    message: `[model] ${args.reason}`,
  })
}

/** Routing decision: agent_loop vs orchestrator and why. */
export async function auditRouting(args: {
  conversationId: string
  mode: AgentMode
  provider: ProviderConfig
  sendPath: string
  detail: string
}): Promise<void> {
  return auditNote({
    conversationId: args.conversationId,
    mode: args.mode,
    provider: args.provider,
    message: `[route] ${args.sendPath} — ${args.detail}`,
    flags: activeFlagsSnapshot(),
  })
}

/** System-prompt composition: which sections were injected and their sizes. */
export async function auditPromptComposition(args: {
  conversationId: string
  mode: AgentMode
  provider: ProviderConfig
  sections: Record<string, string | undefined>
  totalChars: number
  maxRounds: number
  forceTools: boolean
  toolNames: string[]
}): Promise<void> {
  const sizes = Object.entries(args.sections)
    .filter(([, v]) => v && v.trim().length > 0)
    .map(([k, v]) => `${k}=${v!.length}`)
    .join(' ')
  return auditNote({
    conversationId: args.conversationId,
    mode: args.mode,
    provider: args.provider,
    message:
      `[prompt] total=${args.totalChars} maxRounds=${args.maxRounds} ` +
      `forceTools=${args.forceTools} tools=[${args.toolNames.join(',')}] sections{ ${sizes} }`,
  })
}

/** Preflight outcome for the chosen provider. */
export async function auditPreflight(args: {
  conversationId: string
  mode: AgentMode
  provider: ProviderConfig
  ok: boolean
  message?: string
  warning?: string
}): Promise<void> {
  return auditNote({
    conversationId: args.conversationId,
    mode: args.mode,
    provider: args.provider,
    message:
      `[preflight] ok=${args.ok}` +
      (args.warning ? ` warning="${safeSlice(args.warning, 300)}"` : '') +
      (args.message ? ` message="${safeSlice(args.message, 300)}"` : ''),
  })
}

/** Per-round telemetry inside the agent loop. */
export async function auditRound(args: {
  conversationId: string
  mode: AgentMode
  provider: ProviderConfig
  round: number
  maxRounds: number
  phase: 'start' | 'end'
  finishReason?: string
  steps?: number
  toolCallsInRound?: number
}): Promise<void> {
  const tail =
    args.phase === 'end'
      ? ` finishReason=${args.finishReason ?? '?'} steps=${args.steps ?? 0}` +
        (args.toolCallsInRound != null ? ` tools=${args.toolCallsInRound}` : '')
      : ''
  return auditNote({
    conversationId: args.conversationId,
    mode: args.mode,
    provider: args.provider,
    message: `[round:${args.phase}] ${args.round}/${args.maxRounds}${tail}`,
  })
}

/** One-time snapshot of default/active settings (called at app start). */
export async function auditStartupSettings(): Promise<void> {
  return auditNote({
    message: '[startup] active settings snapshot',
    flags: activeFlagsSnapshot(),
  })
}

