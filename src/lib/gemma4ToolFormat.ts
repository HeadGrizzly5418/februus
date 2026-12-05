/**
 * Gemma 4 (Ollama) — token-based tool calls, not OpenAI JSON.
 *
 * Format:
 *   <|tool_call>call:write_file{path:<|"|>project/file.ext<|"|>,content:<|"|>...<|"|>}<|tool_call|>
 *
 * @see https://ai.google.dev/gemma/docs (control tokens)
 */
import type { ParsedToolCall } from './xmlToolFallback'
import { buildProtocol } from './agent/buildProtocol'

/** Recommended agent context for Gemma 4 12B on consumer GPUs. */
export const GEMMA4_NUM_CTX = 8192

/** Max completion tokens per agent round. */
export const GEMMA4_MAX_OUTPUT_TOKENS = 2048

/** Suggested sampling temperature for builder agent. */
export const GEMMA4_TEMPERATURE = 0.2

/**
 * Ollama stop sequences — halt right after a tool call closes.
 */
export const GEMMA4_TOOL_STOP_SEQUENCES = ['<|tool_call|>', '<tool_call|>'] as const

export function gemma4StopSequences(): string[] {
  return [...GEMMA4_TOOL_STOP_SEQUENCES]
}

const GEMMA4_CALL_OPEN = /<\|tool_call>\s*call:(\w+)\s*\{/gi
const GEMMA4_CALL_CLOSE = /\}\s*(?:<\|tool_call\|>|<tool_call\|>)/gi

/** Gemma 4 12B-it (not Gemma 3 / CodeGemma). */
export function isGemma4Model(model: string): boolean {
  const m = model.toLowerCase()
  if (/gemma-?3\b|gemma3|codegemma|palm-?gemma/i.test(m)) return false
  return /gemma-?4\b|gemma4/i.test(m)
}

/** Model uses Ollama native tools API (JSON schema → Ollama parses Gemma4 format). */
export function usesGemma4NativeOllamaTools(model: string, providerId?: string): boolean {
  return isGemma4Model(model) && providerId === 'ollama'
}

/** Model should use <|tool_call|> text protocol instead of native JSON tools. */
export function usesGemma4TextToolProtocol(model: string, providerId?: string): boolean {
  if (!isGemma4Model(model)) return false
  if (usesGemma4NativeOllamaTools(model, providerId)) return false
  if (providerId === 'ollama' || providerId === 'openai-compatible') return true
  return providerId === undefined
}

/** Extract the first full <|tool_call|>… line from model output (for chat history). */
export function extractGemma4CallLine(text: string): string {
  if (!text.includes('<|tool_call>')) return ''
  GEMMA4_CALL_OPEN.lastIndex = 0
  const m = GEMMA4_CALL_OPEN.exec(text)
  if (!m) return ''
  const startBody = m.index + m[0].length
  const tail = text.slice(startBody)
  const bodyEnd = findGemma4CallBodyEnd(tail)
  if (bodyEnd == null) return text.slice(m.index).trim().slice(0, 400)
  const closeMatch = tail.match(/\}\s*(?:<\|tool_call\|>|<tool_call\|>)/)
  const end =
    closeMatch?.index != null
      ? startBody + closeMatch.index + closeMatch[0].length
      : startBody + bodyEnd + 1
  return text.slice(m.index, end).trim()
}

function parseGemma4ArgBlock(body: string): Record<string, string> {
  const args: Record<string, string> = {}
  let pos = 0
  const trimmed = body.trim()
  while (pos < trimmed.length) {
    const rest = trimmed.slice(pos)
    const keyMatch = rest.match(/^(\w+)\s*:\s*<\|"\|>/)
    if (!keyMatch) break
    pos += (keyMatch.index ?? 0) + keyMatch[0].length
    const endMarker = '<|"|>'
    const endIdx = trimmed.indexOf(endMarker, pos)
    if (endIdx < 0) break
    args[keyMatch[1]] = trimmed.slice(pos, endIdx)
    pos = endIdx + endMarker.length
    const skip = trimmed.slice(pos).match(/^\s*,?\s*/)?.[0]
    if (skip) pos += skip.length
  }
  return args
}

/** Closing `}` index when Ollama stop truncates before `<|tool_call|>`. */
function findGemma4CallBodyEnd(tail: string): number | null {
  const closeMatch = tail.match(/\}\s*(?:<\|tool_call\|>|<tool_call\|>)/)
  if (closeMatch?.index != null) return closeMatch.index
  const lastBrace = tail.lastIndexOf('}')
  return lastBrace >= 0 ? lastBrace : null
}

function normalizeGemma4Args(name: string, raw: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = { ...raw }
  if (name === 'run_command') {
    if (!out.command && out.bash) out.command = out.bash
    if (!out.command && out.cmd) out.command = out.cmd
    delete out.bash
    delete out.cmd
  }
  if (name === 'finish_task') {
    if (!out.summary && out.status) out.summary = out.status
    if (!out.summary && out.message) out.summary = out.message
    delete out.status
    delete out.message
  }
  return out
}

