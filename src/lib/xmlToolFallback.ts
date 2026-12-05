/**
 * Fallback parsing for weak models that emit pseudo-XML instead of native tools:
 *   <write_file>{ "name": "app" }</write_file>
 *   <write_file><parameter=path>src/main.js</parameter><parameter=content>...</parameter></write_file>
 *   <function=write_file><parameter=path>package.json</parameter><parameter=content>...</parameter></function>
 *   <｜｜DSML｜｜invoke name="read_file">…</｜｜DSML｜｜invoke> (DeepSeek text fallback)
 */

import {
  looksLikeDsmlToolMarkup,
  parseDsmlToolCalls,
  stripDsmlMarkup,
} from './dsmlToolFallback'
import {
  looksLikeGemma4ToolMarkup,
  parseGemma4ToolCalls,
  stripGemma4Markup,
} from './gemma4ToolFormat'

export interface ParsedWriteFile {
  path: string
  content: string
}

export interface ParsedToolCall {
  name: string
  args: Record<string, string>
}

const WRITE_FILE_BLOCK_RE =
  /<(?:write_file|create)\b[^>]*>([\s\S]*?)<\/(?:write_file|create)>/gi

const FUNCTION_BLOCK_RE =
  /<function\s*=\s*([a-z_]+)\s*>([\s\S]*?)(?:<\/function>|(?=<function\s*=)|$)/gi

