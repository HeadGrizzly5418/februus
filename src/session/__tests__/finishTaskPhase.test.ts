import { describe, expect, it } from 'vitest'
import { runFinishTaskPhase } from '../finishTaskPhase'

describe('runFinishTaskPhase', () => {
  it('allows finish in build mode when plan-only criteria met', async () => {
    const outcome = await runFinishTaskPhase({
      mode: 'build',
      ctx: { projectRoot: null, tree: [], tabs: [] },
      summary: 'Plan ready',
      userTask: 'составь план для блокчейна',
      changedFiles: new Set(['.februus/specs/blockchain/tasks.md']),
      toolsUsed: ['write_file'],
      conversationId: 'test',
      appendToolMessage: () => {},
    })
    expect(outcome.proceed).toBe(true)
    expect(outcome.summary).toBe('Plan ready')
  })

  it('does not throw ReferenceError on creation finish', async () => {
    const outcome = await runFinishTaskPhase({
      mode: 'build',
      ctx: { projectRoot: null, tree: [], tabs: [] },
      summary: 'Done',
      userTask: 'Создай блокчейн',
      changedFiles: new Set(['backend/app.py']),
      toolsUsed: ['write_file', 'str_replace'],
      conversationId: 'test',
      appendToolMessage: () => {},
    })
    expect(outcome.proceed).toBe(true)
  })
})
