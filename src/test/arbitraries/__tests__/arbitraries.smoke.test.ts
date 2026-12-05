/**
 * Smoke tests for the arbitrary skeletons added in task 1.3.
 *
 * Each property test runs the arbitrary at the default `numRuns: 100` from
 * `fcConfig.ts` and asserts only its **shape invariants** — no real codec or
 * domain logic is exercised here. The point is to make regressions in the
 * generators themselves visible *before* the corresponding production code
 * lands in tasks 4.x / 7.x / 8.x / 10.x / 11.x / 2.x.
 *
 * Conventions:
 *   - Per design, arbitraries live in `src/test/arbitraries/` and are imported
 *     by their barrel filename, e.g. `from '@/test/arbitraries/diff'`.
 *   - Tests group by source file, one `describe` per arbitrary module.
 */

import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import path from 'node:path'

import { arbDiffLine, arbHunk, arbUnifiedDiff } from '../diff'
import { arbChunk, arbIndexedFile, arbIndexSnapshot } from '../index'
import { arbLSPMessage } from '../lsp'
import { arbSubtask, arbPlan } from '../orchestrator'
import { arbModelRef, arbRoutingConfig } from '../router'
import { arbLimitsSnapshot } from '../limits'
import { arbAuditEvent } from '../audit'
import { arbProjectRoot, arbPathInside, arbPathOutside } from '../sandbox'

// ---------------------------------------------------------------------------
// diff.ts
// ---------------------------------------------------------------------------

describe('arbitraries/diff', () => {
  it('arbDiffLine produces well-formed diff lines', () => {
    fc.assert(
      fc.property(arbDiffLine(), (l) => {
        expect([' ', '+', '-']).toContain(l.kind)
        expect(typeof l.text).toBe('string')
        expect(l.text).not.toMatch(/[\r\n]/)
      }),
    )
  })

  it('arbHunk produces internally consistent hunks', () => {
    fc.assert(
      fc.property(arbHunk(), (h) => {
        const oldCount = h.lines.filter((l) => l.kind !== '+').length
        const newCount = h.lines.filter((l) => l.kind !== '-').length
        expect(h.oldLines).toBe(oldCount)
        expect(h.newLines).toBe(newCount)
        expect(h.oldStart).toBeGreaterThanOrEqual(1)
        expect(h.newStart).toBeGreaterThanOrEqual(1)
      }),
    )
  })

  it('arbUnifiedDiff has strictly increasing, non-overlapping hunks', () => {
    fc.assert(
      fc.property(arbUnifiedDiff(), (d) => {
        expect(d.oldFile.length).toBeGreaterThan(0)
        expect(d.newFile.length).toBeGreaterThan(0)
        for (let i = 1; i < d.hunks.length; i++) {
          const prev = d.hunks[i - 1]
          const cur = d.hunks[i]
          expect(cur.oldStart).toBeGreaterThan(prev.oldStart + prev.oldLines)
          expect(cur.newStart).toBeGreaterThan(prev.newStart + prev.newLines)
        }
      }),
    )
  })
})

// ---------------------------------------------------------------------------
// index.ts (RAG snapshot)
// ---------------------------------------------------------------------------

describe('arbitraries/index (RAG)', () => {
  it('arbChunk has startLine ≤ endLine and 1-indexed lines', () => {
    fc.assert(
      fc.property(arbChunk(), (c) => {
        expect(c.startLine).toBeGreaterThanOrEqual(1)
        expect(c.endLine).toBeGreaterThanOrEqual(c.startLine)
      }),
    )
  })

  it('arbIndexedFile carries 0..N-1 contiguous chunk ids', () => {
    fc.assert(
      fc.property(arbIndexedFile(), (f) => {
        f.chunks.forEach((c, i) => expect(c.idx).toBe(i))
        expect(f.hash).toMatch(/^[0-9a-f]{40}$/)
        expect(f.size).toBeGreaterThanOrEqual(0)
        expect(f.mtime).toBeGreaterThanOrEqual(0)
      }),
    )
  })

  it('arbIndexSnapshot has version=1 and files sorted by path ASC', () => {
    fc.assert(
      fc.property(arbIndexSnapshot(), (s) => {
        expect(s.version).toBe(1)
        for (let i = 1; i < s.files.length; i++) {
          expect(s.files[i].path > s.files[i - 1].path).toBe(true)
        }
      }),
    )
  })
})

// ---------------------------------------------------------------------------
// lsp.ts
// ---------------------------------------------------------------------------

describe('arbitraries/lsp', () => {
  it('arbLSPMessage always carries jsonrpc=2.0 and a known shape', () => {
    fc.assert(
      fc.property(arbLSPMessage(), (m) => {
        expect(m.jsonrpc).toBe('2.0')
        const isRequest = m.method !== undefined && m.id !== undefined && m.error === undefined && m.result === undefined
        const isResponseOk = m.id !== undefined && m.result !== undefined && m.method === undefined && m.error === undefined
        const isResponseErr = m.id !== undefined && m.error !== undefined && m.method === undefined && m.result === undefined
        const isNotification = m.method !== undefined && m.id === undefined && m.error === undefined && m.result === undefined
        expect(isRequest || isResponseOk || isResponseErr || isNotification).toBe(true)
      }),
    )
  })
})

// ---------------------------------------------------------------------------
// orchestrator.ts
// ---------------------------------------------------------------------------

