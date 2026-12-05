import { describe, expect, it } from 'vitest'
import { enhanceChatMarkdown } from '../enhanceChatMarkdown'

describe('enhanceChatMarkdown', () => {
  it('adds title when plain wall of text', () => {
    const out = enhanceChatMarkdown('A'.repeat(130))
    expect(out.startsWith('## Ответ')).toBe(true)
  })

  it('promotes section labels to headings', () => {
    const out = enhanceChatMarkdown('Слабости:\n\n- kernel\n- user-mode')
    expect(out).toContain('### Слабости')
  })

  it('keeps existing markdown', () => {
    const src = '## EAC\n\n- **driver**'
    expect(enhanceChatMarkdown(src)).toBe(src)
  })
})
