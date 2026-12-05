import { describe, it, expect } from 'vitest'
import {
  assembleSkillInjection,
  SKILL_INJECTION_BUDGET_TOKENS,
  type SkillInjectionInput,
} from '../skillInjection'
import type { ScoredSkill } from '../skillMatcher'

function makeScoredSkill(name: string, body: string, score = 100): ScoredSkill {
  return {
    skill: {
      meta: {
        name,
        category: 'test',
        tags: [],
        description: `Description of ${name}`,
        when: [],
      },
      body,
      path: `/test/${name}.md`,
    },
    score,
    matchedTags: 0,
  }
}

describe('Skill_Injection', () => {
  const estimate = (text: string) => Math.ceil(text.length / 4)
  const bodyLineLimit = 200

  it('respects 1500 token budget (REQ 10.3)', () => {
    const longBody = 'word '.repeat(800)
    const scored: ScoredSkill[] = [
      makeScoredSkill('skill-a', longBody, 100),
      makeScoredSkill('skill-b', longBody, 90),
      makeScoredSkill('skill-c', longBody, 80),
    ]

    const result = assembleSkillInjection({
      scored,
      estimate,
      budgetTokens: SKILL_INJECTION_BUDGET_TOKENS,
      bodyLineLimit,
    })

    expect(estimate(result)).toBeLessThanOrEqual(SKILL_INJECTION_BUDGET_TOKENS)
    expect(result.length).toBeGreaterThan(0)
  })

  it('still limits to top-3 skills', () => {
    const scored: ScoredSkill[] = [
      makeScoredSkill('skill-1', 'body 1', 100),
      makeScoredSkill('skill-2', 'body 2', 90),
      makeScoredSkill('skill-3', 'body 3', 80),
      makeScoredSkill('skill-4', 'body 4', 70),
    ]

    const result = assembleSkillInjection({
      scored,
      estimate,
      budgetTokens: SKILL_INJECTION_BUDGET_TOKENS,
      bodyLineLimit,
    })
    expect(result).toContain('skill-1')
    expect(result).not.toContain('skill-4')
  })

  it('returns empty string for empty scored array', () => {
    expect(
      assembleSkillInjection({
        scored: [],
        estimate,
        budgetTokens: SKILL_INJECTION_BUDGET_TOKENS,
        bodyLineLimit,
      }),
    ).toBe('')
  })
})
