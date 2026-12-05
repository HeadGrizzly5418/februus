import { describe, expect, it, vi } from 'vitest'
import {
  normalizeSpecKey,
  resolveSpecFolderRel,
  resolveSpecTasksRelPath,
} from '../spec/resolveSpecPath'

vi.mock('../spec/specDiscovery', () => ({
  discoverSpecs: vi.fn(async () => [
    {
      id: 'создай-свой-vk-с',
      tasksPath: 'C:/proj/.februus/specs/создай-свой-vk-с/tasks.md',
      mtimeMs: 1,
    },
  ]),
}))

describe('resolveSpecPath', () => {
  it('normalizes vk vs вк in spec id', () => {
    expect(normalizeSpecKey('создай-свой-vk-с')).toBe(
      normalizeSpecKey('создай-свой-вк-с'),
    )
  })

  it('resolves typo tasks.md path to canonical spec folder', async () => {
    const rel = await resolveSpecTasksRelPath(
      'C:/proj',
      '.februus/specs/создай-свой-вк-с/tasks.md',
    )
    expect(rel).toBe('.februus/specs/создай-свой-vk-с/tasks.md')
  })

  it('resolves typo spec folder for list_files', async () => {
    const folder = await resolveSpecFolderRel(
      'C:/proj',
      '.februus/specs/создай-свой-вк-с',
    )
    expect(folder).toBe('.februus/specs/создай-свой-vk-с')
  })
})
