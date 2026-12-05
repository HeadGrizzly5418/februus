import { describe, it, expect } from 'vitest'
import {
  hashSkillContent,
  lookupCache,
  putCache,
  pruneCache,
  type CacheFile,
} from '../embedCache'

const EMPTY_CACHE: CacheFile = { version: 1, byModel: {} }

describe('hashSkillContent', () => {
  it('produces stable hash for same input', () => {
    const a = hashSkillContent('hello world')
    const b = hashSkillContent('hello world')
    expect(a).toBe(b)
  })

  it('produces different hash for different content', () => {
    expect(hashSkillContent('a')).not.toBe(hashSkillContent('b'))
  })

  it('discriminates by length', () => {
    // Different lengths must give different keys.
    const h1 = hashSkillContent('aa')
    const h2 = hashSkillContent('aaa')
    expect(h1).not.toBe(h2)
  })

  it('handles empty string', () => {
    expect(hashSkillContent('')).toMatch(/^.+-0$/)
  })
})

describe('lookupCache / putCache / pruneCache', () => {
  it('lookup returns null for empty cache', () => {
    const cache: CacheFile = { ...EMPTY_CACHE }
    expect(lookupCache(cache, 'm', 'h')).toBeNull()
  })

  it('put + lookup roundtrip', () => {
    let cache: CacheFile = { ...EMPTY_CACHE }
    const vec = new Float64Array([0.1, 0.2, 0.3])
    cache = putCache(cache, 'nomic', 'hash1', vec)
    const got = lookupCache(cache, 'nomic', 'hash1')
    expect(got).not.toBeNull()
    expect(got!.length).toBe(3)
    expect(got![1]).toBeCloseTo(0.2, 6)
  })

  it('put does not mutate input cache', () => {
    const cache: CacheFile = { ...EMPTY_CACHE }
    const vec = new Float64Array([1, 2])
    putCache(cache, 'm', 'h', vec)
    expect(cache.byModel).toEqual({})
  })

  it('different models do not collide', () => {
    let cache: CacheFile = { ...EMPTY_CACHE }
    cache = putCache(cache, 'a', 'h', new Float64Array([1]))
    cache = putCache(cache, 'b', 'h', new Float64Array([2]))
    expect(lookupCache(cache, 'a', 'h')![0]).toBe(1)
    expect(lookupCache(cache, 'b', 'h')![0]).toBe(2)
  })

  it('prune removes entries not in keep-set', () => {
    let cache: CacheFile = { ...EMPTY_CACHE }
    cache = putCache(cache, 'm', 'h1', new Float64Array([1]))
    cache = putCache(cache, 'm', 'h2', new Float64Array([2]))
    cache = pruneCache(cache, new Set(['h1']))
    expect(lookupCache(cache, 'm', 'h1')).not.toBeNull()
    expect(lookupCache(cache, 'm', 'h2')).toBeNull()
  })

  it('prune removes empty model buckets', () => {
    let cache: CacheFile = { ...EMPTY_CACHE }
    cache = putCache(cache, 'a', 'h1', new Float64Array([1]))
    cache = pruneCache(cache, new Set(['h2'])) // keep nothing in 'a'
    expect(cache.byModel.a).toBeUndefined()
  })
})
