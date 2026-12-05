import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '../../types'
import {
  detectExplorationStall,
  shouldAttemptAgentRecovery,
  sessionHadFileEdits,
} from '../agentLoopRecovery'

describe('agentLoopRecovery', () => {
  it('retries when stream ended mid tool-calls', () => {
    expect(
      shouldAttemptAgentRecovery({
        finished: false,
        casualChat: false,
        aborted: false,
        finishReason: 'tool-calls',
        toolSteps: 5,
        hadEdits: false,
        recoveryPasses: 0,
      }),
    ).toBe(true)
  })

  it('stops recovery after max passes', () => {
    expect(
      shouldAttemptAgentRecovery({
        finished: false,
        casualChat: false,
        aborted: false,
        finishReason: 'tool-calls',
        toolSteps: 5,
        hadEdits: false,
        recoveryPasses: 2,
      }),
    ).toBe(false)
  })

  it('detects exploration stall without edits', () => {
    const messages: ChatMessage[] = [
      { id: 'u', role: 'user', content: 'пофикси', createdAt: 1, mode: 'build' },
      ...Array.from({ length: 12 }, (_, i) => ({
        id: `t${i}`,
        role: 'tool' as const,
        content: 'ok',
        createdAt: i + 2,
        mode: 'build' as const,
        toolName: i % 2 === 0 ? 'list_files' : 'read_file',
      })),
    ]
    expect(detectExplorationStall(messages, 0, 10)).toBe(true)
    expect(sessionHadFileEdits(messages, 0)).toBe(false)
  })
})
