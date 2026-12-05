import { describe, it, expect } from 'vitest'
import { semanticMatchSkills, skillKey } from '../semanticMatcher'
import { buildSkillIndex } from '../skillMatcher'
import type { Skill } from '../skillFrontmatterCodec'

function skill(p: {
  category: string
  name: string
  description?: string
  tags?: string[]
  when?: string[]
  body?: string
}): Skill {
  return {
    meta: {
      category: p.category,
      name: p.name,
      description: p.description ?? '',
      tags: p.tags ?? [],
      when: p.when ?? [],
    },
    body: p.body ?? '',
    path: `${p.category}/${p.name}.md`,
  } as Skill
}

describe('semanticMatchSkills', () => {
  it('falls back to substring when userEmbedding is null', () => {
    const skills = [
      skill({
        category: 'frontend',
        name: 'react-component',
        when: ['компонент react'],
        tags: ['react'],
      }),
    ]
    const index = buildSkillIndex(skills)
    const out = semanticMatchSkills({
      userMessage: 'создай компонент react',
      index,
      userEmbedding: null,
      skillEmbeddings: new Map(),
      stacks: new Set(),
    })
    expect(out.length).toBe(1)
    expect(out[0].via).toBe('substring')
  })

  it('uses semantic when embeddings are available', () => {
    const s = skill({
      category: 'frontend',
      name: 'react-component',
      tags: ['react'],
      when: ['react component'],
    })
    const index = buildSkillIndex([s])
    const userEmbed = new Float64Array([1, 0, 0])
    const skillEmbeds = new Map([
      [skillKey('frontend', 'react-component'), new Float64Array([1, 0, 0])],
    ])
    const out = semanticMatchSkills({
      userMessage: 'react component',
      index,
      userEmbedding: userEmbed,
      skillEmbeddings: skillEmbeds,
      stacks: new Set(),
    })
    expect(out.length).toBe(1)
    expect(out[0].via).toBe('semantic')
    // cosine = 1, so finalScore close to WEIGHT_SEMANTIC + substring portion.
    expect(out[0].finalScore).toBeGreaterThan(0.5)
  })

  it('finds skill via semantic only (zero substring overlap)', () => {
    const s = skill({
      category: 'frontend',
      name: 'react-component',
      tags: [],
      when: ['something completely different'],
    })
    const index = buildSkillIndex([s])
    const userEmbed = new Float64Array([1, 0, 0])
    const skillEmbeds = new Map([
      [skillKey('frontend', 'react-component'), new Float64Array([1, 0, 0])],
    ])
    const out = semanticMatchSkills({
      userMessage: 'unrelated text',
      index,
      userEmbedding: userEmbed,
      skillEmbeddings: skillEmbeds,
      stacks: new Set(),
    })
    expect(out.length).toBe(1)
    expect(out[0].via).toBe('semantic')
    expect(out[0].score).toBe(0) // substring score нуль
  })

  it('applies stack bonus for matching tag', () => {
    const s = skill({
      category: 'frontend',
      name: 'react-component',
      tags: ['react', 'ui'],
      when: ['component'],
    })
    const index = buildSkillIndex([s])
    const out = semanticMatchSkills({
      userMessage: 'component',
      index,
      userEmbedding: null,
      skillEmbeddings: new Map(),
      stacks: new Set(['react'] as const),
    })
    expect(out.length).toBe(1)
    // substring norm = 1, +0.10 stack bonus = 1.10.
    expect(out[0].finalScore).toBeGreaterThan(1.0)
  })

  it('applies stack penalty for mismatched tag', () => {
    const s = skill({
      category: 'frontend',
      name: 'react-component',
      tags: ['react'],
      when: ['component'],
    })
    const index = buildSkillIndex([s])
    const out = semanticMatchSkills({
      userMessage: 'component',
      index,
      userEmbedding: null,
      skillEmbeddings: new Map(),
      stacks: new Set(['python'] as const),
    })
    expect(out.length).toBe(1)
    // substring norm = 1, −0.15 stack penalty = 0.85.
    expect(out[0].finalScore).toBeLessThan(1.0)
  })

  it('no stack adjustment for skills without stack tags', () => {
    const s = skill({
      category: 'git',
      name: 'commit-message',
      tags: ['git', 'commit'],
      when: ['commit'],
    })
    const index = buildSkillIndex([s])
    const out = semanticMatchSkills({
      userMessage: 'commit',
      index,
      userEmbedding: null,
      skillEmbeddings: new Map(),
      stacks: new Set(['python'] as const),
    })
    expect(out.length).toBe(1)
    // substring norm = 1, NO stack adjustment (tag not in stack vocab).
    expect(out[0].finalScore).toBe(1)
  })

  it('returns empty array when no matches at all', () => {
    const skills = [
      skill({
        category: 'frontend',
        name: 'react-component',
        when: ['react'],
        tags: ['react'],
      }),
    ]
    const index = buildSkillIndex(skills)
    const out = semanticMatchSkills({
      userMessage: 'hello world',
      index,
      userEmbedding: null,
      skillEmbeddings: new Map(),
      stacks: new Set(),
    })
    expect(out).toEqual([])
  })

  it('sorts by finalScore desc then matchedTags desc then name asc', () => {
    const a = skill({ category: 'a', name: 'aaa', when: ['x'], tags: [] })
    const b = skill({ category: 'a', name: 'bbb', when: ['x'], tags: [] })
    const index = buildSkillIndex([b, a]) // вставляем b первым
    const out = semanticMatchSkills({
      userMessage: 'x',
      index,
      userEmbedding: null,
      skillEmbeddings: new Map(),
      stacks: new Set(),
    })
    // равные score → tie-break по name asc.
    expect(out[0].skill.meta.name).toBe('aaa')
    expect(out[1].skill.meta.name).toBe('bbb')
  })
})
