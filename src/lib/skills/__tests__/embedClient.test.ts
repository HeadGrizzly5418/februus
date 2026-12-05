import { describe, it, expect } from 'vitest'
import { cosineSimilarity, parseEmbeddingResponse } from '../embedClient'

describe('cosineSimilarity', () => {
  it('returns 1 for identical vectors', () => {
    const a = new Float64Array([1, 2, 3])
    const b = new Float64Array([1, 2, 3])
    expect(cosineSimilarity(a, b)).toBeCloseTo(1, 6)
  })

  it('returns 0 for orthogonal vectors', () => {
    const a = new Float64Array([1, 0])
    const b = new Float64Array([0, 1])
    expect(cosineSimilarity(a, b)).toBe(0)
  })

  it('returns -1 for opposite vectors', () => {
    const a = new Float64Array([1, 2, 3])
    const b = new Float64Array([-1, -2, -3])
    expect(cosineSimilarity(a, b)).toBeCloseTo(-1, 6)
  })

  it('returns 0 on length mismatch', () => {
    const a = new Float64Array([1, 2, 3])
    const b = new Float64Array([1, 2])
    expect(cosineSimilarity(a, b)).toBe(0)
  })

  it('returns 0 on zero vector (avoids NaN)', () => {
    const a = new Float64Array([0, 0, 0])
    const b = new Float64Array([1, 2, 3])
    expect(cosineSimilarity(a, b)).toBe(0)
  })

  it('works with plain number arrays', () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBe(1)
  })
})

describe('parseEmbeddingResponse', () => {
  it('parses valid Ollama response', () => {
    const body = JSON.stringify({ embedding: [0.1, 0.2, 0.3] })
    const v = parseEmbeddingResponse(body)
    expect(v).not.toBeNull()
    expect(v!.length).toBe(3)
    expect(v![0]).toBeCloseTo(0.1, 6)
  })

  it('returns null for invalid JSON', () => {
    expect(parseEmbeddingResponse('not json')).toBeNull()
  })

  it('returns null for missing embedding field', () => {
    expect(parseEmbeddingResponse('{}')).toBeNull()
  })

  it('returns null for non-array embedding', () => {
    expect(parseEmbeddingResponse('{"embedding": "string"}')).toBeNull()
  })

  it('returns null for empty array', () => {
    expect(parseEmbeddingResponse('{"embedding": []}')).toBeNull()
  })

  it('returns null for non-numeric values', () => {
    expect(parseEmbeddingResponse('{"embedding": [1, "a", 3]}')).toBeNull()
  })

  it('returns null for NaN/Infinity', () => {
    expect(parseEmbeddingResponse('{"embedding": [1, null, 3]}')).toBeNull()
  })
})
