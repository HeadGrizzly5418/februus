import { describe, expect, it } from 'vitest'
import {
  buildSavePlanPrefillShort,
  buildTasksMdFromExtracted,
  extractTasksFromChatPlan,
  inferPlanGoal,
  pickChatPlanExcerpt,
} from '../chatPlanToTasksMd'

const SAMPLE_PLAN = `
## План создания лендинга для Februus AI IDE

### 1. Аналитика и контентная стратегия
Some text

### 2. Технический стек лендинга
Table here

### 3. Этапы разработки (Roadmap)

#### Этап 1: Дизайн и прототипирование (UI/UX)
- wireframes
`

describe('chatPlanToTasksMd', () => {
  it('extracts ### headers as tasks', () => {
    const tasks = extractTasksFromChatPlan(SAMPLE_PLAN)
    expect(tasks.length).toBeGreaterThanOrEqual(3)
    expect(tasks.some((t) => /аналитика/i.test(t.title))).toBe(true)
    expect(tasks.some((t) => /дизайн/i.test(t.title))).toBe(true)
  })

  it('builds valid tasks.md', () => {
    const md = buildTasksMdFromExtracted('лендинг Februus', extractTasksFromChatPlan(SAMPLE_PLAN))
    expect(md).toContain('# Tasks')
    expect(md).toContain('- [ ] 1.')
  })

  it('infers goal from user message', () => {
    const goal = inferPlanGoal('составь план лендинга\n\n## План\n### 1. Hero')
    expect(goal).toMatch(/план|лендинг/i)
  })

  it('pickChatPlanExcerpt includes user goal and assistant plan', () => {
    const ctx = 'создай лендинг\n\n## План\n### 1. Hero section'
    const ex = pickChatPlanExcerpt(ctx)
    expect(ex).toMatch(/лендинг/i)
    expect(ex).toMatch(/Hero/i)
  })

  it('save plan prefill asks model to write tasks.md', () => {
    const p = buildSavePlanPrefillShort('.februus/specs/x/tasks.md', SAMPLE_PLAN)
    expect(p).toContain('write_file')
    expect(p).not.toContain('<|tool_call>')
  })
})