describe('arbitraries/orchestrator', () => {
  it('arbSubtask returns the canonical no-deps shape with sorted files', () => {
    fc.assert(
      fc.property(arbSubtask(), (s) => {
        expect(s.dependsOn).toEqual([])
        const sorted = [...s.files].sort()
        expect(s.files).toEqual(sorted)
        // unique
        expect(new Set(s.files).size).toBe(s.files.length)
      }),
    )
  })

  it('arbPlan is topologically valid and uses unique subtask ids', () => {
    fc.assert(
      fc.property(arbPlan(), (p) => {
        const seen = new Set<string>()
        for (const s of p.subtasks) {
          // All deps must reference earlier subtasks.
          for (const dep of s.dependsOn) {
            expect(seen.has(dep)).toBe(true)
          }
          // Unique id within the plan.
          expect(seen.has(s.id)).toBe(false)
          seen.add(s.id)
          // Sorted, unique dependsOn / files.
          expect([...s.dependsOn].sort()).toEqual(s.dependsOn)
          expect([...s.files].sort()).toEqual(s.files)
        }
      }),
    )
  })
})

// ---------------------------------------------------------------------------
// router.ts
// ---------------------------------------------------------------------------

describe('arbitraries/router', () => {
  it('arbModelRef omits absent daily_limit (no undefined)', () => {
    fc.assert(
      fc.property(arbModelRef(), (m) => {
        if (Object.prototype.hasOwnProperty.call(m, 'daily_limit')) {
          expect(typeof m.daily_limit).toBe('number')
        }
      }),
    )
  })

  it('arbRoutingConfig has all four pools and a valid mode', () => {
    fc.assert(
      fc.property(arbRoutingConfig(), (c) => {
        expect(['auto', 'free_only', 'paid_only', 'local_only']).toContain(c.mode)
        expect(Array.isArray(c.free_models)).toBe(true)
        expect(Array.isArray(c.paid_models)).toBe(true)
        expect(Array.isArray(c.local_fallback)).toBe(true)
        expect(['switch_to_paid', 'switch_to_local']).toContain(c.limits.on_limit)
      }),
    )
  })
})

// ---------------------------------------------------------------------------
// limits.ts
// ---------------------------------------------------------------------------

describe('arbitraries/limits', () => {
  it('arbLimitsSnapshot has version=1 and well-formed entries', () => {
    fc.assert(
      fc.property(arbLimitsSnapshot(), (s) => {
        expect(s.version).toBe(1)
        for (const [, entry] of Object.entries(s.models)) {
          expect(entry.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
          expect(entry.count).toBeGreaterThanOrEqual(0)
          expect(typeof entry.exhausted).toBe('boolean')
        }
      }),
    )
  })
})

// ---------------------------------------------------------------------------
// audit.ts
// ---------------------------------------------------------------------------

describe('arbitraries/audit', () => {
  it('arbAuditEvent yields all five kinds and matches the discriminant shape', () => {
    fc.assert(
      fc.property(arbAuditEvent(), (e) => {
        expect(typeof e.ts).toBe('number')
        switch (e.kind) {
          case 'route':
            expect(Array.isArray(e.candidates)).toBe(true)
            expect(['classifier', 'planner', 'coder', 'reviewer']).toContain(e.role)
            break
          case 'tool':
            expect(typeof e.durationMs).toBe('number')
            expect(typeof e.tool).toBe('string')
            break
          case 'limit':
            expect(['exhausted', 'reset', 'corrupted']).toContain(e.action)
            break
          case 'pipeline':
            expect(['started', 'finished', 'failed']).toContain(e.status)
            // Optional `error`, when present, must be a string.
            if ('error' in e) expect(typeof e.error).toBe('string')
            break
          case 'security':
            expect(['redact', 'block_non_local', 'block_blacklist']).toContain(e.action)
            break
          default: {
            const _exhaustive: never = e
            throw new Error(`unexpected audit kind: ${JSON.stringify(_exhaustive)}`)
          }
        }
      }),
    )
  })
})

// ---------------------------------------------------------------------------
// sandbox.ts
// ---------------------------------------------------------------------------

describe('arbitraries/sandbox', () => {
  it('arbProjectRoot returns absolute POSIX-style roots with at least one segment', () => {
    fc.assert(
      fc.property(arbProjectRoot(), (root) => {
        expect(root.startsWith('/')).toBe(true)
        expect(root.length).toBeGreaterThan(1)
        expect(root.includes('//')).toBe(false)
      }),
    )
  })

  it('arbPathInside resolves under root', () => {
    fc.assert(
      fc.property(
        arbProjectRoot().chain((root) =>
          arbPathInside(root).map((p) => ({ root, p })),
        ),
        ({ root, p }) => {
          const rootResolved = path.resolve(root)
          const pResolved = path.resolve(p)
          const inside =
            pResolved === rootResolved ||
            pResolved.startsWith(rootResolved + path.sep)
          expect(inside).toBe(true)
        },
      ),
    )
  })

  it('arbPathOutside resolves outside root', () => {
    fc.assert(
      fc.property(
        arbProjectRoot().chain((root) =>
          arbPathOutside(root).map((p) => ({ root, p })),
        ),
        ({ root, p }) => {
          const rootResolved = path.resolve(root)
          const pResolved = path.resolve(p)
          const inside =
            pResolved === rootResolved ||
            pResolved.startsWith(rootResolved + path.sep)
          expect(inside).toBe(false)
        },
      ),
    )
  })
})
