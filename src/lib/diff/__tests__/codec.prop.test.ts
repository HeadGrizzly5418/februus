/**
 * Property 1: Diff round-trip
 *
 * Validates: Requirements 1.9, 1.10, 1.11
 *
 * parseUnifiedDiff(printUnifiedDiff(d)) ≡ d
 */

import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { parseUnifiedDiff } from '../parser'
import { printUnifiedDiff } from '../printer'
import { arbUnifiedDiff } from '../../../test/arbitraries/diff'
import type { UnifiedDiff } from '../../../types/diff'

describe('Diff_Codec — Property 1', () => {
  it('P1: round-trip parse(print(d)) ≡ d', () => {
    fc.assert(
      fc.property(arbUnifiedDiff(), (d: UnifiedDiff) => {
        const printed = printUnifiedDiff(d)
        const parsed = parseUnifiedDiff(printed)

        expect(parsed.oldFile).toBe(d.oldFile)
        expect(parsed.newFile).toBe(d.newFile)
        expect(parsed.hunks.length).toBe(d.hunks.length)

        for (let i = 0; i < d.hunks.length; i++) {
          const orig = d.hunks[i]
          const rt = parsed.hunks[i]

          expect(rt.oldStart).toBe(orig.oldStart)
          expect(rt.oldLines).toBe(orig.oldLines)
          expect(rt.newStart).toBe(orig.newStart)
          expect(rt.newLines).toBe(orig.newLines)

          // header: если был задан — должен сохраниться
          if (orig.header !== undefined && orig.header.length > 0) {
            expect(rt.header).toBe(orig.header)
          }

          expect(rt.lines.length).toBe(orig.lines.length)
          for (let j = 0; j < orig.lines.length; j++) {
            expect(rt.lines[j].kind).toBe(orig.lines[j].kind)
            expect(rt.lines[j].text).toBe(orig.lines[j].text)
          }
        }
      }),
    )
  })

  it('P1-b: printed output starts with --- and +++ headers', () => {
    fc.assert(
      fc.property(arbUnifiedDiff(), (d: UnifiedDiff) => {
        const printed = printUnifiedDiff(d)
        const lines = printed.split('\n')
        expect(lines[0]).toBe(`--- ${d.oldFile}`)
        expect(lines[1]).toBe(`+++ ${d.newFile}`)
      }),
    )
  })

  it('P1-c: oldLines/newLines counts match actual line counts', () => {
    fc.assert(
      fc.property(arbUnifiedDiff(), (d: UnifiedDiff) => {
        for (const hunk of d.hunks) {
          const actualOld = hunk.lines.filter((l) => l.kind !== '+').length
          const actualNew = hunk.lines.filter((l) => l.kind !== '-').length
          expect(hunk.oldLines).toBe(actualOld)
          expect(hunk.newLines).toBe(actualNew)
        }
      }),
    )
  })
})
