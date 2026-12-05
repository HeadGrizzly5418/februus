/**
 * DeepSeek DSML tool markup emitted as plain text instead of native tool_calls:
 *   <｜｜DSML｜｜tool_calls>
 *     <｜｜DSML｜｜invoke name="read_file">
 *       <｜｜DSML｜｜parameter name="path">src/app.ts</｜｜DSML｜｜parameter>
 *     </｜｜DSML｜｜invoke>
 *   </｜｜DSML｜｜tool_calls>
 */

import type { ParsedToolCall } from './xmlToolFallback'
import { TOOL_NAME_MAP } from '../toolCalling'

/** Fullwidth and ASCII pipe variants of the DSML tag prefix. */
const DSML_TAG_OPEN = '<\uFF5C\uFF5CDSML\uFF5C\uFF5C'
const DSML_TAG_CLOSE = '</\uFF5C\uFF5CDSML\uFF5C\uFF5C'
const DSML_TAG_OPEN_ASCII = '<||DSML||'
const DSML_TAG_CLOSE_ASCII = '</||DSML||'

export function looksLikeDsmlToolMarkup(text: string): boolean {
  return (
    text.includes(DSML_TAG_OPEN) ||
    text.includes(DSML_TAG_CLOSE) ||
    text.includes(DSML_TAG_OPEN_ASCII)
  )
}

/** Normalize DSML tags to `<dsml:tag>` for uniform parsing. */
export function normalizeDsmlTags(text: string): string {
  return text
    .replaceAll(DSML_TAG_OPEN, '<dsml:')
    .replaceAll(DSML_TAG_CLOSE, '</dsml:')
    .replaceAll(DSML_TAG_OPEN_ASCII, '<dsml:')
    .replaceAll(DSML_TAG_CLOSE_ASCII, '</dsml:')
}

function readAttr(attrs: string, key: string): string {
  const re = new RegExp(`\\b${key}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')
  const m = attrs.match(re)
  return (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').trim()
}

function normalizeToolName(raw: string): string {
  const lower = raw.toLowerCase().trim()
  return TOOL_NAME_MAP[lower] ?? lower
}

const INVOKE_RE =
  /<dsml:invoke\b([^>]*)>([\s\S]*?)(?:<\/dsml:invoke>|(?=<dsml:invoke\b)|$)/gi

const PARAM_RE =
  /<dsml:parameter\b([^>]*)>([\s\S]*?)(?:<\/dsml:parameter>|(?=<dsml:parameter\b)|$)/gi

function parseInvokeBody(body: string): Record<string, string> {
  const args: Record<string, string> = {}
  PARAM_RE.lastIndex = 0
  let pm: RegExpExecArray | null
  while ((pm = PARAM_RE.exec(body)) !== null) {
    const key = readAttr(pm[1] ?? '', 'name').toLowerCase()
    if (key) args[key] = (pm[2] ?? '').trim()
  }
  return args
}

/** Parse all `<dsml:invoke name="…">` blocks from model text. */
export function parseDsmlToolCalls(text: string): ParsedToolCall[] {
  if (!looksLikeDsmlToolMarkup(text)) return []

  const normalized = normalizeDsmlTags(text)
  const out: ParsedToolCall[] = []

  INVOKE_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = INVOKE_RE.exec(normalized)) !== null) {
    const name = normalizeToolName(readAttr(m[1] ?? '', 'name'))
    const args = parseInvokeBody(m[2] ?? '')
    if (!name || Object.keys(args).length === 0) continue
    out.push({ name, args })
  }

  return out
}

/** Remove DSML tool markup from visible assistant text. */
export function stripDsmlMarkup(s: string): string {
  if (!looksLikeDsmlToolMarkup(s)) return s

  let out = normalizeDsmlTags(s)

  out = out.replace(/<dsml:tool_calls\b[^>]*>[\s\S]*?<\/dsml:tool_calls>/gi, '')
  out = out.replace(/<dsml:tool_calls\b[^>]*>[\s\S]*$/gi, '')
  out = out.replace(/<dsml:invoke\b[^>]*>[\s\S]*?<\/dsml:invoke>/gi, '')
  out = out.replace(/<dsml:invoke\b[^>]*>[\s\S]*$/gi, '')
  out = out.replace(/<dsml:parameter\b[^>]*>[\s\S]*?<\/dsml:parameter>/gi, '')
  out = out.replace(/<dsml:parameter\b[^>]*>[\s\S]*$/gi, '')

  // Raw tags if normalization was incomplete.
  out = out.replace(/<\uFF5C\uFF5CDSML\uFF5C\uFF5C[^>]*>[\s\S]*?<\/\uFF5C\uFF5CDSML\uFF5C\uFF5C[^>]*>/gi, '')
  out = out.replace(/<\|\|DSML\|\|[^>]*>[\s\S]*?<\/\|\|DSML\|\|[^>]*>/gi, '')

  return out.replace(/\n{3,}/g, '\n\n').trim()
}
