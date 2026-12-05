import { describe, expect, it } from 'vitest'
import { normalizeToolSubdirPath } from '../../utils'

describe('normalizeToolSubdirPath', () => {
  const root = 'C:/Users/max/Desktop/чит'

  it('strips project root from absolute subdirectory path', () => {
    expect(normalizeToolSubdirPath(root, 'C:/Users/max/Desktop/чит/output')).toEqual({
      ok: true,
      rel: 'output',
    })
  })

  it('treats absolute project root as workspace root listing', () => {
    expect(normalizeToolSubdirPath(root, 'C:/Users/max/Desktop/чит')).toEqual({
      ok: true,
      rel: '',
    })
  })

  it('rejects absolute paths outside project', () => {
    expect(normalizeToolSubdirPath(root, 'C:/Users/max/Desktop/other')).toEqual({
      ok: false,
      error: expect.stringContaining('абсолютный путь вне проекта'),
    })
  })

  it('keeps relative paths unchanged', () => {
    expect(normalizeToolSubdirPath(root, 'output/src')).toEqual({
      ok: true,
      rel: 'output/src',
    })
  })
})
