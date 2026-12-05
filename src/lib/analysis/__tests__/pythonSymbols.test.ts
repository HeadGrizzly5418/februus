import { describe, expect, it } from 'vitest'
import { parsePythonSummary } from '../pythonSymbols'

describe('parsePythonSummary', () => {
  it('extracts class and methods', () => {
    const src = `
class Widget:
    def build(self):
        pass

async def main():
    pass
`
    const s = parsePythonSummary('w.py', src.trim())
    expect(s.symbols.some((x) => x.kind === 'class' && x.name === 'Widget')).toBe(true)
    expect(s.symbols.some((x) => x.name === 'Widget.build')).toBe(true)
    expect(s.symbols.some((x) => x.kind === 'async_function' && x.name === 'main')).toBe(true)
  })
})
