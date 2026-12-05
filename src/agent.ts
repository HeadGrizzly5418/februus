/**
 * Stream parser for the simple XML-tag tool protocol used by Februus agent mode.
 *
 * Tolerant parser: handles common model mistakes:
 *  - </finish> instead of <finish>text</finish>  → treated as <finish>done</finish>
 *  - <create path=file.html> without quotes      → path attr parsed without quotes
 *  - <create file.html> without path=            → first word-like value used as path
 *  - Markdown code fences inside body stripped   → ```html ... ``` removed
 *  - Binary file extensions (.png/.jpg/.gif)     → rejected with helpful error
 *  - Special tokens (DeepSeek/Qwen/ChatML)       → stripped via stripSpecialTokens
 */

/**
 * Strip model-specific special tokens that leak into output when the model
 * misbehaves under stress (e.g. small quantized models with full context).
 * Common offenders:
 *  - DeepSeek:  <｜begin▁of▁sentence｜>, <｜end▁of▁sentence｜>, <｜User｜>, <｜Assistant｜>
 *  - ChatML:    <|im_start|>, <|im_end|>, <|endoftext|>
 *  - Qwen:      <|fim_prefix|>, <|fim_middle|>, <|fim_suffix|>, <|repo_name|>, <|file_sep|>
 *  - Llama:     <|begin_of_text|>, <|end_of_text|>, <|start_header_id|>
 */
export function stripSpecialTokens(s: string): string {
  // Match anything between <| ... |> or <｜ ... ｜> (full-width pipe used by DeepSeek)
  return s
    .replace(/<\|[^|<>]{1,40}\|>/g, '')
    .replace(/<｜[^｜<>]{1,40}｜>/g, '')
    .replace(/<\u2502[^\u2502<>]{1,40}\u2502>/g, '')
}

/**
 * Удалить «сиротские» закрывающие теги тулов из видимой части стрима.
 * Используется в agentLoop ТОЛЬКО для visible-message rendering — модель
 * иногда пишет `</read>` или `</list>` «на воздух» (без открывающего)
 * после успешного выполнения тула. Эти теги парсер игнорирует, но
 * пользователь видит их в чате как мусор (см. репорт про `</read>` в
 * нижней части сообщения).
 *
 * НЕ применяется в `parseFirstTag` — там полная семантика обработки
 * закрывающих тегов нужна (например, `</finish>` без открытия → finish:done).
 */
/**
 * Удалить «сиротские» tool-tag-фрагменты из визибл-сообщения.
 * Используется ТОЛЬКО для visible-content render (не в parseFirstTag).
 *
 * Слабые модели (gpt-5.4-nano и подобные) после успешного `<finish>`
 * иногда продолжают строчить мусор: ещё один `<skill_save>...</skill_save>`,
 * `<finish>итог</finish>`, сырой текст «итог» и т.п. Если visible
 * содержит ЛЮБЫЕ из открывающих/закрывающих tool-тегов — их и всё что
 * между ними считаем «системным» и вырезаем.
 *
 * Правила (применяются в один проход, идемпотентно):
 *  1) Парные `<tool ...>...</tool>` целиком удаляются.
 *  2) Сиротские `</tool>` удаляются.
 *  3) Сиротские `<tool ...>` (без закрытия) и весь хвост после них —
 *     удаляются, потому что это незакрытый тег, который мы не успели
 *     обработать (модель его не закрыла или продолжила писать что-то
 *     постороннее).
 */
const TOOL_NAMES =
  '(?:search|find_symbol|read|list|edit|create|delete|note|finish|plan_exit|task|memory_save|memory_recall|skill_save|skill_update|skill_list)'

const PAIRED_TAG_RE = new RegExp(
  `<${TOOL_NAMES}\\b[^>]*>[\\s\\S]*?<\\/${TOOL_NAMES}\\s*>`,
  'gi',
)
const SELF_CLOSING_RE = new RegExp(
  `<${TOOL_NAMES}\\b[^>]*\\/>`,
  'gi',
)
const ORPHAN_CLOSE_RE = new RegExp(`<\\/${TOOL_NAMES}\\s*>`, 'gi')
const ORPHAN_OPEN_TAIL_RE = new RegExp(
  `<${TOOL_NAMES}\\b[\\s\\S]*$`,
  'i',
)

