import { describe, expect, it } from 'vitest'
import {
  compileLineMatcher,
  filterAgentListPaths,
  findFilesInWorkspace,
  isFebruusAssetPath,
  matchFilenameGlob,
  shellOutputPreview,
  sortListForAgentSample,
  summarizeTopLevelDirs,
} from '../workspaceSearch'

describe('workspaceSearch', () => {
  it('sortListForAgentSample puts project files before .februus', () => {
    const sorted = sortListForAgentSample([
      '.februus/commands/plan.md',
      'overlay.py',
      '.februus/rules/common/hooks.md',
      'memory.py',
      'main.py',
    ])
    expect(sorted[0]).toBe('main.py')
    expect(sorted[1]).toBe('memory.py')
    expect(sorted[2]).toBe('overlay.py')
    expect(sorted[3]).toMatch(/^\.februus/)
  })

  it('isFebruusAssetPath detects ECC paths', () => {
    expect(isFebruusAssetPath('.februus/memory/project.md')).toBe(true)
    expect(isFebruusAssetPath('src/app.ts')).toBe(false)
  })

  it('compileLineMatcher supports regex alternation', () => {
    const m = compileLineMatcher('overlay\\.py|memory\\.py')
    expect(m('import overlay.py')).toBe(true)
    expect(m('from memory import x')).toBe(false)
    expect(m('memory.py helper')).toBe(true)
  })

  it('compileLineMatcher falls back to literal on invalid regex', () => {
    const m = compileLineMatcher('foo(bar')
    expect(m('foo(bar here')).toBe(true)
    expect(m('foo bar')).toBe(false)
  })

  it('matchFilenameGlob filters by extension and path', () => {
    expect(matchFilenameGlob('overlay.py', '*.py')).toBe(true)
    expect(matchFilenameGlob('readme.md', '*.py')).toBe(false)
    expect(matchFilenameGlob('src/app.ts', 'src/*.ts')).toBe(true)
    expect(matchFilenameGlob('lib/app.ts', 'src/*.ts')).toBe(false)
  })

  it('shellOutputPreview returns first lines', () => {
    expect(shellOutputPreview('\n\noverlay.py\nmemory.py\n')).toBe('overlay.py · memory.py')
    expect(shellOutputPreview('   \n')).toBe(null)
  })

  it('filterAgentListPaths hides .februus at root but keeps scoped list', () => {
    const all = ['main.py', '.februus/commands/plan.md', 'output/offsets.json']
    expect(filterAgentListPaths(all)).toEqual(['main.py', 'output/offsets.json'])
    expect(filterAgentListPaths(all, '.februus')).toEqual(['.februus/commands/plan.md'])
  })

  it('findFilesInWorkspace matches globs and names', () => {
    const rels = ['overlay.py', 'memory.py', 'output/client_dll.json', '.februus/x.md']
    expect(findFilesInWorkspace(rels, '*.py')).toEqual(['memory.py', 'overlay.py'])
    expect(findFilesInWorkspace(rels, 'client_dll')).toEqual(['output/client_dll.json'])
    expect(findFilesInWorkspace(rels, 'overlay\\.py|memory\\.py')).toEqual([
      'memory.py',
      'overlay.py',
    ])
  })

  it('summarizeTopLevelDirs lists folders', () => {
    expect(summarizeTopLevelDirs(['main.py', 'src/a.ts', 'output/x.json'])).toEqual([
      '(файлы в корне)',
      'output',
      'src',
    ])
  })
})
