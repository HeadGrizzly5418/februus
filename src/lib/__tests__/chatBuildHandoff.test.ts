import { describe, expect, it } from 'vitest'
import {
  buildRunStepPrefill,
  buildSavePlanPrefill,
  buildChatHandoffWorkflowSnippet,
  looksLikeChatPlanSaveHandoff,
  looksLikeChatPlanStepHandoff,
  resolveChatHandoffBuildTask,
} from '../chatBuildHandoff'

describe('chatBuildHandoff', () => {
  it('detects save and step handoff phrases', () => {
    expect(looksLikeChatPlanSaveHandoff('Шаг 1/2 — только план на диск')).toBe(true)
    expect(looksLikeChatPlanSaveHandoff('Составь план разработки и сохрани на диск')).toBe(true)
    expect(looksLikeChatPlanStepHandoff('Шаг 2/2 — только задача #1')).toBe(true)
  })

  it('builds save plan prefill for model write_file', () => {
    const p = buildSavePlanPrefill('создай лендинг\n\n## План\n### 1. Hero', '.februus/specs/a/tasks.md')
    expect(p).toContain('write_file')
    expect(p).toContain('tasks.md')
    expect(p).toContain('finish_task')
    expect(p).toContain('Hero')
  })

  it('builds run step prefill for one step', () => {
    const p = buildRunStepPrefill('.februus/specs/x/tasks.md', 1, 'index.html', '0/3')
    expect(p).toContain('Шаг 2/2')
    expect(p).toContain('#1')
    expect(p).toContain('один шаг')
  })

  it('workflow snippet for save plan phase', () => {
    const s = buildChatHandoffWorkflowSnippet(
      buildSavePlanPrefill('plan', '.februus/specs/a/tasks.md'),
      'C:\\p',
    )
    expect(s).toContain('ФАЗА 1')
    expect(s).toContain('tasks.md')
  })

  it('resolveChatHandoffBuildTask keeps step prefill as-is', () => {
    const t = buildRunStepPrefill('.februus/specs/x/tasks.md', 2, 'CSS', '1/3')
    expect(resolveChatHandoffBuildTask(t, '')).toBe(t)
  })
})