export function stripOrphanCloseTags(s: string): string {
  // 1) Сначала вырезаем все парные `<x>...</x>` (включая пары с
  //    одинаковым тегом или вложенные). Регекс non-greedy — берёт
  //    ближайший закрывающий.
  let out = s.replace(PAIRED_TAG_RE, '')
  // 2) Самозакрывающиеся `<x .../>`.
  out = out.replace(SELF_CLOSING_RE, '')
  // 3) Сиротские закрывающие `</x>`.
  out = out.replace(ORPHAN_CLOSE_RE, '')
  // 4) Сиротский открывающий тег и весь хвост после него — модель
  //    не закрыла тег, всё что после него считаем мусором.
  out = out.replace(ORPHAN_OPEN_TAIL_RE, '')
  return out
}

/**
 * Detect garbage/hallucination patterns. When a weak model breaks under load,
 * it often starts emitting unrelated training data: math problems, Q&A pairs,
 * unrelated code in different languages.
 * Returns true if the buffer looks like it's no longer relevant to the task.
 */
export function looksLikeHallucination(s: string): boolean {
  // Stripped text for analysis
  const stripped = stripSpecialTokens(s)

  // Heuristic 1: model started emitting "Question:" / "Answer:" Q&A blocks
  // (very common when DeepSeek leaks training data).
  if (/\b(Question|Answer)\s*:/i.test(stripped) && /\b(Question|Answer)\s*:/i.test(stripped.slice(50))) {
    return true
  }

  // Heuristic 2: math LaTeX expressions appearing without prior math context
  // (e.g. \sqrt{x}, \frac{a}{b}, \infty)
  const mathHits =
    (stripped.match(/\\sqrt|\\frac|\\infty|\\geq|\\leq|\\quad|\\boxed|\\text/g) ?? []).length
  if (mathHits >= 3) return true

  // Heuristic 3: repeated "Question/Answer" pattern alone is enough.
  return false
}

export type ToolCall =
  | { kind: 'search'; query: string; glob?: string }
  | { kind: 'find_files'; pattern: string; glob?: string }
  | { kind: 'find_symbol'; name: string }
  | { kind: 'read'; path: string }
  | { kind: 'list'; path?: string }
  | { kind: 'edit'; path: string; content: string }
  | { kind: 'replace'; path: string; old: string; new: string; taskId?: number }
  | { kind: 'create'; path: string; content: string }
  | { kind: 'delete'; path: string }
  | { kind: 'note'; text: string }
  | { kind: 'finish'; text: string }
  | { kind: 'plan_exit' }
  | { kind: 'task'; subagent_type: string; prompt: string; description: string }
  // v0.9 — Memory + Skills + Self-Learning (additive, REQ 21.4).
  | { kind: 'memory_save'; key: string; content: string }
  | { kind: 'memory_recall'; key: string }
  | {
      kind: 'skill_save'
      name: string
      category: string
      tags: string[]
      description: string
      body: string
    }
  | { kind: 'skill_update'; name: string; category: string; body: string }
  | { kind: 'skill_list'; category?: string }
  // v0.11 — Shell execution for full IDE capability.
  | { kind: 'shell'; command: string }
  | { kind: 'open_url'; url: string }
  | {
      kind: 'graph_query'
      action: 'overview' | 'search' | 'neighbors' | 'path' | 'explain'
      query?: string
      node?: string
      from?: string
      to?: string
    }

const SELF_CLOSING = [
  'search',
  'find_files',
  'find_symbol',
  'read',
  'list',
  'delete',
  'plan_exit',
  // v0.9 additions — order preserves existing branches first (REQ 21.4).
  'memory_save',
  'memory_recall',
  'skill_update',
  'skill_list',
  // v0.11 — shell execution.
  'shell',
] as const
const WITH_BODY = [
  'edit',
  'create',
  'note',
  'finish',
  'task',
  // v0.9 additions — order preserves existing branches first (REQ 21.4).
  'memory_save',
  'skill_save',
  'skill_update',
] as const

