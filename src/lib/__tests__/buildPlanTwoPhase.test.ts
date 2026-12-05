import { describe, expect, it } from 'vitest'
import {
  buildPlanOnlySnippet,
  buildPlanAwaitGoSnippet,
  planAwaitingExecutionStart,
  resolveBuildWorkflowSnippet,
  tasksMdRewriteBlockReason,
} from '../buildPlan'
import {
  looksLikeExecutePlanGo,
  looksLikeNewPlanRequest,
  looksLikePlanOnlyRequest,
} from '../buildIntent'

describe('buildPlan two-phase', () => {
  it('detects plan-only and execute-go intents', () => {
    expect(looksLikePlanOnlyRequest('составь план улучшений')).toBe(true)
    expect(looksLikeNewPlanRequest('новый план для улучшений')).toBe(true)
    expect(looksLikeExecutePlanGo('приступаем')).toBe(true)
    expect(looksLikeExecutePlanGo('начинай')).toBe(true)
    expect(looksLikePlanOnlyRequest('приступаем')).toBe(false)
  })

  it('plan-only snippet stops after tasks.md', () => {
    const s = buildPlanOnlySnippet('идеи для улучшения', '/p')
    expect(s).toContain('ТОЛЬКО ПЛАН')
    expect(s).toContain('finish_task')
    expect(s).toContain('приступаем')
    expect(s).toContain('ЗАПРЕЩЕНО')
  })

  it('allows new plan write over existing tasks.md', () => {
    const existing = '# Tasks\n\n' + '- [ ] 1. Step\n'.repeat(20)
    expect(
      tasksMdRewriteBlockReason('.februus/specs/x/tasks.md', {
        tasksOnDisk: true,
        sessionHasPlan: true,
        planFirst: false,
        existingContent: existing,
        userText: 'новый план для улучшений',
      }),
    ).toBeNull()
  })

  it('await-go when plan exists but all pending', () => {
    const md = '- [ ] 1. A\n- [ ] 2. B'
    expect(planAwaitingExecutionStart(md)).toBe(true)
    expect(
      resolveBuildWorkflowSnippet({
        userText: 'ок',
        projectRoot: '/p',
        tasksPath: '.februus/specs/x/tasks.md',
        tasksContent: md,
      }),
    ).toContain('ЖДЁМ СТАРТ')
  })

  it('execute after приступаем', () => {
    const md = '- [ ] 1. A\n- [ ] 2. B'
    expect(
      resolveBuildWorkflowSnippet({
        userText: 'приступаем',
        projectRoot: '/p',
        tasksPath: '.februus/specs/x/tasks.md',
        tasksContent: md,
      }),
    ).toContain('ФАЗА 2')
  })

  it('await-go snippet text', () => {
    expect(buildPlanAwaitGoSnippet('.februus/specs/x/tasks.md')).toContain('приступаем')
  })
})
