import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '../types'
import { trimMessagesForFocusedTask } from '../contextBuilder'
import { toCoreMessages } from '../session/messages'

function msg(
  id: string,
  role: ChatMessage['role'],
  content: string,
  extra?: Partial<ChatMessage>,
): ChatMessage {
  return { id, role, content, createdAt: 0, ...extra }
}

describe('trimMessagesForFocusedTask', () => {
  it('keeps hidden assistant tool_calls with tool results', () => {
    const messages = [
      msg('u0', 'user', 'старый вопрос'),
      msg('a0', 'assistant', '', {
        hidden: true,
        toolCalls: [{ id: 'c0', name: 'read_file', args: { path: 'a.ts' } }],
      }),
      msg('t0', 'tool', 'contents a', { toolCallId: 'c0', toolName: 'read_file' }),
      msg('u1', 'user', 'проверь start.bat'),
    ]

    const trimmed = trimMessagesForFocusedTask(messages)
    const core = toCoreMessages(trimmed)
    const roles = core.map((m) => m.role)
    expect(trimmed.some((m) => m.hidden && m.toolCalls?.length)).toBe(true)
    expect(roles).toContain('assistant')
    expect(roles).toContain('tool')
  })
})
