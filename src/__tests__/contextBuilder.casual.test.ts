import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '../types'
import { trimMessagesForCasualChat } from '../contextBuilder'

function msg(
  id: string,
  role: ChatMessage['role'],
  content: string,
  extra?: Partial<ChatMessage>,
): ChatMessage {
  return { id, role, content, createdAt: 0, ...extra }
}

describe('trimMessagesForCasualChat', () => {
  it('keeps only user/assistant and drops tool rows', () => {
    const messages = [
      msg('1', 'user', 'привет'),
      msg('2', 'assistant', 'ошибка сети'),
      msg('3', 'tool', 'read foo.ts', {
        step: { kind: 'read', path: 'foo.ts', bytes: 10, ok: true },
      }),
      msg('4', 'user', 'снова привет'),
    ]
    expect(trimMessagesForCasualChat(messages).map((m) => m.id)).toEqual(['1', '2', '4'])
  })

  it('keeps at most 6 visible turns', () => {
    const messages: ChatMessage[] = []
    for (let i = 0; i < 20; i++) {
      messages.push(msg(`u${i}`, 'user', `msg ${i}`))
      messages.push(msg(`a${i}`, 'assistant', `reply ${i}`))
    }
    const trimmed = trimMessagesForCasualChat(messages)
    expect(trimmed).toHaveLength(6)
    expect(trimmed[0].id).toBe('u17')
  })
})
