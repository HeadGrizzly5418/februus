/**
 * Arbitraries for `Audit_Codec` property tests (Requirements 8.7, 8.8).
 *
 * Mirrors `design.md § Data Models / src/types/audit.ts`:
 *
 *   type AuditEvent =
 *     | { ts; kind: 'route'; role; candidates: ModelRef[]; picked: ModelRef | null; reason: string }
 *     | { ts; kind: 'tool'; tool; argsSummary; outcome; durationMs }
 *     | { ts; kind: 'limit'; model; action: 'exhausted' | 'reset' | 'corrupted' }
 *     | { ts; kind: 'pipeline'; pipelineId; role; status: 'started' | 'finished' | 'failed'; error? }
 *     | { ts; kind: 'security'; action: 'redact' | 'block_non_local' | 'block_blacklist'; detail: string }
 *
 * `arbAuditEvent` is built as `fc.oneof(...)` over the five `kind` variants —
 * the most direct mapping of the discriminated union onto fast-check.
 *
 * The arbitrary returns events in **canonical** form: optional fields are
 * either present with a real value or omitted (never set to `undefined`),
 * so that `decodeAuditEvent(encodeAuditEvent(e)) ≡ e` is achievable with
 * deep-equal assertions.
 */

import * as fc from 'fast-check'

import { arbModelRef, type ModelRef } from './router'
import { type Role } from './orchestrator'

// ---------------------------------------------------------------------------
// Local type mirror (will move to src/types/audit.ts in task 2.6)
// ---------------------------------------------------------------------------

export type AuditEvent =
  | {
      ts: number
      kind: 'route'
      role: Role
      candidates: ModelRef[]
      picked: ModelRef | null
      reason: string
    }
  | {
      ts: number
      kind: 'tool'
      tool: string
      argsSummary: string
      outcome: string
      durationMs: number
    }
  | {
      ts: number
      kind: 'limit'
      model: string
      action: 'exhausted' | 'reset' | 'corrupted'
    }
  | {
      ts: number
      kind: 'pipeline'
      pipelineId: string
      role: Role
      status: 'started' | 'finished' | 'failed'
      error?: string
    }
  | {
      ts: number
      kind: 'security'
      action: 'redact' | 'block_non_local' | 'block_blacklist'
      detail: string
    }

// ---------------------------------------------------------------------------
// Shared building blocks
// ---------------------------------------------------------------------------

const arbTs = (): fc.Arbitrary<number> =>
  // Reasonable range: 0 .. ~year 2286 (32-bit-friendly seconds * 1000).
  fc.integer({ min: 0, max: 9_999_999_999_999 })

const arbRole = (): fc.Arbitrary<Role> =>
  fc.constantFrom<Role>('classifier', 'planner', 'coder', 'reviewer')

const arbShortString = (max = 80): fc.Arbitrary<string> =>
  fc.string({ minLength: 0, maxLength: max })

// ---------------------------------------------------------------------------
// Per-`kind` arbitraries
// ---------------------------------------------------------------------------

const arbRouteEvent = (): fc.Arbitrary<AuditEvent> =>
  fc.record({
    ts: arbTs(),
    kind: fc.constant('route' as const),
    role: arbRole(),
    candidates: fc.array(arbModelRef(), { minLength: 0, maxLength: 4 }),
    picked: fc.option(arbModelRef(), { nil: null }),
    reason: arbShortString(),
  })

const arbToolEvent = (): fc.Arbitrary<AuditEvent> =>
  fc.record({
    ts: arbTs(),
    kind: fc.constant('tool' as const),
    tool: fc.constantFrom(
      'read_file',
      'write_file',
      'delete_file',
      'search_workspace',
      'list_files',
      'run_command',
    ),
    argsSummary: arbShortString(),
    outcome: arbShortString(40),
    durationMs: fc.integer({ min: 0, max: 600_000 }),
  })

const arbLimitEvent = (): fc.Arbitrary<AuditEvent> =>
  fc.record({
    ts: arbTs(),
    kind: fc.constant('limit' as const),
    model: arbShortString(40),
    action: fc.constantFrom<'exhausted' | 'reset' | 'corrupted'>(
      'exhausted',
      'reset',
      'corrupted',
    ),
  })

const arbPipelineEvent = (): fc.Arbitrary<AuditEvent> =>
  fc
    .record({
      ts: arbTs(),
      kind: fc.constant('pipeline' as const),
      pipelineId: arbShortString(24),
      role: arbRole(),
      status: fc.constantFrom<'started' | 'finished' | 'failed'>(
        'started',
        'finished',
        'failed',
      ),
      // `error` is optional; present only ~50 % of the time, never undefined.
      error: fc.option(arbShortString(120), { nil: undefined }),
    })
    .map((e) => {
      // Strip undefined `error` so canonical equality holds after JSON
      // round-trip (JSON.stringify drops undefined, decode would never
      // re-introduce the key).
      if (e.error === undefined) {
        const { error: _omit, ...rest } = e
        return rest as AuditEvent
      }
      return e as AuditEvent
    })

const arbSecurityEvent = (): fc.Arbitrary<AuditEvent> =>
  fc.record({
    ts: arbTs(),
    kind: fc.constant('security' as const),
    action: fc.constantFrom<'redact' | 'block_non_local' | 'block_blacklist'>(
      'redact',
      'block_non_local',
      'block_blacklist',
    ),
    detail: arbShortString(),
  })

// ---------------------------------------------------------------------------
// arbAuditEvent — `oneof` over `kind`
// ---------------------------------------------------------------------------

export const arbAuditEvent = (): fc.Arbitrary<AuditEvent> =>
  fc.oneof(
    arbRouteEvent(),
    arbToolEvent(),
    arbLimitEvent(),
    arbPipelineEvent(),
    arbSecurityEvent(),
  )
