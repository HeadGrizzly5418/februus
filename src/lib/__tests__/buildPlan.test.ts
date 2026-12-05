import { describe, expect, it } from 'vitest'
import {
  buildPlanningSnippet,
  isTasksMdPath,
  looksLikeAdjustmentRequest,
  resolveBuildWorkflowSnippet,
  sessionHasTasksMdPlan,
  shouldPlanFirst,
  shouldAutoSeedTasksMd,
  specTasksRelPath,
  tasksMdRewriteBlockReason,
  tasksMdTemplate,
} from '../buildPlan'
import { looksLikeCasualChat, needsArchitectureChoiceFirst } from '../buildIntent'
import type { ChatMessage } from '../../types'

describe('buildPlan', () => {
  it('requires plan for creation requests without tasks.md', () => {
    expect(
      shouldPlanFirst('создай телеграм через electron', false, false),
    ).toBe(true)
    expect(shouldPlanFirst('какие идеи для улучшения?', false, false)).toBe(true)
    expect(shouldPlanFirst('fix typo in readme', false, false)).toBe(false)
    expect(shouldPlanFirst('подправь overlay.py', false, false)).toBe(false)
    expect(shouldPlanFirst('составь план для esp', false, false)).toBe(true)
    expect(shouldPlanFirst('создай app', true, false)).toBe(false)
    expect(shouldPlanFirst('error traceback', false, true)).toBe(false)
    expect(shouldPlanFirst('создай app', false, true)).toBe(false)
  })

  it('detects tasks.md paths', () => {
    expect(isTasksMdPath('.februus/specs/foo/tasks.md')).toBe(true)
    expect(isTasksMdPath('package.json')).toBe(false)
  })

  it('detects plan already in session', () => {
    const user: ChatMessage = {
      id: 'u1',
      role: 'user',
      content: 'создай telegram',
      createdAt: 1,
    }
    const tool: ChatMessage = {
      id: 't1',
      role: 'tool',
      content: '',
      createdAt: 2,
      step: {
        kind: 'create',
        path: '.februus/specs/x/tasks.md',
        content: '# Tasks\n\n- [ ] 1. Init',
        status: 'pending',
      },
    }
    expect(sessionHasTasksMdPlan([user, tool], 'u1')).toBe(true)
    expect(sessionHasTasksMdPlan([user], 'u1')).toBe(false)
  })

  it('blocks full rewrite of existing tasks.md', () => {
    const path = '.februus/specs/x/tasks.md'
    const existing = '# Tasks\n\n' + '- [ ] 1. Step\n'.repeat(20)
    expect(
      tasksMdRewriteBlockReason(path, {
        tasksOnDisk: true,
        sessionHasPlan: true,
        planFirst: false,
        existingContent: existing,
      }),
    ).toContain('Не перезаписывай')
    expect(
      tasksMdRewriteBlockReason(path, {
        tasksOnDisk: false,
        sessionHasPlan: false,
        planFirst: true,
        existingContent: null,
      }),
    ).toBeNull()
    expect(
      tasksMdRewriteBlockReason('package.json', {
        tasksOnDisk: true,
        sessionHasPlan: true,
        planFirst: false,
        existingContent: '{}',
      }),
    ).toBeNull()
  })

  it('generates spec tasks path from user text', () => {
    const p = specTasksRelPath('создай телеграм через electron')
    expect(p).toMatch(/^\.februus\/specs\/.+\/tasks\.md$/)
  })

  it('resolveBuildWorkflowSnippet picks adjustment vs plan', () => {
    expect(
      resolveBuildWorkflowSnippet({
        userText: 'подправь memory.py',
        projectRoot: '/p',
      }),
    ).toContain('ПРАВКА')
    expect(
      resolveBuildWorkflowSnippet({
        userText: 'составь план',
        projectRoot: '/p',
      }),
    ).toContain('ФАЗА 1')
    expect(looksLikeAdjustmentRequest('составь план')).toBe(false)
    expect(looksLikeAdjustmentRequest('исправь баг в main.py')).toBe(true)
  })

  it('planning snippet mentions tasks.md not package.json first', () => {
    const snippet = buildPlanningSnippet('создай telegram electron', '/proj')
    expect(snippet).toContain('tasks.md')
    expect(snippet).toContain('PLAN ONLY')
    expect(snippet).toContain('.februus/specs/')
  })

  it('creation without stack proposes architecture choice, not auto scaffold', () => {
    expect(needsArchitectureChoiceFirst('создай бота')).toBe(true)
    expect(shouldAutoSeedTasksMd('создай бота', false, false)).toBe(false)
    const snippet = resolveBuildWorkflowSnippet({
      userText: 'создай бота',
      projectRoot: '/p',
    })
    expect(snippet).toContain('ВЫБОР АРХИТЕКТУРЫ')
    expect(snippet).not.toContain('TASKS.MD FIRST')
  })

  it('tasks template step 2 is architecture agreement not package.json', () => {
    const tpl = tasksMdTemplate('создай app')
    expect(tpl).toContain('архитектуру')
    expect(tpl).not.toContain('package.json')
  })

  it('casual chat uses conversational snippet, not agent workflow', () => {
    expect(looksLikeCasualChat('привет')).toBe(true)
    expect(looksLikeCasualChat('как дела?')).toBe(true)
    expect(shouldPlanFirst('привет как дела, просто поболтаем', false, false)).toBe(false)
    expect(
      resolveBuildWorkflowSnippet({
        userText: 'привет',
        projectRoot: '/p',
      }),
    ).toContain('РАЗГОВОР')
    expect(looksLikeCasualChat('создай бота')).toBe(false)
  })

  it('game anticheat FAQ is conversational not auto tasks.md', () => {
    const q =
      'Rust игра имеет какой античит? как его обойти? и как написать чит на rust или макрос?'
    expect(shouldPlanFirst(q, false, false)).toBe(false)
    expect(shouldAutoSeedTasksMd(q, false, false)).toBe(false)
    expect(
      resolveBuildWorkflowSnippet({
        userText: q,
        projectRoot: '/p',
      }),
    ).toContain('РАЗГОВОР')
  })
})
