/** In-progress tool XML visible while the model is still streaming. */
import { extractParameter } from './xmlToolFallback'
import { looksLikeDsmlToolMarkup, normalizeDsmlTags } from './dsmlToolFallback'

export interface StreamingToolPreview {
  tool: string
  label: string
  target?: string
  preview: string
  status: 'running'
}

const WRITE_RE = /<(?:write_file|create)\b([^>]*)>([\s\S]*)$/i
const STR_REPLACE_RE = /<(?:str_replace|edit)\b([^>]*)>([\s\S]*)$/i
const FUNCTION_WRITE_RE = /<function\s*=\s*(?:write_file|create)\s*>([\s\S]*)$/i
const DSML_INVOKE_RE = /<dsml:invoke\b([^>]*)>/i

function readNameAttr(attrs: string): string | undefined {
  const m = attrs.match(/\bname\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i)
  return m?.[1] ?? m?.[2] ?? m?.[3]
}

function readPathAttr(attrs: string): string | undefined {
  const m = attrs.match(/\bpath\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i)
  return m?.[1] ?? m?.[2] ?? m?.[3]
}

/** Detect partially streamed tool tags at the end of assistant text. */
export function extractStreamingToolPreviews(content: string): StreamingToolPreview[] {
  const out: StreamingToolPreview[] = []

  if (looksLikeDsmlToolMarkup(content)) {
    const normalized = normalizeDsmlTags(content)
    const invoke = normalized.match(DSML_INVOKE_RE)
    if (invoke) {
      const tool = (readNameAttr(invoke[1] ?? '') ?? 'tool').toLowerCase()
      const path = extractParameter(normalized, 'path') ?? undefined
      out.push({
        tool,
        label: tool === 'read_file' ? 'Reading' : tool === 'write_file' ? 'Writing' : 'Working',
        target: path,
        preview: invoke[0],
        status: 'running',
      })
      return out
    }
  }

  const fnWrite = content.match(FUNCTION_WRITE_RE)
  if (fnWrite) {
    const body = fnWrite[1] ?? ''
    out.push({
      tool: 'write_file',
      label: 'Writing',
      target: extractParameter(body, 'path') ?? undefined,
      preview: fnWrite[0],
      status: 'running',
    })
    return out
  }

  const write = content.match(WRITE_RE)
  if (write) {
    out.push({
      tool: 'write_file',
      label: 'Writing',
      target: readPathAttr(write[1] ?? ''),
      preview: write[0],
      status: 'running',
    })
    return out
  }

  const edit = content.match(STR_REPLACE_RE)
  if (edit) {
    out.push({
      tool: 'str_replace',
      label: 'Editing',
      target: readPathAttr(edit[1] ?? ''),
      preview: edit[0],
      status: 'running',
    })
    return out
  }

  return out
}

/** Remove in-progress tool XML tails so prose/typewriter only shows human text. */
export function stripStreamingToolTail(content: string): string {
  let out = content
  if (looksLikeDsmlToolMarkup(out)) {
    out = normalizeDsmlTags(out)
      .replace(/<dsml:tool_calls\b[^>]*>[\s\S]*$/i, '')
      .replace(/<dsml:invoke\b[^>]*>[\s\S]*$/i, '')
      .replace(/<dsml:parameter\b[^>]*>[\s\S]*$/i, '')
  }
  return out
    .replace(/<function\s*=\s*[a-z_]+\s*>[\s\S]*$/i, '')
    .replace(/<parameter\s*=\s*["']?\w+["']?\s*>[\s\S]*$/i, '')
    .replace(/<(?:write_file|create|str_replace|edit)\b[^>]*>[\s\S]*$/i, '')
    .replace(
      /<(?:read_file|read|list_files|list|find_files|search_workspace|search|find_symbol|run_command|shell|delete_path|delete|finish_task|finish)\b[^>]*\/?>\s*$/i,
      '',
    )
    .trim()
}
