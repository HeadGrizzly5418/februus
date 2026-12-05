/**
 * Coder роль — генерирует ПОЛНОЕ содержимое файла для одного subtask.
 *
 * Requirements 5.5
 *
 * Раньше coder возвращал unified-diff, но слабые модели часто фейлят его
 * формат. Гораздо надёжнее запросить полный файл и применить его как
 * замену — это эквивалентно diff'у `/dev/null → newContent` для новых
 * файлов и `oldContent → newContent` для существующих.
 *
 * Возврат: `{ path, content }[]` для каждого файла подзадачи.
 */

import type { Subtask } from '../../../types/orchestrator'

export interface CoderFileEdit {
  path: string
  content: string
}

// ---------------------------------------------------------------------------
// System prompt builder
// ---------------------------------------------------------------------------

export function buildCoderSystemPrompt(subtask: Subtask, fileContents: Map<string, string>): string {
  const fileContext = subtask.files
    .map((f) => {
      const content = fileContents.get(f)
      if (!content) return `--- file: ${f} (NEW FILE — does not exist yet) ---`
      return `--- existing file: ${f} ---\n${content}`
    })
    .join('\n\n')

  return `You are a code implementation assistant.
Implement the following subtask. Return the COMPLETE final content for each file.

Task: ${subtask.title}
Description: ${subtask.description}
Language: ${subtask.language}
Files to write: ${subtask.files.join(', ')}

${fileContext}

═══ OUTPUT FORMAT ═══

For EACH file, output a fenced code block. The first line of the block must
be a comment containing the file path. Examples:

\`\`\`html
<!-- index.html -->
<!doctype html>
...full html...
\`\`\`

\`\`\`css
/* styles.css */
body { ... }
\`\`\`

\`\`\`js
// scripts/app.js
function main() { ... }
\`\`\`

═══ COMMENTS — MUST BE IN RUSSIAN ═══
Write ALL code comments in RUSSIAN. Examples:
  HTML:  <!-- Шапка с фиксированной навигацией -->
  CSS:   /* === Карточки услуг === */    /* Эффект свечения по краям */
  JS:    // Закрываем модалку при клике вне    /* Валидация формы записи */

Use Russian section headers to break long files into readable parts:
  CSS:  /* ───── Базовые стили ───── */
  JS:   // ═══ Бургер-меню ═══

═══ FILE SCOPE ═══
- This subtask owns the files listed above. Do NOT inline content that belongs
  to other files (e.g. don't paste full CSS inside an HTML file when a separate
  styles.css exists in the plan).
- If the HTML must reference CSS/JS files, use proper <link rel="stylesheet">
  and <script src="..."> tags pointing to the planned paths.

═══ RULES ═══
- Return ONLY code blocks, no explanation, no extra prose.
- Each file is a SEPARATE code block.
- Inside each block — the COMPLETE file content (don't omit parts with "...").
- For new files, write production-ready content from scratch.
- For existing files, preserve unrelated content and only change what's needed.`
}

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

/**
 * Parses the model's response into a list of `{ path, content }` edits.
 *
 * Tolerant: extracts each fenced code block and tries multiple strategies
 * to associate it with a file path:
 *   1. ```<path>          — language token IS a path
 *   2. First line of body — comment containing a path
 *   3. Text before block  — `**index.html**`, `### index.html`,
 *                           `path: index.html`, plain `index.html`
 *   4. Subtask hint       — if expectedFiles has exactly one entry and
 *                           this is the only block, attach to that file
 *   5. Subtask hint       — match block lang to file extension and pair
 *                           sequentially with expectedFiles
 *
 * Pass `expectedFiles` (from `Subtask.files`) so the parser can rescue
 * blocks that weak models emit without inline path markers.
 */
