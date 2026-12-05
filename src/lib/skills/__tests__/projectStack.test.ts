import { describe, it, expect } from 'vitest'
import { detectStacks, tagMatchesStack } from '../projectStack'

describe('detectStacks', () => {
  it('detects React + TypeScript + Node from typical CRA-like project', () => {
    const files = [
      'src/App.tsx',
      'src/main.tsx',
      'package.json',
      'tsconfig.json',
    ]
    const got = detectStacks(files)
    expect(got.has('react')).toBe(true)
    expect(got.has('typescript')).toBe(true)
    expect(got.has('node')).toBe(true)
  })

  it('detects Vite + Tailwind config', () => {
    const files = ['vite.config.ts', 'tailwind.config.cjs', 'src/App.tsx']
    const got = detectStacks(files)
    expect(got.has('vite')).toBe(true)
    expect(got.has('tailwind')).toBe(true)
  })

  it('detects Python + Django', () => {
    const files = [
      'manage.py',
      'app/views.py',
      'requirements.txt',
    ]
    const got = detectStacks(files)
    expect(got.has('python')).toBe(true)
    expect(got.has('django')).toBe(true)
  })

  it('detects Go via go.mod and .go files', () => {
    const got = detectStacks(['go.mod', 'main.go', 'pkg/foo.go'])
    expect(got.has('go')).toBe(true)
  })

  it('detects Rust', () => {
    const got = detectStacks(['Cargo.toml', 'src/main.rs'])
    expect(got.has('rust')).toBe(true)
  })

  it('skips node_modules and dist', () => {
    const files = [
      'node_modules/react/index.js', // не должен влиять
      'dist/build.js',
      'src/App.tsx',
    ]
    const got = detectStacks(files)
    expect(got.has('react')).toBe(true)
    expect(got.has('node')).toBe(false) // package.json только в node_modules не подойдёт
  })

  it('detects multiple stacks (monorepo)', () => {
    const files = [
      'frontend/src/App.tsx',
      'backend/main.py',
      'package.json',
      'backend/requirements.txt',
    ]
    const got = detectStacks(files)
    expect(got.has('react')).toBe(true)
    expect(got.has('python')).toBe(true)
  })

  it('returns empty Set for empty/nullish input', () => {
    expect(detectStacks([]).size).toBe(0)
    expect(detectStacks(null as unknown as string[]).size).toBe(0)
  })

  it('detects Electron via electron-builder.yml', () => {
    const got = detectStacks(['electron-builder.yml', 'electron/main.ts'])
    expect(got.has('electron')).toBe(true)
  })
})

describe('tagMatchesStack', () => {
  it('matches direct stack name', () => {
    const stacks = new Set(['react', 'node'] as const)
    expect(tagMatchesStack('react', stacks)).toBe(true)
    expect(tagMatchesStack('node', stacks)).toBe(true)
  })

  it('matches synonyms', () => {
    const stacks = new Set(['node'] as const)
    expect(tagMatchesStack('js', stacks)).toBe(true)
    expect(tagMatchesStack('javascript', stacks)).toBe(true)
    expect(tagMatchesStack('nodejs', stacks)).toBe(true)
  })

  it('matches go via golang alias', () => {
    expect(tagMatchesStack('golang', new Set(['go'] as const))).toBe(true)
  })

  it('returns false for unmatched tag', () => {
    expect(tagMatchesStack('python', new Set(['react'] as const))).toBe(false)
  })

  it('handles empty/whitespace tag', () => {
    expect(tagMatchesStack('', new Set(['react'] as const))).toBe(false)
    expect(tagMatchesStack('   ', new Set(['react'] as const))).toBe(false)
  })
})
