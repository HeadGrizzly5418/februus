/**
 * Event_Stream contract — typed envelopes for agent ↔ UI communication.
 *
 * Ported from Sharrowkin's event_stream.py. Every event emitted by the agent
 * is wrapped into an EventEnvelope with:
 *  - v: schema version (currently 1)
 *  - sessionId: owning session
 *  - seq: monotonic 0-based sequence number
 *  - ts: ISO-8601 UTC timestamp
 *  - type: event type discriminator
 *  - payload: strongly-typed payload
 *
 * The schema is the single source of truth shared with the UI.
 */

// ═══════════════════════════════════════════════════════════════════════════
// Schema version
// ═══════════════════════════════════════════════════════════════════════════

export const SCHEMA_VERSION = 1

// ═══════════════════════════════════════════════════════════════════════════
// Canonical enums
// ═══════════════════════════════════════════════════════════════════════════

export type PhaseId = 'observe' | 'recall' | 'reason' | 'stabilize' | 'commit'

export type PhaseStatus = 'pending' | 'running' | 'done' | 'error' | 'skipped'

export type AgentStatus =
  | 'idle'
  | 'connecting'
  | 'running'
  | 'thinking'
  | 'stabilizing'
  | 'done'
  | 'error'
  | 'stopped'

export type LogLevel = 'debug' | 'info' | 'warning' | 'error'

export type ToolCallStatus = 'running' | 'done' | 'error'

export type TaskStatus = 'pending' | 'running' | 'done' | 'error' | 'skipped'

export type AgentOutcome = 'done' | 'error' | 'stopped'

export type SessionMode = 'new' | 'resume'

// ═══════════════════════════════════════════════════════════════════════════
// Payload types (one per event type)
// ═══════════════════════════════════════════════════════════════════════════

export interface SessionInfoPayload {
  mode: SessionMode
  lastSeq?: number
  recoverable?: boolean
}

export interface PhaseChangePayload {
  phase: PhaseId
  status: PhaseStatus
  reason?: string
}

export interface StatusPayload {
  status: AgentStatus
  message?: string
  runtimeMs?: number
}

export interface ThinkingPayload {
  text: string
  delta: boolean
}

export interface ContentPayload {
  text: string
  done: boolean
}

export interface ToolCallPayload {
  toolId: string
  name: string
  status: ToolCallStatus
  target?: string
  detail?: string
  linesChanged?: number
  durationMs?: number
  args?: Record<string, unknown>
  result?: string
  error?: string
}

export interface ToolActivityPayload {
  toolId: string
  progress?: number
  target?: string
}

export interface TaskPlanPayload {
  plan: Array<{
    id: string
    title: string
    status: TaskStatus
  }>
}

export interface TaskUpdatePayload {
  taskId: string
  status: TaskStatus
  parentId?: string
}

export interface LogPayload {
  level: LogLevel
  message: string
  code?: string
  phase?: PhaseId
  details?: Record<string, unknown>
}

export interface ErrorPayload {
  code: string
  message: string
  phase?: PhaseId
  recoverable: boolean
}

export interface HeartbeatPayload {
  agentAlive: boolean
}

export interface AgentCompletePayload {
  outcome: AgentOutcome
  runtimeMs: number
}

export interface CheckpointPayload {
  checkpointId: string
  files: string[]
}

export interface SubagentStartPayload {
  subAgentId: string
  subAgentName: string
}

export interface SubagentToolCallPayload extends ToolCallPayload {
  subAgentId: string
  subAgentName: string
}

export interface SubagentDonePayload {
  subAgentId: string
  summary: string
}

// ═══════════════════════════════════════════════════════════════════════════
// Event envelopes (discriminated union by `type`)
// ═══════════════════════════════════════════════════════════════════════════

interface EnvelopeBase {
  v: typeof SCHEMA_VERSION
  sessionId: string
  seq: number
  ts: string
}

export interface SessionInfoEvent extends EnvelopeBase {
  type: 'session_info'
  payload: SessionInfoPayload
}

export interface PhaseChangeEvent extends EnvelopeBase {
  type: 'phase_change'
  payload: PhaseChangePayload
}

export interface StatusEvent extends EnvelopeBase {
  type: 'status'
  payload: StatusPayload
}

export interface ThinkingEvent extends EnvelopeBase {
  type: 'thinking'
  payload: ThinkingPayload
}

export interface ContentEvent extends EnvelopeBase {
  type: 'content'
  payload: ContentPayload
}

export interface ToolCallEvent extends EnvelopeBase {
  type: 'tool_call'
  payload: ToolCallPayload
}

export interface ToolActivityEvent extends EnvelopeBase {
  type: 'tool_activity'
  payload: ToolActivityPayload
}

export interface TaskPlanEvent extends EnvelopeBase {
  type: 'task_plan'
  payload: TaskPlanPayload
}

export interface TaskUpdateEvent extends EnvelopeBase {
  type: 'task_update'
  payload: TaskUpdatePayload
}

