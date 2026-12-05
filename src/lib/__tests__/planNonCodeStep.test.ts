import { describe, expect, it } from 'vitest'
import {
  buildNonCodeStepMarkdown,
  extractPlanMarkdownBootstrap,
  isNonCodePlanStepTitle,
  looksLikeProsePlanDump,
  parsePlanRunSpecId,
  planStepArtifactPath,
} from '../planNonCodeStep'

describe('planNonCodeStep', () => {
  const runPrompt =
    'Выполни шаг #1 из плана `составь-план-как-создать` — «Целевая аудитория и УТП».\n\n' +
    'План лежит в `.februus/specs/составь-план-как-создать/tasks.md`.'

  it('detects non-code plan step titles', () => {
    expect(isNonCodePlanStepTitle('Целевая аудитория и УТП')).toBe(true)
    expect(isNonCodePlanStepTitle('Структура и контент (Hero, features, beta CTA)')).toBe(true)
    expect(isNonCodePlanStepTitle('Hero Section: заголовок')).toBe(false)
    expect(isNonCodePlanStepTitle('landing/index.html — разметка')).toBe(false)
  })

  it('parses spec id from plan run prompt', () => {
    expect(parsePlanRunSpecId(runPrompt)).toBe('составь-план-как-создать')
  })

  it('builds artifact path and markdown', () => {
    expect(planStepArtifactPath('составь-план-как-создать', 1)).toContain('artifacts/step-1.md')
    const md = buildNonCodeStepMarkdown(1, 'Целевая аудитория и УТП')
    expect(md).toContain('Целевая аудитория')
    expect(md).toContain('УТП')
  })

  it('detects prose plan dump', () => {
    const prose = '## Аудитория\n\n- Dev\n- Security\n\n' + 'x'.repeat(120)
    expect(looksLikeProsePlanDump(prose)).toBe(true)
    expect(extractPlanMarkdownBootstrap(prose, 1)?.path).toBe('docs/plan-step-1.md')
  })
})
