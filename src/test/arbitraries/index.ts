/**
 * Arbitraries for `Project_Index` / RAG property tests
 * (Requirements 3.10, 3.11).
 *
 * Mirrors the canonical types in `design.md § Data Models / src/types/index.ts`:
 *
 *   interface IndexedChunk { idx, startLine, endLine, content }
 *   interface IndexedFile  { path, mtime, size, hash, chunks: IndexedChunk[] }
 *   interface IndexSnapshot { version: 1; files: IndexedFile[] }
 *
 * Snapshots are produced in the canonical form expected by Index_Serializer
 * round-trip (design § 3.4): files sorted by `path` ASC, chunks sorted by
 * `idx` ASC starting from 0 with no gaps. The `vector` field is intentionally
 * omitted — it is documented as out of the round-trip invariant.
 *
 * NOTE: this file is also the directory-level `index.ts`. Keep the surface
 * minimal so an accidental `import from '../arbitraries'` only pulls in RAG
 * symbols, not the unrelated diff/lsp/etc. arbitraries.
 */

import * as fc from 'fast-check'

// ---------------------------------------------------------------------------
// Local type mirrors (will move to src/types/index.ts in task 7.x)
// ---------------------------------------------------------------------------

export interface IndexedChunk {
  idx: number
  startLine: number
  endLine: number
  content: string
}

export interface IndexedFile {
  path: string
  mtime: number
  size: number
  hash: string
  chunks: IndexedChunk[]
}

export interface IndexSnapshot {
  version: 1
  files: IndexedFile[]
}

// ---------------------------------------------------------------------------
// arbChunk
// ---------------------------------------------------------------------------

/**
 * Lines must be 1-indexed and `startLine ≤ endLine`. We pick `startLine`
 * uniformly in `[1, 1000]` and `endLine` in `[startLine, startLine + 200]`
 * to keep snapshots small.
 *
 * `idx` is generated as 0 by default; the caller (`arbIndexedFile`) overrides
 * it to assign a contiguous 0..N-1 sequence per file.
 */
export const arbChunk = (): fc.Arbitrary<IndexedChunk> =>
  fc
    .record({
      idx: fc.constant(0),
      startLine: fc.integer({ min: 1, max: 1000 }),
      delta: fc.integer({ min: 0, max: 200 }),
      content: fc.string({ minLength: 0, maxLength: 200 }),
    })
    .map(({ idx, startLine, delta, content }) => ({
      idx,
      startLine,
      endLine: startLine + delta,
      content,
    }))

// ---------------------------------------------------------------------------
// arbIndexedFile
// ---------------------------------------------------------------------------

const arbRelPath = (): fc.Arbitrary<string> =>
  fc
    .array(
      fc.string({ minLength: 1, maxLength: 8 }).map((s) =>
        s.replace(/[\s/\\]/g, '_'),
      ),
      { minLength: 1, maxLength: 4 },
    )
    .map((parts) => parts.filter((p) => p.length > 0 && p !== '.' && p !== '..').join('/'))
    .filter((s) => s.length > 0)

const arbHashHex = (): fc.Arbitrary<string> =>
  fc
    .string({
      unit: fc.constantFrom(...'0123456789abcdef'.split('')),
      minLength: 40,
      maxLength: 40,
    })

export const arbIndexedFile = (): fc.Arbitrary<IndexedFile> =>
  fc
    .record({
      path: arbRelPath(),
      mtime: fc.integer({ min: 0, max: 2 ** 41 }),
      size: fc.integer({ min: 0, max: 1_000_000 }),
      hash: arbHashHex(),
      chunks: fc.array(arbChunk(), { minLength: 0, maxLength: 6 }),
    })
    .map((f) => ({
      ...f,
      // Normalize chunk idx to a 0..N-1 contiguous sequence so snapshots are
      // already in canonical form (Property 12 prerequisite).
      chunks: f.chunks.map((c, i) => ({ ...c, idx: i })),
    }))

// ---------------------------------------------------------------------------
// arbIndexSnapshot
// ---------------------------------------------------------------------------

export const arbIndexSnapshot = (): fc.Arbitrary<IndexSnapshot> =>
  fc
    .array(arbIndexedFile(), { minLength: 0, maxLength: 6 })
    .map((files) => {
      // Deduplicate by path (last write wins) and sort ASC — the canonical
      // shape required by Index_Serializer round-trip.
      const byPath = new Map<string, IndexedFile>()
      for (const f of files) byPath.set(f.path, f)
      const sorted = Array.from(byPath.values()).sort((a, b) =>
        a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
      )
      return { version: 1 as const, files: sorted }
    })