export function parseCoderResponse(
  response: string,
  expectedFiles: string[] = [],
): CoderFileEdit[] {
  const edits: CoderFileEdit[] = []
  const usedExpected = new Set<string>()

  // Regex: ```<lang>?\n...\n``` — capture lang, body, AND match index so we
  // can look at the prose before each block.
  const blockRe = /```([\w./\\-]*)\s*\n([\s\S]*?)```/g
  let m: RegExpExecArray | null
  let lastEnd = 0
  while ((m = blockRe.exec(response))) {
    const lang = m[1]?.trim() ?? ''
    const body = m[2] ?? ''
    const blockStart = m.index ?? 0
    const before = response.slice(lastEnd, blockStart)
    lastEnd = blockRe.lastIndex

    let filePath: string | null = null

    // Strategy 1: language token IS a path.
    if (looksLikePath(lang)) filePath = lang

    // Strategy 2: first body line is a comment with a path.
    if (!filePath) {
      const firstLine = body.split('\n')[0]?.trim() ?? ''
      const patterns = [
        /^<!--\s*([\w./\\-]+\.[\w]{1,8})\s*-->$/i,
        /^\/\/\s*([\w./\\-]+\.[\w]{1,8})\s*$/i,
        /^#\s*([\w./\\-]+\.[\w]{1,8})\s*$/i,
        /^\/\*\s*([\w./\\-]+\.[\w]{1,8})\s*\*\/$/i,
        /^--\s*([\w./\\-]+\.[\w]{1,8})\s*$/i,
      ]
      for (const re of patterns) {
        const fm = firstLine.match(re)
        if (fm) {
          filePath = fm[1]
          break
        }
      }
    }

    // Strategy 3: text right before the block mentions a filename.
    if (!filePath) filePath = findPathInProse(before)

    // Strategy 4/5: rescue using expectedFiles hint.
    if (!filePath && expectedFiles.length > 0) {
      // Match by extension first.
      const extOfLang = LANG_EXT[lang.toLowerCase()] ?? ''
      const candidate = expectedFiles.find(
        (f) =>
          !usedExpected.has(f) &&
          (extOfLang ? f.toLowerCase().endsWith('.' + extOfLang) : true),
      )
      if (candidate) filePath = candidate
    }

    if (!filePath) continue
    usedExpected.add(filePath)

    // Strip leading filename comment from body, if present.
    const bodyLines = body.split('\n')
    const firstTrimmed = bodyLines[0]?.trim() ?? ''
    const commentRe =
      /^(<!--|\/\/|#|\/\*|--)\s*[\w./\\-]+\.[\w]{1,8}\s*(?:-->|\*\/)?$/i
    const cleanBody = commentRe.test(firstTrimmed)
      ? bodyLines.slice(1).join('\n').replace(/^\n+/, '')
      : body
    edits.push({ path: filePath, content: cleanBody.replace(/\n+$/, '') })
  }

  return edits
}

/** Map common fence-language tokens to file extensions for path inference. */
const LANG_EXT: Record<string, string> = {
  html: 'html',
  htm: 'html',
  css: 'css',
  js: 'js',
  javascript: 'js',
  jsx: 'jsx',
  ts: 'ts',
  typescript: 'ts',
  tsx: 'tsx',
  json: 'json',
  xml: 'xml',
  yaml: 'yaml',
  yml: 'yml',
  py: 'py',
  python: 'py',
  rb: 'rb',
  ruby: 'rb',
  go: 'go',
  rs: 'rs',
  rust: 'rs',
  java: 'java',
  cs: 'cs',
  csharp: 'cs',
  cpp: 'cpp',
  c: 'c',
  php: 'php',
  sh: 'sh',
  bash: 'sh',
  sql: 'sql',
  md: 'md',
  markdown: 'md',
  txt: 'txt',
}

/**
 * Find a filename mentioned in the prose before a code block.
 * Looks at the LAST 400 chars (closest to the fence) and matches:
 *   - **path/file.ext**            (markdown bold)
 *   - ### path/file.ext            (heading)
 *   - File: path/file.ext          (label)
 *   - path: path/file.ext          (label)
 *   - `path/file.ext`              (inline code)
 *   - bare path/file.ext at end of line
 */
function findPathInProse(prose: string): string | null {
  if (!prose) return null
  const tail = prose.slice(-400)
  const patterns = [
    /\*\*([\w./\\-]+\.[a-z0-9]{1,8})\*\*/i,
    /^#{1,6}\s+([\w./\\-]+\.[a-z0-9]{1,8})\s*$/im,
    /(?:file|filename|path|файл)\s*[:=]\s*`?([\w./\\-]+\.[a-z0-9]{1,8})`?/i,
    /`([\w./\\-]+\.[a-z0-9]{1,8})`/i,
    /([\w./\\-]+\.[a-z0-9]{1,8})\s*[:—-]?\s*$/im,
  ]
  for (const re of patterns) {
    const m = tail.match(re)
    if (m?.[1]) return m[1]
  }
  return null
}

function looksLikePath(t: string): boolean {
  if (!t) return false
  return /^[\w./\\@-]+\.[a-z0-9]{1,8}$/i.test(t) || t.includes('/') || t.includes('\\')
}
