import { describe, expect, it } from 'vitest'
import { pushRecentProject, projectFolderLabel } from '../recentProjects'

describe('recentProjects', () => {
  it('dedupes and caps list', () => {
    let list = pushRecentProject([], 'C:/a')
    list = pushRecentProject(list, 'C:/b')
    list = pushRecentProject(list, 'C:/a')
    expect(list).toEqual(['C:/a', 'C:/b'])
  })

  it('extracts folder label', () => {
    expect(projectFolderLabel('C:/Users/max/Desktop/test')).toBe('test')
  })
})
