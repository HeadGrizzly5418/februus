import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Copy, Check } from 'lucide-react'
import { memo, useState } from 'react'
import { EditPreview } from './EditPreview'
import { SpecProgress } from './SpecProgress'
import { parseTasksMd } from '../lib/spec/specRunner'
import { stripDsmlMarkup } from '../lib/dsmlToolFallback'
import { openUrlInBrowser } from '../lib/openUrl'
import type { AgentMode } from '../types'

interface Props {
  content: string
  /** When provided, code blocks with file paths render as applyable edits. */
  messageId?: string
  conversationId?: string
  /** When true, the Apply button is hidden (stream not finished yet). */
  streaming?: boolean
  /** When set to 'build', code blocks are rendered as plain code without
   *  Apply buttons. Build mode communicates exclusively via XML tool tags;
   *  any free-form code block in the message body is informational only. */
  mode?: AgentMode
}

export const Markdown = memo(function Markdown({ content, messageId, conversationId, streaming, mode }: Props) {
  // Sanitize: model output may contain raw <create>/<edit>/<tool_call>
  // XML tags that are tool calls (handled separately by the agent loop).
  // Strip them from the visible markdown so they don't render as junk text.
  // Раньше чистка работала только в build-режиме, из-за чего сырые
  // `<tool_call>` всё равно протекали в чат. Чистим всегда — обычный текст
  // эти теги не использует, так что безопасно.
  const safeContent = stripAgentToolTags(content)
  return (
    <div className="prose-chat">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          // react-markdown wraps a code block in <p> when it appears alone in a
          // paragraph node. Our CodeBlock/EditPreview render <div>/<pre>, which
          // are not valid descendants of <p>. Render <p> as a fragment when any
          // child is a block-level element.
          //
          // We always render <p> as a <div> so that block-level children
          // (CodeBlock / EditPreview / pre) never produce invalid DOM nesting.
          // Styling stays the same because `.prose-chat p` and `.prose-chat div`
          // share the same paragraph margins through the markdown class.
          p({ children, ...props }: any) {
            return (
              <div {...props} className="prose-chat-paragraph">
                {children}
              </div>
            )
          },
          a({ href, children, ...props }: any) {
            const h = typeof href === 'string' ? href : ''
            const external = /^https?:\/\//i.test(h)
            if (!external) {
              return (
                <a href={h} {...props}>
                  {children}
                </a>
              )
            }
            return (
              <a
                href={h}
                {...props}
                className="text-accent hover:underline cursor-pointer"
                title="Открыть в браузере"
                onClick={(e) => {
                  e.preventDefault()
                  void openUrlInBrowser(h)
                }}
              >
                {children}
              </a>
            )
          },
          code({ inline, className, children, ...props }: any) {
            if (inline) {
              return (
                <code className={className} {...props}>
                  {children}
                </code>
              )
            }
            const match = /language-([^\s]+)/.exec(className ?? '')
            const meta = (props as any).node?.data?.meta as string | undefined
            const lang = match?.[1] ?? ''
            const text = String(children).replace(/\n$/, '')

            // Если модель кладёт обычный markdown в ```text … ``` — это
            // проблема обучающих данных некоторых моделей (gpt-5-nano,
            // glm-4.7). Они оборачивают весь ответ в plain-text-блок,
            // поэтому юзер видит дикие звёздочки `**bold**`. Рендерим
            // содержимое как обычный prose-блок, чтобы Markdown работал.
            const langClean = cleanLang(lang).toLowerCase()
            const isPlainTextLang =
              langClean === 'text' ||
              langClean === 'plain' ||
              langClean === 'plaintext' ||
              langClean === 'txt'
            const isLikelyMarkdown =
              isPlainTextLang &&
              /(\*\*[^*]+\*\*|^\s*[-*]\s|^#{1,3}\s|`[^`]+`)/m.test(text)
            if (isLikelyMarkdown) {
              return (
                <div className="prose-chat-paragraph">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
                </div>
              )
            }

            // Detect a file path — check multiple sources
            const filePath = detectFilePath(lang, meta, text, content)

            // Special case: tasks.md content — render as SpecProgress.
            const looksLikeTasks =
              filePath?.endsWith('tasks.md') ||
              /^#\s*Tasks?\b/im.test(text.slice(0, 100))
            if (looksLikeTasks && /-\s*\[[x ~!]\]/i.test(text)) {
              const parsed = parseTasksMd(text)
              if (parsed.tasks.length > 0) {
                const title = filePath
                  ? `Spec: ${filePath.replace('.februus/specs/', '').replace('/tasks.md', '')}`
                  : 'Tasks'
                return <SpecProgress title={title} tasks={parsed.tasks} />
              }
            }

            // Both Plan and Build are tool-driven: Plan is strictly read-only,
            // Build writes via tools. So a code block inside the assistant
            // message body is INFORMATIONAL and must never be auto-written to
            // disk. (A pathless ```text fence in a plan summary used to be
            // mis-saved as a bogus "file.txt".) Apply is offered only outside
            // these modes and only when the model gave an EXPLICIT file path —
            // никаких inferDefaultPath-догадок.
            // Chat = discussion only: code blocks are informational, never
            // offer Apply (would bypass the Chat→Build flow). Plan/Build are
            // tool-driven, so a fence in the body is also informational.
            const isToolDrivenMode =
              mode === 'build' || mode === 'plan' || mode === 'chat'
            const shouldShowApply =
              !isToolDrivenMode &&
              !!filePath &&
              !!messageId &&
              !!conversationId &&
              text.split('\n').length >= 3
            if (shouldShowApply && filePath) {
              return (
                <EditPreview
                  rawPath={filePath}
                  language={cleanLang(lang)}
                  content={text}
                  messageId={messageId}
                  conversationId={conversationId}
                  streaming={streaming}
                />
              )
            }

            // Тривиальный fenced-блок: одна короткая строка без указания
            // пути к файлу. Модели часто оборачивают короткие токены
            // (`package.json`, `sqlite3`, `client/`) в ```text … ```, из-за
            // чего в чате появлялась громоздкая карточка «text · Копировать»
            // ради одного слова. Рендерим как обычный inline-`code` — чисто
            // и аккуратно, как в opencode/cursor.
            const isTrivialSnippet =
              !filePath &&
              !text.includes('\n') &&
              text.trim().length > 0 &&
              text.trim().length <= 40
            if (isTrivialSnippet) {
              return <code>{text.trim()}</code>
            }

            return <CodeBlock lang={lang} code={text} meta={meta} />
          },
        }}
      >
        {safeContent}
      </ReactMarkdown>
    </div>
  )
})

