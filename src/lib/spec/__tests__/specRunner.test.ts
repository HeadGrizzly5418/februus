import { describe, expect, it } from 'vitest'
import { getTasksSummary, parseTasksMd } from '../specRunner'
import { groupBySections } from '../specDiscovery'

const AGENT_FORMAT = `# Tasks — Улучшения MyGram

## 1. Emoji picker
- [x] Создать компонент EmojiPicker.tsx
- [x] Интегрировать в MessageInput
- [ ] Добавить категории эмодзи

## 2. Контекстное меню сообщений
- [ ] Создать MessageContextMenu.tsx
- [ ] Добавить Reply / Edit / Delete
`

describe('parseTasksMd', () => {
  it('parses numbered checklist items', () => {
    const { tasks } = parseTasksMd('- [ ] 1. First\n- [x] 2. Second')
    expect(tasks).toHaveLength(2)
    expect(tasks[0]).toMatchObject({ id: 1, title: 'First', status: 'pending' })
    expect(tasks[1]).toMatchObject({ id: 2, title: 'Second', status: 'done' })
  })

  it('parses unnumbered checklist items (agent format)', () => {
    const { tasks } = parseTasksMd(AGENT_FORMAT)
    expect(tasks).toHaveLength(5)
    expect(tasks[0].title).toContain('EmojiPicker')
    expect(tasks[0].status).toBe('done')
    expect(tasks[2].status).toBe('pending')
    expect(getTasksSummary(AGENT_FORMAT)).toEqual({
      total: 5,
      done: 2,
      pending: 3,
      inProgress: 0,
      failed: 0,
    })
  })

  it('groups unnumbered tasks by ## sections', () => {
    const parsed = parseTasksMd(AGENT_FORMAT)
    const groups = groupBySections(parsed.tasks, AGENT_FORMAT)
    expect(groups).toHaveLength(2)
    expect(groups[0].title).toContain('Emoji picker')
    expect(groups[0].tasks).toHaveLength(3)
    expect(groups[1].title).toContain('Контекстное меню')
    expect(groups[1].tasks).toHaveLength(2)
  })
})
