/**
 * Checkpoint v2 — typed snapshot of agent run-state for crash recovery.
 *
 * Ported from Sharrowkin's agent/checkpoints.py. A checkpoint captures:
 *  - Which phase the agent was in
 *  - Which tool calls were in-flight
 *  - The conversation reference
 *  - Cognitive state snapshot
 *
 * Stored as JSON in `.februus/checkpoints/`. Schema version 2.
 */

import type { PhaseId, PhaseStatus, ToolCallStatus } from '../eventSchema'

// ═══════════════════════════════════════════════════════════════════════════
// Schema version
// ═══════════════════════════════════════════════════════════════════════════

export const CHECKPOINT_SCHEMA_VERSION = 2

// ═══════════════════════════════════════════════════════════════════════════
// Types
// ═══════════════════════════════════════════════════════════════════════════

export interface ToolCallSnapshot {
  toolId: string
  name: string
  status: ToolCallStatus | string
  startedAt: string | null
  completedAt: string | null
  error: string | null
  idempotencyKey: string | null
}

export interface CheckpointPhase {
  id: PhaseId
  status: PhaseStatus
  startedAt: string | null
  completedAt: string | null
  error: string | null
}

export interface Checkpoint {
  schemaVersion: typeof CHECKPOINT_SCHEMA_VERSION
  sessionId: string
  workspace: string
  task: string
  planMode: string
  currentPhase: PhaseId
  phases: CheckpointPhase[]
  conversationRef: string
  inFlightToolCalls: ToolCallSnapshot[]
  lastEventSeq: number
  cognitiveState: Record<string, unknown>
  createdAt: string
  expiresAt: string
}

// ═══════════════════════════════════════════════════════════════════════════
// Serialization
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Serialize a Checkpoint to canonical JSON (sorted keys, stable output).
 */
export function serializeCheckpoint(c: Checkpoint): string {
  return JSON.stringify(c, Object.keys(c).sort(), 2)
}

/**
 * Parse JSON text back into a Checkpoint. Returns null on failure.
 */
export function deserializeCheckpoint(raw: string): Checkpoint | null {
  try {
    const payload = JSON.parse(raw)
    if (payload.schemaVersion !== CHECKPOINT_SCHEMA_VERSION) return null
    if (!payload.sessionId || !payload.currentPhase) return null
    return payload as Checkpoint
  } catch {
    return null
  }
}

/**
 * Create a new Checkpoint from current state.
 */
export function createCheckpoint(opts: {
  sessionId: string
  workspace: string
  task: string
  currentPhase: PhaseId
  phases: CheckpointPhase[]
  conversationRef?: string
  inFlightToolCalls?: ToolCallSnapshot[]
  lastEventSeq?: number
  cognitiveState?: Record<string, unknown>
}): Checkpoint {
  const now = new Date()
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000) // 24h

  return {
    schemaVersion: CHECKPOINT_SCHEMA_VERSION,
    sessionId: opts.sessionId,
    workspace: opts.workspace,
    task: opts.task,
    planMode: 'autonomous',
    currentPhase: opts.currentPhase,
    phases: opts.phases,
    conversationRef: opts.conversationRef ?? '',
    inFlightToolCalls: opts.inFlightToolCalls ?? [],
    lastEventSeq: opts.lastEventSeq ?? 0,
    cognitiveState: opts.cognitiveState ?? {},
    createdAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
  }
}

/**
 * Create default phase timeline (all PENDING).
 */
export function defaultPhases(): CheckpointPhase[] {
  const phaseIds: PhaseId[] = ['observe', 'recall', 'reason', 'stabilize', 'commit']
  return phaseIds.map((id) => ({
    id,
    status: 'pending' as PhaseStatus,
    startedAt: null,
    completedAt: null,
    error: null,
  }))
}

/**
 * Check if a checkpoint is still valid (not expired, not all phases done).
 */
export function isCheckpointRecoverable(c: Checkpoint): boolean {
  const now = new Date()
  const expiresAt = new Date(c.expiresAt)
  if (expiresAt <= now) return false
  if (c.phases.every((p) => p.status === 'done')) return false
  return true
}