function cleanLang(lang: string): string {
  return lang.split(/\s+/)[0] || ''
}

/**
 * Recursively flatten React children to a plain string.
 * Used to detect whether a `<code>` element wraps a multi-line fenced block
 * (newline present) vs a single-line inline snippet.
 */
function childrenToString(children: unknown): string {
  if (children == null || typeof children === 'boolean') return ''
  if (typeof children === 'string' || typeof children === 'number') return String(children)
  if (Array.isArray(children)) return children.map(childrenToString).join('')
  if (typeof children === 'object') {
    const c = children as { props?: { children?: unknown } }
    return childrenToString(c.props?.children)
  }
  return ''
}

/**
 * Detect a file path for a code block from multiple sources:
 *
 * 1. Meta string after language: ```html index.html
 * 2. Lang itself is a path: ```src/foo.ts
 * 3. key=value in meta: ```html path=index.html  or  filename:index.html
 * 4. First line of code is a comment with filename:
 *    <!-- index.html --> or // index.html or # index.html
 * 5. Text immediately before the code block mentions a filename
 *    (e.g. "Создаём файл `index.html`:" or "**index.html**")
 * 6. Infer from language if only one logical file makes sense
 *    (e.g. only one .html file in the message)
 */
function detectFilePath(lang: string, meta: string | undefined, code: string, fullContent: string): string | null {
  // 1 & 3. Meta string
  if (meta) {
    const tokens = meta.trim().split(/\s+/)
    for (const t of tokens) {
      const kv = t.match(/^(?:path|file|filename|filepath)[=:](.+)$/i)
      if (kv) return kv[1]
      if (looksLikePath(t)) return t
    }
  }

  // 2. Lang itself is a path
  const langTokens = lang.split(/\s+/)
  if (langTokens.length > 1) {
    for (const t of langTokens.slice(1)) {
      const kv = t.match(/^(?:path|file|filename|filepath)[=:](.+)$/i)
      if (kv) return kv[1]
      if (looksLikePath(t)) return t
    }
  }
  if (looksLikePath(lang)) return lang

  // 4. First line of code is a comment with filename
  const firstLine = code.split('\n')[0]?.trim() ?? ''
  const commentPatterns = [
    /^<!--\s*([\w./\\-]+\.[\w]{1,8})\s*-->$/i,   // <!-- index.html -->
    /^\/\/\s*([\w./\\-]+\.[\w]{1,8})\s*$/i,       // // index.html
    /^#\s*([\w./\\-]+\.[\w]{1,8})\s*$/i,           // # index.html
    /^\/\*\s*([\w./\\-]+\.[\w]{1,8})\s*\*\/$/i,   // /* index.html */
    /^--\s*([\w./\\-]+\.[\w]{1,8})\s*$/i,          // -- index.html (SQL)
  ]
  for (const re of commentPatterns) {
    const m = firstLine.match(re)
    if (m) return m[1]
  }

  // 5. Text immediately before the code block in the full message
  // Find the code block in the full content and look at the 300 chars before it.
  // Use a small literal needle (no regex) to locate the block — building a
  // regex from arbitrary code text is fragile (Windows paths contain `\`,
  // truncating the escaped form mid-pair can produce an invalid pattern).
  const needle = code.slice(0, 24)
  if (needle.length >= 4) {
    const blockIdx = fullContent.indexOf(needle)
    if (blockIdx > 0) {
      const before = fullContent.slice(Math.max(0, blockIdx - 300), blockIdx)
      // Match patterns like: `index.html`, **index.html**, "index.html", файл index.html
      const beforePatterns = [
        /[`*"'«»]+([\w./\\-]+\.[\w]{1,8})[`*"'«»]+/gi,
        /(?:файл|file|создай|создаём|создаем|сохрани|сохраняем|обнови|изменяем|редактируем)\s+[`"']?([\w./\\-]+\.[\w]{1,8})[`"']?/gi,
        /(?:path|file|filename)\s*[:=]\s*[`"']?([\w./\\-]+\.[\w]{1,8})[`"']?/gi,
      ]
      for (const re of beforePatterns) {
        const matches = [...before.matchAll(re)]
        if (matches.length > 0) {
          // Take the LAST match (closest to the code block)
          const last = matches[matches.length - 1]
          const candidate = last[1]
          if (candidate && looksLikePath(candidate)) return candidate
        }
      }
    }
  }

  // 6. Infer from language — map common languages to default filenames
  const langClean = cleanLang(lang).toLowerCase()
  const langDefaults: Record<string, string> = {
    html: 'index.html',
    css: 'styles.css',
    js: 'script.js',
    javascript: 'script.js',
    ts: 'index.ts',
    typescript: 'index.ts',
    jsx: 'App.jsx',
    tsx: 'App.tsx',
    json: 'config.json',
    py: 'main.py',
    python: 'main.py',
    sh: 'script.sh',
    bash: 'script.sh',
    sql: 'query.sql',
    xml: 'config.xml',
    yaml: 'config.yaml',
    yml: 'config.yml',
    toml: 'config.toml',
    md: 'README.md',
    markdown: 'README.md',
  }
  if (langDefaults[langClean]) return langDefaults[langClean]

  return null
}

function looksLikePath(t: string): boolean {
  if (!t) return false
  return /^[\w./\\@-]+\.[a-z0-9]{1,8}$/i.test(t) || t.includes('/') || t.includes('\\')
}

function copyFallback(text: string): void {
  const ta = document.createElement('textarea')
  ta.value = text
  ta.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0'
  document.body.appendChild(ta)
  ta.select()
  document.execCommand('copy')
  document.body.removeChild(ta)
}

async function copyToClipboard(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    copyFallback(text)
  }
}

function CodeBlock({ lang, code, meta }: { lang: string; code: string; meta?: string }) {
  const [copied, setCopied] = useState(false)
  const language = cleanLang(lang)
  const filePath = meta && /\S/.test(meta) ? meta.split(/\s+/)[0] : ''

  return (
    <div className="my-2 rounded-lg overflow-hidden border border-border-subtle bg-[#0f0f12]">
      <div className="flex items-center justify-between px-3 py-1.5 bg-bg-subtle/60 border-b border-border-subtle">
        <div className="flex items-center gap-2 text-[11px]">
          <span className="text-fg-muted">{language || 'text'}</span>
          {filePath && <span className="text-fg-subtle">·</span>}
          {filePath && <span className="font-mono text-fg-muted">{filePath}</span>}
        </div>
        <button
          onClick={async (e) => {
            e.stopPropagation()
            await copyToClipboard(code)
            setCopied(true)
            setTimeout(() => setCopied(false), 1200)
          }}
          className="inline-flex items-center gap-1 text-[11px] text-fg-subtle hover:text-fg transition-colors"
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? 'Скопировано' : 'Копировать'}
        </button>
      </div>
      <pre className="!m-0 !rounded-none !border-0">
        <code>{code}</code>
      </pre>
    </div>
  )
}


/**
 * Strip raw agent XML tool tags from a message body.
 *
 * The agent loop already extracts and executes <create>, <edit>, <list/>, etc.
 * Tags shouldn't appear as visible text in the assistant message — but if a
 * model leaks them (or an old persisted message contains them), we hide them
 * so the user doesn't see raw `<create path="...">...</create>` markup.
 *
 * Replaces:
 *  - <create>/<edit> with body  → "[создан/изменён файл path]"
 *  - <list/>, <read>, <delete>, <search/> self-closing  → drop
 *  - <note>...</note>  → keep just the body text
 *  - <finish>...</finish>  → keep body, prepended with ✓
 *  - Bare </finish>, </edit>, </create>  → drop
 */
export function stripAgentToolTags(s: string): string {
  let out = stripDsmlMarkup(s)

  // <tool_call>…</tool_call> и любые его варианты-обёртки. Некоторые
  // модели оборачивают вызовы инструментов в <tool_call>, <tool_use>,
  // <function_call> и т.п. — внутренний агент-цикл уже разобрал их,
  // поэтому из видимого текста удаляем целиком (с телом и без).
  out = out.replace(
    /<(tool_call|tool_use|tool|function_call|function|invoke|antml:invoke)\b[^>]*>[\s\S]*?<\/\1>/gi,
    '',
  )
  // Открытые/одиночные обёртки без закрытия (оборванный стрим).
  out = out.replace(
    /<\/?\s*(tool_call|tool_use|function_call|invoke|antml:invoke)\b[^>]*>/gi,
    '',
  )

  // <create path="..">body</create> / <write_file path="..">body</write_file>
  out = out.replace(
    /<(?:create|write_file)\b[^>]*path\s*=\s*["']?([^"'\s>]+)["']?[^>]*>[\s\S]*?<\/(?:create|write_file)>/gi,
    (_m, p) => `📝 [создан файл \`${p}\`]`,
  )
  // <edit path="..">body</edit> / <str_replace path="..">body</str_replace>
  out = out.replace(
    /<(?:edit|str_replace)\b[^>]*path\s*=\s*["']?([^"'\s>]+)["']?[^>]*>[\s\S]*?<\/(?:edit|str_replace)>/gi,
    (_m, p) => `📝 [изменён файл \`${p}\`]`,
  )

  // Unclosed create/write_file/edit/str_replace — handled by LiveAgentTurn tool preview.
  out = out.replace(
    /<(?:create|write_file)\b[^>]*path\s*=\s*["']?([^"'\s>]+)["']?[^>]*>[\s\S]*$/i,
    '',
  )
  out = out.replace(
    /<(?:edit|str_replace)\b[^>]*path\s*=\s*["']?([^"'\s>]+)["']?[^>]*>[\s\S]*$/i,
    '',
  )

  // <function=write_file><parameter=path>…</parameter>… (Qwen / weak models)
  out = out.replace(
    /<function\s*=\s*(write_file|create)\s*>[\s\S]*?(?:<\/function>|$)/gi,
    (_m, _tool) => `📝 [создание файла…]`,
  )
  out = out.replace(/<function\s*=\s*[a-z_]+\s*>[\s\S]*?(?:<\/function>|$)/gi, '')
  out = out.replace(/<parameter\s*=\s*["']?\w+["']?\s*>[\s\S]*?(?:<\/parameter>|$)/gi, '')

  // Self-closing tags — drop entirely.
  out = out.replace(
    /<(list_files|list|find_files|read_file|read|delete_path|delete|search_workspace|search|find_symbol|run_command|shell|finish_task|finish)\b[^>]*\/?>/gi,
    '',
  )

  // <note>...</note> — keep body without tag.
  out = out.replace(/<note\b[^>]*>([\s\S]*?)<\/note>/gi, (_m, body) => String(body).trim())

  // <finish>...</finish> — keep body prefixed with checkmark.
  out = out.replace(/<finish\b[^>]*>([\s\S]*?)<\/finish>/gi, (_m, body) => {
    const t = String(body).trim()
    return t ? `✓ ${t}` : '✓'
  })

  // Bare closing tags from broken streams.
  out = out.replace(/<\/(?:finish|edit|create|note)\s*>/gi, '')

  // Схлопываем тройные+ переводы строк, оставшиеся после вырезанных
  // тегов, и убираем хвостовые пробелы — чтобы не было «пустых» зон.
  out = out.replace(/\n{3,}/g, '\n\n').trim()

  return out
}
