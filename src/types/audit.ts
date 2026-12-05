/**
 * Audit_Log event types.
 *
 * Соответствует разделу 8.2 design.md (подсистема Pipeline_View + Audit_Log).
 *
 * Заметки:
 *  - `Role` и `ModelRef` локально продублированы здесь, чтобы `Audit_Codec`
 *    был самодостаточным до появления `src/types/orchestrator.ts` (task 10.1)
 *    и `src/types/router.ts` (task 8.1). Структурная типизация TypeScript
 *    делает их совместимыми с будущими каноническими определениями.
 *  - В `picked: ModelRef | null` сохраняется именно `null`, а не `undefined`
 *    (т.к. дизайн запрещает `null`-значения только для опциональных полей,
 *    но допускает их для полей с явным типом `T | null`).
 */

import type { AgentMode } from '../types'

export type Role = 'classifier' | 'planner' | 'coder' | 'reviewer'

export interface ModelRef {
  provider: string
  model: string
  daily_limit?: number
}

export interface AuditRouteEvent {
  ts: number
  kind: 'route'
  role: Role
  candidates: ModelRef[]
  picked: ModelRef | null
  reason: string
}

export interface AuditToolEvent {
  ts: number
  kind: 'tool'
  tool: string
  argsSummary: string
  outcome: string
  durationMs: number
}

export interface AuditLimitEvent {
  ts: number
  kind: 'limit'
  model: string
  action: 'exhausted' | 'reset' | 'corrupted'
}

export interface AuditPipelineEvent {
  ts: number
  kind: 'pipeline'
  pipelineId: string
  role: Role
  status: 'started' | 'finished' | 'failed'
  error?: string
}

export interface AuditSecurityEvent {
  ts: number
  kind: 'security'
  action: 'redact' | 'block_non_local' | 'block_blacklist'
  detail: string
}

export interface AuditAgentEvent {
  ts: number
  kind: 'agent'
  phase:
    | 'user_send'
    | 'agent_loop_start'
    | 'agent_loop_end'
    | 'tool_start'
    | 'tool_end'
    | 'provider_error'
    | 'note'
  conversationId?: string
  mode?: AgentMode
  providerId?: string
  model?: string
  /** User-visible text or short summaries; secrets get redacted by Audit_Log. */
  message?: string
  tool?: string
  argsSummary?: string
  outcome?: string
  durationMs?: number
  /** Snapshot of runtime toggles for debugging. Keep small. */
  flags?: Record<string, unknown>
}

export type AuditEvent =
  | AuditRouteEvent
  | AuditToolEvent
  | AuditLimitEvent
  | AuditPipelineEvent
  | AuditSecurityEvent
  | AuditAgentEvent

/** Множество допустимых значений `kind` — используется при валидации. */
export const AUDIT_KINDS = ['route', 'tool', 'limit', 'pipeline', 'security', 'agent'] as const
export type AuditKind = (typeof AUDIT_KINDS)[number]
