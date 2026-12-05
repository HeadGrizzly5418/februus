import { describe, it, expect } from 'vitest'
import { autoTrimContext, type AutoTrimInput } from '../autoTrim'

describe('Context_AutoTrim', () => {
  const makeInput = (overrides: Partial<AutoTrimInput> = {}): AutoTrimInput => ({
    memorySection: '',
    skillSection: '',
    rulesSection: '',
    instructionsSection: '',
    baseSystemPrompt: 'You are a helpful assistant.',
    toolHint: '',
    providerId: 'openai',
    contextSize: 1000,
    ...overrides,
  })

  // Генерирует контент с предложениями (с точками) для корректного тримминга
  const sentence = (n: number) =>
    Array.from({ length: n }, (_, i) => `This is sentence number ${i}.`).join(' ')

  // Генерирует блочный контент (двойные переносы) для rules
  const blocks = (n: number) =>
    Array.from({ length: n }, (_, i) => `Rule number ${i}: Follow best practice ${i}.`).join('\n\n')

  it('returns full prompt when no overflow', () => {
    const input = makeInput({
      contextSize: 100_000,
      skillSection: '## Skill: test\nSome skill content.',
    })

    const result = autoTrimContext(input)
    expect(result.totalRemoved).toBe(0)
    expect(result.finalSystemPrompt).toContain('Some skill content')
  })

  it('trims skills first when overflow', () => {
    const bigSkill = '## Skill: big\n' + sentence(1000)
    const input = makeInput({
      skillSection: bigSkill,
      contextSize: 500,
    })

    const result = autoTrimContext(input)
    expect(result.trimmed.skills).toBeGreaterThan(0)
    expect(result.totalRemoved).toBeGreaterThan(0)
  })

  it('trims rules after skills', () => {
    // Skills маленькие — обрежутся до минимума. Rules большие с блоками —继续 обрезаться.
    const smallSkill = '## Skill: small\n' + sentence(10)
    const bigRules = 'Rule from: common/big.md\n' + blocks(100)
    const input = makeInput({
      skillSection: smallSkill,
      rulesSection: bigRules,
      contextSize: 500,
    })

    const result = autoTrimContext(input)
    expect(result.trimmed.skills).toBeGreaterThan(0)
    expect(result.trimmed.rules).toBeGreaterThan(0)
  })

  it('never trims base system prompt or tool hint', () => {
    const input = makeInput({
      skillSection: '## Skill: big\n' + sentence(1000),
      contextSize: 500,
    })

    const result = autoTrimContext(input)
    expect(result.finalSystemPrompt).toContain('You are a helpful assistant.')
  })

  it('reports zero trimmed when fits in budget', () => {
    const input = makeInput({ contextSize: 100_000 })
    const result = autoTrimContext(input)
    expect(result.trimmed).toEqual({ skills: 0, rules: 0, instructions: 0 })
  })
})