export interface LogEvent extends EnvelopeBase {
  type: 'log'
  payload: LogPayload
}

export interface ErrorEvent extends EnvelopeBase {
  type: 'error'
  payload: ErrorPayload
}

export interface HeartbeatEvent extends EnvelopeBase {
  type: 'heartbeat'
  payload: HeartbeatPayload
}

export interface AgentCompleteEvent extends EnvelopeBase {
  type: 'agent_complete'
  payload: AgentCompletePayload
}

export interface CheckpointEvent extends EnvelopeBase {
  type: 'checkpoint'
  payload: CheckpointPayload
}

export interface SubagentStartEvent extends EnvelopeBase {
  type: 'subagent_start'
  payload: SubagentStartPayload
}

export interface SubagentToolCallEvent extends EnvelopeBase {
  type: 'subagent_tool_call'
  payload: SubagentToolCallPayload
}

export interface SubagentDoneEvent extends EnvelopeBase {
  type: 'subagent_done'
  payload: SubagentDonePayload
}

// ═══════════════════════════════════════════════════════════════════════════
// Discriminated union
// ═══════════════════════════════════════════════════════════════════════════

export type AgentEvent =
  | SessionInfoEvent
  | PhaseChangeEvent
  | StatusEvent
  | ThinkingEvent
  | ContentEvent
  | ToolCallEvent
  | ToolActivityEvent
  | TaskPlanEvent
  | TaskUpdateEvent
  | LogEvent
  | ErrorEvent
  | HeartbeatEvent
  | AgentCompleteEvent
  | CheckpointEvent
  | SubagentStartEvent
  | SubagentToolCallEvent
  | SubagentDoneEvent

// ═══════════════════════════════════════════════════════════════════════════
// Event type registry
// ═══════════════════════════════════════════════════════════════════════════

export type EventType = AgentEvent['type']

/**
 * All valid event types. Used for runtime validation.
 */
export const EVENT_TYPES: ReadonlySet<string> = new Set<EventType>([
  'session_info',
  'phase_change',
  'status',
  'thinking',
  'content',
  'tool_call',
  'tool_activity',
  'task_plan',
  'task_update',
  'log',
  'error',
  'heartbeat',
  'agent_complete',
  'checkpoint',
  'subagent_start',
  'subagent_tool_call',
  'subagent_done',
])

// ═══════════════════════════════════════════════════════════════════════════
// Helpers
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Current UTC time as ISO-8601 string with Z suffix.
 */
export function utcNowIso(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
}

/**
 * Check if a string is a valid event type.
 */
export function isValidEventType(type: string): type is EventType {
  return EVENT_TYPES.has(type)
}

// ═══════════════════════════════════════════════════════════════════════════
// Legacy compatibility — map old event shapes to new typed events
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Convert a raw event dict (from WebSocket or legacy code) into a typed
 * AgentEvent. Returns null if the event is invalid.
 */
export function parseEvent(raw: Record<string, unknown>): AgentEvent | null {
  const type = raw.type
  if (typeof type !== 'string' || !isValidEventType(type)) return null

  const base: EnvelopeBase = {
    v: SCHEMA_VERSION,
    sessionId: String(raw.sessionId ?? ''),
    seq: Number(raw.seq ?? 0),
    ts: String(raw.ts ?? utcNowIso()),
  }

  const payload = raw.payload ?? {}

  switch (type) {
    case 'phase_change':
      return { ...base, type, payload: payload as PhaseChangePayload }
    case 'status':
      return { ...base, type, payload: payload as StatusPayload }
    case 'thinking':
      return { ...base, type, payload: payload as ThinkingPayload }
    case 'content':
      return { ...base, type, payload: payload as ContentPayload }
    case 'tool_call':
      return { ...base, type, payload: payload as ToolCallPayload }
    case 'tool_activity':
      return { ...base, type, payload: payload as ToolActivityPayload }
    case 'task_plan':
      return { ...base, type, payload: payload as TaskPlanPayload }
    case 'task_update':
      return { ...base, type, payload: payload as TaskUpdatePayload }
    case 'log':
      return { ...base, type, payload: payload as LogPayload }
    case 'error':
      return { ...base, type, payload: payload as ErrorPayload }
    case 'heartbeat':
      return { ...base, type, payload: payload as HeartbeatPayload }
    case 'agent_complete':
      return { ...base, type, payload: payload as AgentCompletePayload }
    case 'checkpoint':
      return { ...base, type, payload: payload as CheckpointPayload }
    case 'session_info':
      return { ...base, type, payload: payload as SessionInfoPayload }
    case 'subagent_start':
      return { ...base, type, payload: payload as SubagentStartPayload }
    case 'subagent_tool_call':
      return { ...base, type, payload: payload as SubagentToolCallPayload }
    case 'subagent_done':
      return { ...base, type, payload: payload as SubagentDonePayload }
    default:
      return null
  }
}
