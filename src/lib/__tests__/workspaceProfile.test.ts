import { describe, expect, it } from 'vitest'
import { classifyWorkspacePaths } from '../workspaceProfile'

describe('workspaceProfile', () => {
  it('detects game install (dota-like layout)', () => {
    const paths = [
      'game/bin/win64/dota2.exe',
      'game/bin/win64/engine2.dll',
      'game/bin/dxsupport.cfg',
      '.understand-anything/knowledge-graph.json',
      'v4.md',
    ]
    for (let i = 0; i < 100; i++) paths.push(`game/bin/win64/lib${i}.dll`)
    const p = classifyWorkspacePaths(paths)
    expect(p.kind).toBe('game_install')
    expect(p.sourceFiles).toBe(0)
    expect(p.hasPackageJson).toBe(false)
  })

  it('detects source project', () => {
    const p = classifyWorkspacePaths([
      'package.json',
      'src/main.ts',
      'src/App.tsx',
      'electron/main.js',
    ])
    expect(p.kind).toBe('source')
    expect(p.hasPackageJson).toBe(true)
  })
})