/** Extract tool calls from Gemma 4 control-token output. */
export function parseGemma4ToolCalls(text: string): ParsedToolCall[] {
  const out: ParsedToolCall[] = []
  if (!text.includes('<|tool_call>')) return out

  let m: RegExpExecArray | null
  GEMMA4_CALL_OPEN.lastIndex = 0
  while ((m = GEMMA4_CALL_OPEN.exec(text)) !== null) {
    const name = m[1]
    const startBody = m.index + m[0].length
    const tail = text.slice(startBody)
    const bodyEnd = findGemma4CallBodyEnd(tail)
    if (bodyEnd == null) continue
    const body = tail.slice(0, bodyEnd)
    const args = normalizeGemma4Args(name, parseGemma4ArgBlock(body))
    if (name === 'write_file' && args.path && args.content) {
      out.push({ name, args })
    } else if (name === 'str_replace' && args.path && args.old_string != null && args.new_string != null) {
      out.push({ name, args })
    } else if (name === 'read_file' && args.path) {
      out.push({ name, args })
    } else if (name === 'run_command' && args.command) {
      out.push({ name, args })
    } else if (name === 'finish_task' && args.summary) {
      out.push({
        name,
        args: { summary: args.summary },
      })
    }
  }
  return out
}

export function looksLikeGemma4ToolMarkup(text: string): boolean {
  return /<\|tool_call>\s*call:\w+/i.test(text)
}

export function stripGemma4Markup(text: string): string {
  let out = text
  out = out.replace(/<\|think\|>[\s\S]*?(?:<\|turn\|>|<turn\|>|$)/gi, '')
  out = out.replace(/<\|turn\|>[\s\S]*?<\|think\|>[\s\S]*?(?:<turn\|>|<\|turn\|>|$)/gi, '')
  out = out.replace(/<\|tool_call>\s*call:\w+\{[\s\S]*?\}\s*(?:<\|tool_call\|>|<tool_call\|>)/gi, '')
  out = out.replace(/<\|turn\|>|<turn\|>/gi, '')
  return out.replace(/\n{3,}/g, '\n\n').trim()
}

export interface Gemma4ProtocolInput {
  profile: 'create' | 'edit'
  taskSummary: string
  projectRoot: string | null
  /** save_plan = только tasks.md; run_step = один шаг из плана */
  phase?: 'save_plan' | 'run_step' | 'full'
}

/**
 * System protocol tuned for Gemma 4 control-token tool calls.
 * Стек-нейтрально: обёртка над универсальным buildProtocol.
 */
export function buildGemma4AgentProtocol(input: Gemma4ProtocolInput): string {
  return buildProtocol({
    profile: input.profile,
    taskSummary: input.taskSummary,
    projectRoot: input.projectRoot,
    phase: input.phase ?? 'full',
    toolFormat: 'text-token',
    tools: resolveGemma4ToolNames(input.phase ?? 'full', input.profile === 'create'),
  })
}

/**
 * Native Ollama tools — стек-нейтрально, обёртка над buildProtocol.
 */
export function buildGemma4NativeAgentProtocol(input: Gemma4ProtocolInput): string {
  return buildProtocol({
    profile: input.profile,
    taskSummary: input.taskSummary,
    projectRoot: input.projectRoot,
    phase: input.phase ?? 'full',
    toolFormat: 'native',
    tools: resolveGemma4ToolNames(input.phase ?? 'full', input.profile === 'create'),
  })
}

/** Какие инструменты доступны в каждой фазе/профиле. */
function resolveGemma4ToolNames(phase: string, createOnly: boolean): string[] {
  if (phase === 'save_plan') return ['write_file', 'finish_task']
  if (createOnly) return ['write_file', 'str_replace', 'run_command', 'finish_task']
  return ['write_file', 'str_replace', 'read_file', 'run_command', 'finish_task']
}

export function gemma4OllamaProviderOptions(opts?: { nativeTools?: boolean }): Record<string, Record<string, unknown>> {
  const native = opts?.nativeTools ?? false
  if (native) {
    return {
      ollama: {
        options: {
          num_ctx: GEMMA4_NUM_CTX,
          temperature: GEMMA4_TEMPERATURE,
          num_predict: 4096,
        },
      },
      openai: {
        reasoning_effort: 'none',
      },
    }
  }
  return {
    ollama: {
      options: {
        num_ctx: GEMMA4_NUM_CTX,
        temperature: GEMMA4_TEMPERATURE,
        num_predict: GEMMA4_MAX_OUTPUT_TOKENS,
        stop: gemma4StopSequences(),
      },
    },
  }
}

/** Model dumped code in chat instead of <|tool_call|>. */
export function looksLikeProseCodeDump(text: string): boolean {
  const t = text.trim()
  if (/<!DOCTYPE\s+html/i.test(t) || /<html[\s>]/i.test(t)) return t.length >= 30
  if (t.length < 80) return false
  return (
    /```(?:\w+)?\s*\n/i.test(t) ||
    (t.length > 600 && /(?:function\s|const\s|import\s|def\s|fn\s|pub\s|impl\s|class\s)/i.test(t))
  )
}

/** Rescue write_file when Gemma outputs HTML in prose (common on round 1). */
export function extractHtmlBootstrap(text: string): { path: string; content: string } | null {
  const fence = text.match(/```(?:html)?\s*\n([\s\S]*?)```/i)
  let html = fence?.[1]?.trim()
  if (!html) {
    const doc = text.match(/<!DOCTYPE[\s\S]*?<\/html>/i)
    html = doc?.[0]?.trim()
  }
  if (!html) {
    const bare = text.match(/<html[\s\S]*?<\/html>/i)
    html = bare?.[0]?.trim()
  }
  if (!html || html.length < 40) return null
  const path = /landing|лендинг/i.test(text) ? 'landing/index.html' : 'index.html'
  return { path, content: html }
}