const PARAM_PATH_RE =
  /<parameter\s*=\s*["']?path["']?\s*>([\s\S]*?)<\/parameter>/i
const PARAM_CONTENT_RE =
  /<parameter\s*=\s*["']?content["']?\s*>([\s\S]*?)<\/parameter>/i

/** Extract <parameter=name>value</parameter> (closed or streaming tail). */
export function extractParameter(text: string, name: string): string | null {
  const closed = new RegExp(
    `<parameter\\s*=\\s*["']?${name}["']?\\s*>([\\s\\S]*?)<\\/parameter>`,
    'i',
  )
  const mc = text.match(closed)
  if (mc) return mc[1].trim()

  const open = new RegExp(`<parameter\\s*=\\s*["']?${name}["']?\\s*>([\\s\\S]*)$`, 'i')
  const mo = text.match(open)
  if (mo) return mo[1].trim()

  return null
}

/** path="..." on opening tag (write_file or create). */
function pathFromOpenTag(block: string, fullText: string): string | null {
  const openMatch = fullText.match(
    new RegExp(
      `<(?:write_file|create)\\b[^>]*?\\bpath\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
      'i',
    ),
  )
  if (openMatch) return (openMatch[1] ?? openMatch[2] ?? openMatch[3] ?? '').trim() || null

  const nested = block.match(/<path>([\s\S]*?)<\/path>/i)
  if (nested) return nested[1].trim()

  const paramPath = block.match(PARAM_PATH_RE)
  if (paramPath) return paramPath[1].trim()

  return extractParameter(block, 'path')
}

function contentFromBlock(block: string): string {
  const paramContent = block.match(PARAM_CONTENT_RE)
  if (paramContent) return paramContent[1].trim()

  const fromParam = extractParameter(block, 'content')
  if (fromParam) return fromParam

  let body = block
    .replace(PARAM_PATH_RE, '')
    .replace(PARAM_CONTENT_RE, '')
    .replace(/<parameter\s*=\s*["']?path["']?\s*>[\s\S]*?(?:<\/parameter>|$)/i, '')
    .trim()

  body = body.replace(/<path>[\s\S]*?<\/path>/gi, '').trim()
  return body
}

/** Guess file path when the model omitted path= entirely. */
export function inferPathFromFileBody(body: string): string | null {
  const t = body.trim()
  if (!t) return null

  if (t.startsWith('{') || t.startsWith('[')) {
    try {
      const parsed = JSON.parse(t) as Record<string, unknown>
      if (typeof parsed.name === 'string' && (parsed.version || parsed.dependencies)) {
        return 'package.json'
      }
      if (typeof parsed.main === 'string') return String(parsed.main)
    } catch {
      if (/"name"\s*:/.test(t) && /"version"\s*:/.test(t)) return 'package.json'
    }
  }

  if (/<!DOCTYPE\s+html/i.test(t) || /<html[\s>]/i.test(t)) return 'index.html'
  if (/require\s*\(\s*['"]electron['"]\s*\)/.test(t) || /from\s+['"]electron['"]/.test(t)) {
    if (/preload/i.test(t) && /contextBridge|exposeInMainWorld/.test(t)) return 'preload.js'
    if (/BrowserWindow|ipcMain|app\.whenReady/.test(t)) return 'main.js'
    return 'main.js'
  }
  if (/contextBridge|exposeInMainWorld/.test(t)) return 'preload.js'
  if (/\.(css|scss)\b/.test(t.slice(0, 200)) || /:root\s*\{/.test(t)) {
    if (/renderer|chat|sidebar/i.test(t)) return 'src/renderer/styles.css'
    return 'styles.css'
  }
  if (/<div[\s>]/i.test(t) && /<script/i.test(t)) return 'src/renderer/index.html'

  return null
}

function pushWriteFile(
  out: ParsedWriteFile[],
  seen: Set<string>,
  path: string | null,
  content: string,
): void {
  let p = path
  const c = content.trim()
  if (!p) p = inferPathFromFileBody(c)
  if (!p || !c) return
  const key = `${p}\0${c.length}`
  if (seen.has(key)) return
  seen.add(key)
  out.push({ path: p, content: c })
}

function parseFunctionWriteBlocks(
  text: string,
  out: ParsedWriteFile[],
  seen: Set<string>,
): void {
  FUNCTION_BLOCK_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = FUNCTION_BLOCK_RE.exec(text)) !== null) {
    const tool = (m[1] ?? '').toLowerCase()
    if (tool !== 'write_file' && tool !== 'create') continue
    const body = m[2] ?? ''
    const path = extractParameter(body, 'path')
    const content = extractParameter(body, 'content') ?? contentFromBlock(body)
    pushWriteFile(out, seen, path, content)
  }
}

/**
 * Parse every write_file/create block — including `<function=write_file>` format.
 */
export function parseAllXmlWriteFiles(text: string): ParsedWriteFile[] {
  const out: ParsedWriteFile[] = []
  const seen = new Set<string>()

  WRITE_FILE_BLOCK_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = WRITE_FILE_BLOCK_RE.exec(text)) !== null) {
    const block = m[1] ?? ''
    const path = pathFromOpenTag(block, m[0])
    const content = contentFromBlock(block)
    pushWriteFile(out, seen, path, content)
  }

  parseFunctionWriteBlocks(text, out, seen)
  return out
}

/** Parse `<function=tool_name><parameter=key>val</parameter>` into a tool call. */
export function parseFunctionFormatToolCall(text: string): ParsedToolCall | null {
  const m = text.match(/<function\s*=\s*([a-z_]+)\s*>([\s\S]*?)(?:<\/function>|$)/i)
  if (!m) return null

  const name = m[1].toLowerCase()
  const body = m[2] ?? ''
  const args: Record<string, string> = {}

  const paramRe =
    /<parameter\s*=\s*["']?(\w+)["']?\s*>([\s\S]*?)(?:<\/parameter>|(?=<parameter\s*=)|$)/gi
  let pm: RegExpExecArray | null
  while ((pm = paramRe.exec(body)) !== null) {
    args[pm[1].toLowerCase()] = pm[2].trim()
  }

  if (Object.keys(args).length === 0) return null
  return { name, args }
}

const LEGACY_TOOL_ALIASES: Record<string, string> = {
  read: 'read_file',
  list: 'list_files',
  edit: 'str_replace',
  create: 'write_file',
  shell: 'run_command',
  finish: 'finish_task',
  search: 'search_workspace',
}

function readTagAttr(attrStr: string, key: string): string | null {
  const re = new RegExp(`\\b${key}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')
  const m = attrStr.match(re)
  const v = (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').trim()
  return v || null
}

function nestedTagValue(body: string, tag: string): string | null {
  const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i')
  const m = body.match(re)
  return m?.[1]?.trim() || null
}

function normalizeLegacyToolName(raw: string): string {
  const lower = raw.toLowerCase()
  return LEGACY_TOOL_ALIASES[lower] ?? lower
}

/**
 * Legacy pseudo-XML blocks weak models emit instead of native tool_calls:
 *   <read_file><path>start.bat</path></read_file>
 *   <read path="src/app.ts"/>
 *   <path>start.bat</path></read_file>  (broken opening tag)
 */
export function parseLegacyXmlToolCalls(text: string): ParsedToolCall[] {
  const out: ParsedToolCall[] = []

  const orphanRead = text.match(/<path>([\s\S]*?)<\/path>\s*<\/read_file>/i)
  if (orphanRead?.[1]?.trim()) {
    out.push({ name: 'read_file', args: { path: orphanRead[1].trim() } })
    return out
  }

  const selfClosingRe =
    /<(\w+)\b([^>]*?\bpath\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s/>]+))[^>]*)\/?>/gi
  let sm: RegExpExecArray | null
  while ((sm = selfClosingRe.exec(text)) !== null) {
    const name = normalizeLegacyToolName(sm[1] ?? '')
    if (name !== 'read_file' && name !== 'list_files') continue
    const path = (sm[3] ?? sm[4] ?? sm[5] ?? '').trim()
    if (path) out.push({ name, args: { path } })
  }
  if (out.length > 0) return out

  const blockRe =
    /<(\w+)\b([^>]*)>([\s\S]*?)<\/\1>/gi
  let m: RegExpExecArray | null
  while ((m = blockRe.exec(text)) !== null) {
    const rawName = m[1] ?? ''
    const name = normalizeLegacyToolName(rawName)
    const attrs = m[2] ?? ''
    const body = m[3] ?? ''

    if (name === 'read_file') {
      const path =
        readTagAttr(attrs, 'path') ??
        nestedTagValue(body, 'path') ??
        extractParameter(body, 'path')
      if (path) out.push({ name, args: { path } })
      continue
    }
    if (name === 'find_files') {
      const pattern =
        readTagAttr(attrs, 'pattern') ??
        nestedTagValue(body, 'pattern') ??
        extractParameter(body, 'pattern')
      if (pattern) out.push({ name, args: { pattern } })
      continue
    }
    if (name === 'list_files') {
      const path =
        readTagAttr(attrs, 'path') ??
        nestedTagValue(body, 'path') ??
        extractParameter(body, 'path') ??
        ''
      out.push({ name, args: path ? { path } : {} })
      continue
    }
    if (name === 'run_command') {
      const command =
        readTagAttr(attrs, 'command') ??
        nestedTagValue(body, 'command') ??
        extractParameter(body, 'command') ??
        body.trim()
      if (command) out.push({ name, args: { command } })
      continue
    }
    if (name === 'finish_task') {
      const summary =
        readTagAttr(attrs, 'summary') ??
        nestedTagValue(body, 'summary') ??
        extractParameter(body, 'summary') ??
        nestedTagValue(body, 'text') ??
        body.trim()
      if (summary) out.push({ name, args: { summary } })
      continue
    }
    if (name === 'write_file') {
      const path =
        readTagAttr(attrs, 'path') ??
        nestedTagValue(body, 'path') ??
        extractParameter(body, 'path')
      const content =
        nestedTagValue(body, 'content') ??
        extractParameter(body, 'content') ??
        contentFromBlock(body)
      if (path && content) out.push({ name, args: { path, content } })
    }
  }

  return out
}

/** Parse first recognizable text tool call (Gemma4, DSML, function=, legacy XML, write_file blocks). */
export function parseTextToolCalls(text: string): ParsedToolCall[] {
  const gemma = parseGemma4ToolCalls(text)
  if (gemma.length > 0) return gemma.slice(0, 1)

  const dsml = parseDsmlToolCalls(text)
  if (dsml.length > 0) return dsml

  const fn = parseFunctionFormatToolCall(text)
  if (fn) return [fn]

  const legacy = parseLegacyXmlToolCalls(text)
  if (legacy.length > 0) return legacy.slice(0, 1)

  const writes = parseAllXmlWriteFiles(text)
  if (writes.length > 0) {
    const w = writes[0]
    return [{ name: 'write_file', args: { path: w.path, content: w.content } }]
  }

  return []
}

/** Model output contains recognizable tool markup (not just prose). */
export function looksLikeExecutableToolMarkup(text: string): boolean {
  if (looksLikeGemma4ToolMarkup(text)) return true
  if (looksLikeDsmlToolMarkup(text)) return true
  if (/<path>[\s\S]*?<\/path>\s*<\/read_file>/i.test(text)) return true
  if (parseAllXmlWriteFiles(text).length > 0) return true
  if (/<(?:read_file|list_files|find_files|str_replace|finish_task|write_file|create|edit|search)\b/i.test(text)) {
    return true
  }
  return /<function\s*=\s*(?:write_file|create|read_file|read|list_files|list|find_files|str_replace|edit|search|finish_task|finish|run_command|shell)\b/i.test(
    text,
  )
}

/** True when model pasted tool tags that we cannot turn into executable calls. */
export function looksLikeBrokenToolXml(text: string): boolean {
  const hasWriteTag = /<(?:write_file|create)\b/i.test(text)
  const hasFunctionWrite = /<function\s*=\s*(?:write_file|create)\b/i.test(text)
  if (hasWriteTag || hasFunctionWrite) {
    return parseAllXmlWriteFiles(text).length === 0
  }

  if (looksLikeExecutableToolMarkup(text) && parseTextToolCalls(text).length === 0) {
    return true
  }

  return false
}

/** Strip pseudo-tool markup from visible assistant text. */
export function stripPseudoToolMarkup(s: string): string {
  let out = s

  out = out.replace(
    /<(?:read_file|read|find_files|list_files|list|run_command|shell|finish_task|finish|str_replace|edit)\b[^>]*>[\s\S]*?<\/(?:read_file|read|find_files|list_files|list|run_command|shell|finish_task|finish|str_replace|edit)>/gi,
    '',
  )
  out = out.replace(/<path>[\s\S]*?<\/path>\s*<\/read_file>/gi, '')
  out = out.replace(
    /<(?:read_file|read|find_files|list_files|run_command|shell)\b[^>]*\/?>/gi,
    '',
  )

  out = out.replace(/<function\s*=\s*[a-z_]+\s*>[\s\S]*?(?:<\/function>|$)/gi, '')
  out = out.replace(/<(?:write_file|create)\b[^>]*>[\s\S]*?<\/(?:write_file|create)>/gi, '')
  out = out.replace(/<(?:write_file|create)\b[^>]*>[\s\S]*$/i, '')
  out = out.replace(/<(?:str_replace|edit)\b[^>]*>[\s\S]*?(?:<\/(?:str_replace|edit)>|$)/gi, '')
  out = out.replace(/<parameter\s*=\s*["']?\w+["']?\s*>[\s\S]*?(?:<\/parameter>|$)/gi, '')

  return out.replace(/\n{3,}/g, '\n\n').trim()
}

/** Strip all text-based tool markup (Gemma4 + DSML + legacy XML). */
export function stripAllToolMarkup(s: string): string {
  return stripPseudoToolMarkup(stripGemma4Markup(stripDsmlMarkup(s)))
}
