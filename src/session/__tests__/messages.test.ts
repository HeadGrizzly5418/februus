import { describe, expect, it } from 'vitest'
import { repairCoreMessages, toCoreMessages } from '../messages'
import type { ChatMessage } from '../../types'

describe('toCoreMessages', () => {
  it('keeps adjacent assistant tool_call + tool result pairs', () => {
    const messages: ChatMessage[] = [
      { id: 'u1', role: 'user', content: 'hi', createdAt: 1 },
      {
        id: 'a1',
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 'call_1', name: 'read_file', args: { path: 'a.ts' } }],
        createdAt: 2,
        hidden: true,
      },
      {
        id: 't1',
        role: 'tool',
        content: 'file contents',
        createdAt: 3,
        toolCallId: 'call_1',
        toolName: 'read_file',
      },
    ]

    const core = toCoreMessages(messages)
    expect(core).toHaveLength(3)
    expect(core[1].role).toBe('assistant')
    expect(core[2].role).toBe('tool')
  })

  it('merges parallel tool-call assistants before their results', () => {
    const broken = [
      {
        role: 'assistant' as const,
        content: [{ type: 'tool-call' as const, toolCallId: 'c1', toolName: 'a', args: {} }],
      },
      {
        role: 'assistant' as const,
        content: [{ type: 'tool-call' as const, toolCallId: 'c2', toolName: 'b', args: {} }],
      },
      {
        role: 'tool' as const,
        content: [{ type: 'tool-result' as const, toolCallId: 'c1', toolName: 'a', result: 'r1' }],
      },
      {
        role: 'tool' as const,
        content: [{ type: 'tool-result' as const, toolCallId: 'c2', toolName: 'b', result: 'r2' }],
      },
    ]

    const repaired = repairCoreMessages(broken)
    expect(repaired).toHaveLength(3)
    expect(repaired[0].role).toBe('assistant')
    expect(Array.isArray(repaired[0].content)).toBe(true)
    expect((repaired[0].content as unknown[]).filter((p) => (p as { type?: string }).type === 'tool-call')).toHaveLength(2)
    expect(repaired[1].role).toBe('tool')
    expect(repaired[2].role).toBe('tool')
  })

  it('maps orphan tool notes to user context', () => {
    const messages: ChatMessage[] = [
      { id: 'u1', role: 'user', content: 'go', createdAt: 1 },
      {
        id: 'n1',
        role: 'tool',
        content: 'Model warning',
        createdAt: 2,
        step: { kind: 'note', text: 'hint' },
      },
    ]

    const core = toCoreMessages(messages)
    expect(core).toEqual([
      { role: 'user', content: 'go' },
      { role: 'user', content: '[tool result]\nModel warning' },
    ])
  })

  it('repairs orphan tool results after hidden assistant pairs were trimmed', () => {
    const messages: ChatMessage[] = [
      { id: 'u1', role: 'user', content: 'fix it', createdAt: 1 },
      {
        id: 't1',
        role: 'tool',
        content: '[read backend/wallet.py]\nok',
        createdAt: 2,
        toolCallId: 'call_orphan',
        toolName: 'read_file',
      },
    ]

    const core = toCoreMessages(messages)
    expect(core).toHaveLength(2)
    expect(core[0].role).toBe('user')
    expect(core[1].role).toBe('user')
    expect(String(core[1].content)).toContain('[read backend/wallet.py]')
  })
})
