import { describe, expect, it } from 'vitest'
import {
  extractDevServerUrls,
  formatPreviewHint,
  normalizeOpenUrl,
} from '../openUrl'

describe('openUrl', () => {
  it('normalizes localhost without protocol', () => {
    expect(normalizeOpenUrl('localhost:5173')).toBe('http://localhost:5173/')
    expect(normalizeOpenUrl('http://localhost:5000/chain')).toBe('http://localhost:5000/chain')
  })

  it('rejects unsafe protocols', () => {
    expect(normalizeOpenUrl('file:///etc/passwd')).toBeNull()
    expect(normalizeOpenUrl('javascript:alert(1)')).toBeNull()
  })

  it('extracts dev server URLs from vite output', () => {
    const out = `VITE v5.4.21  ready in 796 ms\n  ➜  Local:   http://localhost:5173/\n`
    expect(extractDevServerUrls(out)).toEqual(['http://localhost:5173/'])
    expect(formatPreviewHint(['http://localhost:5173/'])).toContain('open_url')
  })
})
