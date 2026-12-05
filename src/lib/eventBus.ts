/**
 * EventBus — sequencing and emission boundary between agent code and UI.
 *
 * Ported from Sharrowkin's event_stream.py EventBus. Responsibilities:
 *  - Allocate per-session monotonic seq numbers (0-based)
 *  - Validate event type against the canonical set
 *  - Build envelope with v=1, sessionId, seq, ts
 *  - Forward to an injected async sink (WebSocket.send_json, or in-memory)
 *  - Convert schema violations into log(error) events instead of crashing
 *
 * Single-session: create one EventBus per session_id.
 */

import {
  SCHEMA_VERSION,
  utcNowIso,
  isValidEventType,
  type AgentEvent,
  type EventType,
  type LogPayload,
} from './eventSchema'

// ═══════════════════════════════════════════════════════════════════════════
// Sink type
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Async sink that receives validated event envelopes.
 * Typically WebSocket.send_json or an in-process queue.
 */
export type EventSink = (event: Record<string, unknown>) => Promise<void> | void

// ═══════════════════════════════════════════════════════════════════════════
// EventBus
// ═══════════════════════════════════════════════════════════════════════════

export class EventBus {
  private _sessionId: string
  private _sink: EventSink
  private _seq = 0
  private _lock = false // simple async lock (no true concurrency in JS)

  constructor(sessionId: string, sink: EventSink) {
    if (!sessionId) throw new Error('sessionId must be non-empty')
    this._sessionId = sessionId
    this._sink = sink
  }

  get sessionId(): string {
    return this._sessionId
  }

  get nextSeq(): number {
    return this._seq
  }

  // ─────────────────────────────────────────────────────────────────────
  // Generic emit
  // ─────────────────────────────────────────────────────────────────────

  /**
   * Emit a typed event. Validates type, builds envelope, dispatches to sink.
   * On schema violation, emits a log(error) event instead of crashing.
   */
  async emit(type: string, payload: Record<string, unknown>): Promise<void> {
    if (!isValidEventType(type)) {
      await this._emitSchemaViolation(type, new Error(`unknown event type: ${type}`))
      return
    }

    const envelope: Record<string, unknown> = {
      v: SCHEMA_VERSION,
      sessionId: this._sessionId,
      seq: 0, // placeholder, stamped under lock
      ts: utcNowIso(),
      type,
      payload,
    }

    await this._dispatch(envelope)
  }

  // ─────────────────────────────────────────────────────────────────────
  // Typed helpers (one per common event type)
  // ─────────────────────────────────────────────────────────────────────

  async phaseChange(
    phase: string,
    status: string,
    reason?: string,
  ): Promise<void> {
    await this.emit('phase_change', { phase, status, reason })
  }

  async status(
    status: string,
    message?: string,
    runtimeMs?: number,
  ): Promise<void> {
    await this.emit('status', { status, message, runtimeMs })
  }

  async thinking(text: string, delta = true): Promise<void> {
    await this.emit('thinking', { text, delta })
  }

  async content(text: string, done = false): Promise<void> {
    await this.emit('content', { text, done })
  }

  async toolCall(
    toolId: string,
    name: string,
    status: string,
    opts?: {
      target?: string
      detail?: string
      linesChanged?: number
      durationMs?: number
      args?: Record<string, unknown>
      result?: string
      error?: string
    },
  ): Promise<void> {
    await this.emit('tool_call', {
      toolId,
      name,
      status,
      ...opts,
    })
  }

  async log(
    level: string,
    message: string,
    opts?: {
      code?: string
      phase?: string
      details?: Record<string, unknown>
    },
  ): Promise<void> {
    await this.emit('log', { level, message, ...opts })
  }

  async error(
    code: string,
    message: string,
    opts?: {
      phase?: string
      recoverable?: boolean
    },
  ): Promise<void> {
    await this.emit('error', {
      code,
      message,
      phase: opts?.phase,
      recoverable: opts?.recoverable ?? false,
    })
  }

  async heartbeat(agentAlive = true): Promise<void> {
    await this.emit('heartbeat', { agentAlive })
  }

  async agentComplete(outcome: string, runtimeMs: number): Promise<void> {
    await this.emit('agent_complete', { outcome, runtimeMs })
  }

  async checkpoint(checkpointId: string, files: string[]): Promise<void> {
    await this.emit('checkpoint', { checkpointId, files })
  }

  async subagentStart(subAgentId: string, subAgentName: string): Promise<void> {
    await this.emit('subagent_start', { subAgentId, subAgentName })
  }

  async subagentDone(subAgentId: string, summary: string): Promise<void> {
    await this.emit('subagent_done', { subAgentId, summary })
  }

  async taskPlan(
    plan: Array<{ id: string; title: string; status: string }>,
  ): Promise<void> {
    await this.emit('task_plan', { plan })
  }

  async taskUpdate(
    taskId: string,
    status: string,
    parentId?: string,
  ): Promise<void> {
    await this.emit('task_update', { taskId, status, parentId })
  }

  // ─────────────────────────────────────────────────────────────────────
  // Internal
  // ─────────────────────────────────────────────────────────────────────

  private async _dispatch(envelope: Record<string, unknown>): Promise<void> {
    // Simple lock to prevent seq reordering
    while (this._lock) {
      await new Promise((r) => setTimeout(r, 1))
    }
    this._lock = true
    try {
      envelope.seq = this._seq
      this._seq++
      await this._sink(envelope)
    } finally {
      this._lock = false
    }
  }

  private async _emitSchemaViolation(
    originalType: string,
    exc: Error,
  ): Promise<void> {
    const details: Record<string, unknown> = {
      rejectedType: originalType,
      error: exc.constructor.name,
      errorMessage: exc.message?.slice(0, 1000) ?? '<unrepresentable>',
    }

    const logPayload: LogPayload = {
      level: 'error',
      message: `schema violation while emitting ${originalType}`,
      code: 'schema_violation',
      details,
    }

    await this._dispatch({
      v: SCHEMA_VERSION,
      sessionId: this._sessionId,
      seq: 0,
      ts: utcNowIso(),
      type: 'log',
      payload: logPayload,
    })
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// Ring buffer for warm replay (in-memory event store)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * In-memory ring buffer of recent events for warm session resume.
 * Stores the last `capacity` events (default 1024).
 */
export class EventRingBuffer {
  private _events: AgentEvent[] = []
  private _capacity: number

  constructor(capacity = 1024) {
    this._capacity = capacity
  }

  push(event: AgentEvent): void {
    this._events.push(event)
    if (this._events.length > this._capacity) {
      this._events = this._events.slice(-this._capacity)
    }
  }

  /** Get all events after a given seq (for replay). */
  getAfter(seq: number): AgentEvent[] {
    return this._events.filter((e) => e.seq > seq)
  }

  /** Get the last N events. */
  last(n: number): AgentEvent[] {
    return this._events.slice(-n)
  }

  /** Highest seq in the buffer, or -1 if empty. */
  get lastSeq(): number {
    return this._events.length > 0
      ? this._events[this._events.length - 1].seq
      : -1
  }

  get size(): number {
    return this._events.length
  }

  clear(): void {
    this._events = []
  }
}
