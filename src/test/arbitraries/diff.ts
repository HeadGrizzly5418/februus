/**
 * Arbitraries for `Diff_Engine` property tests (Requirements 1.9, 1.10, 1.11).
 *
 * Mirrors the canonical types in `design.md § Data Models / src/types/diff.ts`:
 *
 *   interface DiffLine  { kind: ' ' | '+' | '-'; text: string }
 *   interface Hunk      { oldStart, oldLines, newStart, newLines, lines, header? }
 *   interface UnifiedDiff { oldFile, newFile, hunks: Hunk[] }
 *
 * The arbitraries produce **canonical** values: hunks are non-overlapping
 * with strictly increasing `oldStart`, and `oldLines` / `newLines` match the
 * actual count of `' '|'-'` and `' '|'+'` lines respectively. This is the
 * precondition of the round-trip property (design Property 1).
 *
 * Types are duplicated locally because `src/types/diff.ts` is created in a
 * later task (4.1) — these skeletons must not depend on it.
 */

import * as fc from 'fast-check'

// ---------------------------------------------------------------------------
// Local type mirrors (will move to src/types/diff.ts in task 4.1)
// ---------------------------------------------------------------------------

export interface DiffLine {
  kind: ' ' | '+' | '-'
  text: string
}

export interface Hunk {
  oldStart: number
  oldLines: number
  newStart: number
  newLines: number
  lines: DiffLine[]
  header?: string
}

export interface UnifiedDiff {
  oldFile: string
  newFile: string
  hunks: Hunk[]
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Plain-text content for one line of a diff. Excludes characters that would
 * collide with diff framing (`\r`, `\n`) so that round-trip tests stay
 * honest — a printer that unescapes raw newlines must not be hidden behind
 * synthetic data.
 */
const arbLineText = (): fc.Arbitrary<string> =>
  fc.string({ minLength: 0, maxLength: 40 }).map((s) =>
    s.replace(/[\r\n]/g, ''),
  )

const arbDiffLineKind = (): fc.Arbitrary<DiffLine['kind']> =>
  fc.constantFrom<DiffLine['kind']>(' ', '+', '-')

// ---------------------------------------------------------------------------
// arbDiffLine
// ---------------------------------------------------------------------------

export const arbDiffLine = (): fc.Arbitrary<DiffLine> =>
  fc.record({
    kind: arbDiffLineKind(),
    text: arbLineText(),
  })

// ---------------------------------------------------------------------------
// arbHunk
// ---------------------------------------------------------------------------

/**
 * Generate a single hunk with `oldStart`/`newStart` placed `at` and counts
 * derived from the line composition so they are internally consistent.
 *
 * `header` is optional; when present it omits framing characters and excludes
 * "@@" so it cannot collide with the next hunk header.
 */
const arbHunkAt = (oldAt: number, newAt: number): fc.Arbitrary<Hunk> =>
  fc
    .record({
      lines: fc.array(arbDiffLine(), { minLength: 1, maxLength: 8 }),
      header: fc.option(
        fc.string({ minLength: 0, maxLength: 16 }).map((s) =>
          s.replace(/[\r\n@]/g, ''),
        ).filter((s) => s.trim().length > 0),
        { nil: undefined },
      ),
    })
    .map(({ lines, header }) => {
      const oldLines = lines.filter((l) => l.kind !== '+').length
      const newLines = lines.filter((l) => l.kind !== '-').length
      const hunk: Hunk = {
        oldStart: oldAt,
        oldLines,
        newStart: newAt,
        newLines,
        lines,
      }
      if (header !== undefined) hunk.header = header
      return hunk
    })

export const arbHunk = (): fc.Arbitrary<Hunk> => arbHunkAt(1, 1)

// ---------------------------------------------------------------------------
// arbUnifiedDiff
// ---------------------------------------------------------------------------

const arbFilePath = (): fc.Arbitrary<string> =>
  fc
    .array(
      fc.string({ minLength: 1, maxLength: 6 }).map((s) =>
        s.replace(/[\s/\\@]/g, '_'),
      ),
      { minLength: 1, maxLength: 3 },
    )
    .map((parts) => parts.filter((p) => p.length > 0).join('/'))
    .filter((s) => s.length > 0)

/**
 * Build a sequence of hunks whose `oldStart`/`newStart` are strictly
 * increasing with at least 3 lines of breathing room between them — matching
 * the hunk-separation invariant described in Requirement 1.2 / Property 3.
 */
const arbHunkChain = (): fc.Arbitrary<Hunk[]> =>
  fc
    .array(
      fc.record({
        lines: fc.array(arbDiffLine(), { minLength: 1, maxLength: 8 }),
        header: fc.option(
          fc.string({ minLength: 0, maxLength: 16 }).map((s) =>
            s.replace(/[\r\n@]/g, ''),
          ).filter((s) => s.trim().length > 0),
          { nil: undefined },
        ),
        gap: fc.integer({ min: 3, max: 8 }),
      }),
      { minLength: 0, maxLength: 4 },
    )
    .map((items) => {
      const hunks: Hunk[] = []
      let oldCursor = 1
      let newCursor = 1
      for (const { lines, header, gap } of items) {
        const oldLines = lines.filter((l) => l.kind !== '+').length
        const newLines = lines.filter((l) => l.kind !== '-').length
        const hunk: Hunk = {
          oldStart: oldCursor,
          oldLines,
          newStart: newCursor,
          newLines,
          lines,
        }
        if (header !== undefined) hunk.header = header
        hunks.push(hunk)
        // Advance cursors past this hunk + the contextual gap so the next
        // hunk does not overlap.
        oldCursor += oldLines + gap
        newCursor += newLines + gap
      }
      return hunks
    })

export const arbUnifiedDiff = (): fc.Arbitrary<UnifiedDiff> =>
  fc.record({
    oldFile: arbFilePath(),
    newFile: arbFilePath(),
    hunks: arbHunkChain(),
  })
