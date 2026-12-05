import { describe, expect, it } from 'vitest'
import {
  looksLikeDsmlToolMarkup,
  normalizeDsmlTags,
  parseDsmlToolCalls,
  stripDsmlMarkup,
} from '../dsmlToolFallback'
import {
  looksLikeExecutableToolMarkup,
  parseTextToolCalls,
  stripAllToolMarkup,
} from '../xmlToolFallback'

/** Fullwidth pipe DSML tag prefix (DeepSeek text fallback). */
const DSML_OPEN = '<\uFF5C\uFF5CDSML\uFF5C\uFF5C'
const DSML_CLOSE = '</\uFF5C\uFF5CDSML\uFF5C\uFF5C'

function dsmlInvoke(name: string, params: Record<string, string>): string {
  const paramBlocks = Object.entries(params)
    .map(
      ([k, v]) =>
        `${DSML_OPEN}parameter name="${k}">${v}${DSML_CLOSE}parameter>`,
    )
    .join(' ')
  return [
    `${DSML_OPEN}tool_calls>`,
    `${DSML_OPEN}invoke name="${name}">`,
    paramBlocks,
    `${DSML_CLOSE}invoke>`,
    `${DSML_CLOSE}tool_calls>`,
  ].join(' ')
}

describe('dsmlToolFallback', () => {
  it('detects DSML markup', () => {
    expect(looksLikeDsmlToolMarkup(dsmlInvoke('read_file', { path: 'a.ts' }))).toBe(true)
    expect(looksLikeDsmlToolMarkup('plain text')).toBe(false)
  })

  it('normalizes DSML tags to dsml: prefix', () => {
    const raw = dsmlInvoke('read_file', { path: 'src/app.ts' })
    expect(normalizeDsmlTags(raw)).toContain('<dsml:invoke')
    expect(normalizeDsmlTags(raw)).toContain('<dsml:parameter')
  })

  it('parses read_file invoke from DSML', () => {
    const text = dsmlInvoke('read_file', { path: '.februus/specs/blockchain/tasks.md' })
    const calls = parseDsmlToolCalls(text)
    expect(calls).toHaveLength(1)
    expect(calls[0].name).toBe('read_file')
    expect(calls[0].args.path).toBe('.februus/specs/blockchain/tasks.md')
  })

  it('maps read alias to read_file', () => {
    const text = dsmlInvoke('read', { path: 'main.js' })
    const calls = parseDsmlToolCalls(text)
    expect(calls[0]?.name).toBe('read_file')
  })

  it('strips DSML from visible text', () => {
    const text = `Ответ\n${dsmlInvoke('read_file', { path: 'a.ts' })}`
    const stripped = stripDsmlMarkup(text)
    expect(stripped).not.toContain('DSML')
    expect(stripped).not.toContain('invoke')
    expect(stripped).toContain('Ответ')
  })

  it('parseTextToolCalls prefers DSML over function format', () => {
    const dsml = dsmlInvoke('list_files', { path: 'src' })
    const calls = parseTextToolCalls(dsml)
    expect(calls[0]?.name).toBe('list_files')
    expect(calls[0]?.args.path).toBe('src')
  })

  it('looksLikeExecutableToolMarkup includes DSML', () => {
    expect(looksLikeExecutableToolMarkup(dsmlInvoke('read_file', { path: 'x' }))).toBe(true)
  })

  it('stripAllToolMarkup removes DSML and function blocks', () => {
    const text = [
      'hello',
      dsmlInvoke('read_file', { path: 'a.ts' }),
      '<function=write_file><parameter=path>b.ts</parameter></function>',
    ].join('\n')
    const out = stripAllToolMarkup(text)
    expect(out).toBe('hello')
  })
})