type SelfClosing = typeof SELF_CLOSING[number]
type WithBody = typeof WITH_BODY[number]

/**
 * Try to parse the FIRST complete tool tag from buffer.
 * Returns { call, end } or null if no complete tag yet.
 */
export function parseFirstTag(buf: string): { call: ToolCall; start: number; end: number } | null {
  // Strip special tokens before analysis (DeepSeek, Qwen, etc. can leak them).
  buf = stripSpecialTokens(buf)

  // Handle </finish> — model sometimes writes closing tag alone, **в начале
  // ответа**. БЕЗ multiline-flag: иначе любая строка, начинающаяся с
  // `</finish>` где-то в середине prose, триггерит finish и агент завершает
  // работу с пустым «✓ Готово».
  const bareClose = /^\s*<\/finish\s*>/i.exec(buf)
  if (bareClose) {
    return {
      call: { kind: 'finish', text: 'done' },
      start: bareClose.index,
      end: bareClose.index + bareClose[0].length,
    }
  }

  // Handle </edit> or </create> appearing alone в самом начале.
  const bareEditClose = /^\s*<\/(edit|create)\s*>/i.exec(buf)
  if (bareEditClose) {
    return {
      call: { kind: 'finish', text: 'done' },
      start: bareEditClose.index,
      end: bareEditClose.index + bareEditClose[0].length,
    }
  }

  // Handle model writing HTML/code OUTSIDE of tags — common with qwen2.5-coder.
  // Pattern: model writes "Создаем файл index.html\n```html\n<!DOCTYPE...```"
  // We detect this and wrap it as a create/edit for the last mentioned file.
  //
  // CRITICAL: skip fence-fallback if there's an open <create>/<edit> tag in
  // the buffer — fences inside HTML/CSS/JS code (e.g. backticks in template
  // literals or markdown comments) would otherwise hijack parsing.
  const hasOpenMutationTag = /<(create|edit)\b[^>]*>/i.test(buf)
  const fenceMatch = !hasOpenMutationTag
    ? /```(?:html|css|js|javascript|typescript|ts|jsx|tsx|json|xml)?\s*\n([\s\S]+?)```/i.exec(buf)
    : null
  if (fenceMatch && fenceMatch.index !== undefined) {
    const fenceLang = (buf.slice(fenceMatch.index).match(/^```(\w+)/) ?? [])[1]?.toLowerCase() ?? ''
    // Map language to default extension.
    const langToExt: Record<string, string> = {
      html: 'html', css: 'css', js: 'js', javascript: 'js',
      ts: 'ts', typescript: 'ts', jsx: 'jsx', tsx: 'tsx', json: 'json',
    }
    const defaultExt = langToExt[fenceLang] ?? 'html'

    // Look for a filename in the text IMMEDIATELY before the fence (within 200 chars).
    const before = buf.slice(Math.max(0, fenceMatch.index - 200), fenceMatch.index)
    // Match filename with correct extension first, then any filename.
    const extPattern = new RegExp(`[\\w./\\\\-]+\\.${defaultExt}`, 'i')
    const anyFilePattern = /[\w./\\-]+\.(?:html|css|js|ts|jsx|tsx|json|xml|txt)/i
    const fileMatch = before.match(extPattern) ?? before.match(anyFilePattern)
    const filePath = fileMatch?.[0] ?? `index.${defaultExt}`

    const content = fenceMatch[1]
    return {
      call: { kind: 'edit', path: filePath, content },
      start: fenceMatch.index,
      end: fenceMatch.index + fenceMatch[0].length,
    }
  }

  // Self-closing tags: <name attrs/>
  for (const name of SELF_CLOSING) {
    const re = new RegExp(`<${name}\\b([^>]*?)/>`, 'i')
    const m = re.exec(buf)
    if (m) {
      const attrs = parseAttrs(m[1] ?? '', name)
      const call = buildSelfClosing(name, attrs)
      if (call) return { call, start: m.index, end: m.index + m[0].length }
    }
  }

  // Tags with body: <name attrs>body</name>
  for (const name of WITH_BODY) {
    const re = new RegExp(`<${name}\\b([^>]*)>([\\s\\S]*?)</${name}>`, 'i')
    const m = re.exec(buf)
    if (m) {
      const attrs = parseAttrs(m[1] ?? '', name)
      const body = stripCodeFences(m[2] ?? '')
      const call = buildWithBody(name, attrs, body)
      if (call) return { call, start: m.index, end: m.index + m[0].length }
    }
  }

  return null
}

/**
 * Parse attributes from a tag's attribute string.
 * Handles:
 *  - key="value"  (standard)
 *  - key='value'  (single quotes)
 *  - key=value    (unquoted, stops at space or >)
 *  - <create path/to/file.html>  (path as first positional arg, no key=)
 */
function parseAttrs(s: string, tagName: string): Record<string, string> {
  const out: Record<string, string> = {}
  const trimmed = s.trim()

  // Standard: key="value" or key='value'
  const re = /(\w[\w-]*)\s*=\s*"([^"]*)"|(\w[\w-]*)\s*=\s*'([^']*)'|(\w[\w-]*)\s*=\s*([^\s>"']+)/g
  let m
  while ((m = re.exec(trimmed))) {
    const key = m[1] ?? m[3] ?? m[5]
    const val = m[2] ?? m[4] ?? m[6] ?? ''
    if (key) out[key] = val
  }

  // Fallback for nested double quotes: command="value with "quotes" inside"
  // Standard regex stops at first inner quote. Lenient regex grabs from first
  // `"` to LAST `"` in the string (greedy `.*`), which handles Windows paths
  // like cd /d "D:\test teleggram\my-app" && npm install.
  if (!out.command) {
    const cmdNested = trimmed.match(/command\s*=\s*"(.+)"/)
    if (cmdNested) out.command = cmdNested[1].replace(/"\s*$/, '')
  }
  if (!out.path) {
    const pathMatch = trimmed.match(/path\s*=\s*"(.+)"/)
    if (pathMatch) out.path = pathMatch[1].replace(/"\s*$/, '')
  }

  // Fallback: if no 'path' attr found but tag needs one, try to extract
  // a path-like value from the raw attribute string.
  if (!out.path && (tagName === 'create' || tagName === 'edit' || tagName === 'read' || tagName === 'delete')) {
    // Match something that looks like a file path: contains . or /
    const pathLike = trimmed.match(/([^\s"'=<>]+[./][^\s"'=<>]*)/)
    if (pathLike) out.path = pathLike[1]
  }

  return out
}

/**
 * Strip markdown code fences from body content.
 * Model often wraps HTML in ```html ... ``` blocks.
 */
function stripCodeFences(body: string): string {
  // Remove opening fence: ```html, ```css, ```js, ``` etc.
  let s = body.replace(/^```[\w]*\s*\n?/m, '')
  // Remove closing fence
  s = s.replace(/\n?```\s*$/m, '')
  return s
}

function buildSelfClosing(name: SelfClosing, attrs: Record<string, string>): ToolCall | null {
  switch (name) {
    case 'search':
      if (!attrs.query) return null
      return {
        kind: 'search',
        query: attrs.query,
        glob: attrs.glob?.trim() || undefined,
      }
    case 'find_files': {
      const pattern = (attrs.pattern ?? attrs.query ?? '').trim()
      if (!pattern) return null
      return {
        kind: 'find_files',
        pattern,
        glob: attrs.glob?.trim() || undefined,
      }
    }
    case 'find_symbol':
      if (!attrs.name) return null
      return { kind: 'find_symbol', name: attrs.name }
    case 'read':
      if (!attrs.path) return null
      return { kind: 'read', path: attrs.path }
    case 'list':
      return { kind: 'list', path: attrs.path?.trim() || undefined }
    case 'plan_exit':
      return { kind: 'plan_exit' }
    case 'delete':
      if (!attrs.path) return null
      return { kind: 'delete', path: attrs.path }
    // v0.9 — Memory + Skills additions (REQ 5.1, 6.1, 13.1, 14.1).
    case 'memory_save':
      if (!attrs.key) return null
      return { kind: 'memory_save', key: attrs.key, content: attrs.content ?? '' }
    case 'memory_recall':
      if (!attrs.key) return null
      return { kind: 'memory_recall', key: attrs.key }
    case 'skill_update':
      if (!attrs.name || !attrs.category) return null
      return {
        kind: 'skill_update',
        name: attrs.name,
        category: attrs.category,
        body: attrs.patch ?? '',
      }
    case 'skill_list':
      return attrs.category
        ? { kind: 'skill_list', category: attrs.category }
        : { kind: 'skill_list' }
    // v0.11 — Shell execution.
    case 'shell':
      if (!attrs.command) return null
      return { kind: 'shell', command: attrs.command }
  }
}

function buildWithBody(name: WithBody, attrs: Record<string, string>, body: string): ToolCall | null {
  switch (name) {
    case 'edit':
      if (!attrs.path) return null
      return { kind: 'edit', path: attrs.path, content: body }
    case 'create':
      if (!attrs.path) return null
      return { kind: 'create', path: attrs.path, content: body }
    case 'note':
      return { kind: 'note', text: body.trim() }
    case 'finish':
      return { kind: 'finish', text: body.trim() || 'done' }
    case 'task':
      return {
        kind: 'task',
        subagent_type: attrs.subagent_type || attrs.agent || 'general',
        prompt: body.trim() || attrs.prompt || '',
        description: attrs.description || '',
      }
    // v0.9 — Memory + Skills additions (REQ 5.1, 12.1, 12.2, 13.1).
    case 'memory_save':
      if (!attrs.key) return null
      return { kind: 'memory_save', key: attrs.key, content: body }
    case 'skill_save': {
      if (!attrs.name || !attrs.category) return null
      const tags = (attrs.tags ?? '')
        .split(',')
        .map((t) => t.trim())
        .filter((t) => t.length > 0)
      return {
        kind: 'skill_save',
        name: attrs.name,
        category: attrs.category,
        tags,
        description: attrs.description ?? '',
        body,
      }
    }
    case 'skill_update':
      if (!attrs.name || !attrs.category) return null
      return {
        kind: 'skill_update',
        name: attrs.name,
        category: attrs.category,
        body,
      }
  }
}

/**
 * Returns true if the partial buffer looks like it contains the start of a tag
 * or code fence but it's not yet complete.
 */
export function looksLikePartialTag(buf: string): boolean {
  // Partial XML tag
  const lt = buf.lastIndexOf('<')
  if (lt >= 0) {
    const after = buf.slice(lt)
    if (/^<\/?(search|read|list|edit|create|delete|note|finish|plan_exit|task)\b/i.test(after) && !after.includes('>')) {
      return true
    }
  }
  // Partial code fence — model started ``` but hasn't closed it yet
  const fenceStart = buf.lastIndexOf('```')
  if (fenceStart >= 0) {
    const afterFence = buf.slice(fenceStart)
    // If there's only one ``` (opening) and no closing, it's partial
    const fenceCount = (buf.match(/```/g) ?? []).length
    if (fenceCount % 2 === 1) return true
  }
  return false
}

/**
 * v0.9 — Skill-metadata low-temperature override (REQ 16).
 *
 * Looks at the start of the streaming buffer and decides if a low-temperature
 * override should be passed to streamChat. Single source of truth for the
 * temperature rule (REQ 16.3).
 *
 * Returns `{ temperature: 0.2 }` when `buf.trimStart()` starts with
 * `<skill_save` or `<skill_update` (REQ 16.1). Otherwise returns `undefined`
 * so the provider's default temperature is used (REQ 16.2).
 */
export function kwargsForTagPrefix(buf: string): Record<string, unknown> | undefined {
  const trimmed = buf.trimStart()
  if (trimmed.startsWith('<skill_save') || trimmed.startsWith('<skill_update')) {
    return { temperature: 0.2 }
  }
  return undefined
}
