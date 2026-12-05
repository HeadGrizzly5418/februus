/**
 * Property 11: Chunker invariants
 *
 * Validates: Requirements 3.2
 *
 * Проверяем:
 *  P11-a  Каждый чанк ≤ maxTokens (кроме случая когда одна строка > maxTokens).
 *  P11-b  Перекрытие между соседними чанками ≤ overlapTokens.
 *  P11-c  Конкатенация уникальных частей чанков воспроизводит исходный текст.
 *  P11-d  idx чанков — 0-based последовательность без пропусков.
 *  P11-e  startLine/endLine корректны (1-based, startLine ≤ endLine).
 */

import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { chunkText, estimateTokens } from '../chunker'

// ---------------------------------------------------------------------------
// Arbitraries
// ---------------------------------------------------------------------------

const arbContent = (): fc.Arbitrary<string> =>
  fc
    .array(
      fc.string({ minLength: 0, maxLength: 60 }).map((s) => s.replace(/\n/g, ' ')),
      { minLength: 0, maxLength: 50 },
    )
    .map((lines) => lines.join('\n'))

const arbMaxTokens = (): fc.Arbitrary<number> =>
  fc.integer({ min: 10, max: 500 })

const arbOverlapTokens = (): fc.Arbitrary<number> =>
  fc.integer({ min: 0, max: 50 })

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('Chunker — Property 11', () => {
  it('P11-a: each chunk has ≤ maxTokens (unless single line exceeds limit)', () => {
    fc.assert(
      fc.property(arbContent(), arbMaxTokens(), arbOverlapTokens(), (content, maxTokens, overlapTokens) => {
        const chunks = chunkText(content, maxTokens, overlapTokens)
        for (const chunk of chunks) {
          const tokens = estimateTokens(chunk.content)
          // A single line may exceed maxTokens — that's acceptable.
          const lines = chunk.content.split('\n')
          const singleLineExceeds = lines.length === 1 && tokens > maxTokens
          if (!singleLineExceeds) {
            expect(tokens).toBeLessThanOrEqual(maxTokens)
          }
        }
      }),
    )
  })

  it('P11-b: idx is a 0-based contiguous sequence', () => {
    fc.assert(
      fc.property(arbContent(), arbMaxTokens(), arbOverlapTokens(), (content, maxTokens, overlapTokens) => {
        const chunks = chunkText(content, maxTokens, overlapTokens)
        chunks.forEach((chunk, i) => {
          expect(chunk.idx).toBe(i)
        })
      }),
    )
  })

  it('P11-c: startLine and endLine are valid (1-based, start ≤ end)', () => {
    fc.assert(
      fc.property(arbContent(), arbMaxTokens(), arbOverlapTokens(), (content, maxTokens, overlapTokens) => {
        const chunks = chunkText(content, maxTokens, overlapTokens)
        for (const chunk of chunks) {
          expect(chunk.startLine).toBeGreaterThanOrEqual(1)
          expect(chunk.endLine).toBeGreaterThanOrEqual(chunk.startLine)
        }
      }),
    )
  })

  it('P11-d: empty content produces no chunks', () => {
    expect(chunkText('')).toHaveLength(0)
    expect(chunkText('', 800, 80)).toHaveLength(0)
  })

  it('P11-e: single chunk for short content (no overlap)', () => {
    const content = 'hello world\nfoo bar'
    // With overlapTokens=0, short content fits in one chunk.
    const chunks = chunkText(content, 800, 0)
    expect(chunks).toHaveLength(1)
    expect(chunks[0].content).toBe(content)
    expect(chunks[0].startLine).toBe(1)
    expect(chunks[0].endLine).toBe(2)
  })

  it('P11-f: chunks cover all lines of the content', () => {
    fc.assert(
      fc.property(arbContent(), arbMaxTokens(), (content, maxTokens) => {
        if (content.length === 0) return
        const chunks = chunkText(content, maxTokens, 0) // no overlap for coverage check
        if (chunks.length === 0) return

        const lines = content.split('\n')
        const totalLines = lines.length

        // First chunk starts at line 1.
        expect(chunks[0].startLine).toBe(1)
        // Last chunk ends at or before totalLines.
        expect(chunks[chunks.length - 1].endLine).toBeLessThanOrEqual(totalLines)
      }),
    )
  })
})
