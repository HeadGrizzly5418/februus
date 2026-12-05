/**
 * Извлечение файлов из markdown-fence ответов слабых моделей
 * (когда они пишут ```json вместо write_file).
 */

export interface ExtractedFile {
  path: string
  content: string
}

const FENCE_RE = /```([^\n`]*)\n([\s\S]*?)```/g

/** Имя файла из info-string или первой строки комментария. */
function pathFromFenceMeta(info: string, body: string): string | null {
  const infoTrim = info.trim()
  if (/^[\w./-]+\.(json|ts|tsx|js|jsx|html|css|md|py|toml|yaml|yml)$/i.test(infoTrim)) {
    return infoTrim.split(/\s+/)[0]
  }
  const pathAttr = infoTrim.match(/(?:path|file)=["']?([^"'\s]+)/i)
  if (pathAttr) return pathAttr[1]

  const firstLines = body.split('\n').slice(0, 3).join('\n')
  const commentPath =
    firstLines.match(/(?:\/\/|#|<!--)\s*([^\s:]+\.\w+)/)?.[1] ??
    firstLines.match(/filename:\s*([^\s]+)/i)?.[1]
  if (commentPath) return commentPath

  if (/^\s*[\[{]/.test(body) && infoTrim.toLowerCase().includes('json')) {
    return 'package.json'
  }
  if (infoTrim.toLowerCase() === 'html' || body.trimStart().startsWith('<!')) {
    return 'index.html'
  }
  if (infoTrim.toLowerCase() === 'javascript' || infoTrim === 'js') {
    return 'main.js'
  }
  return null
}

/**
 * Найти все fenced blocks с угадываемым путём файла.
 */
export function extractFencedFiles(text: string): ExtractedFile[] {
  const out: ExtractedFile[] = []
  let m: RegExpExecArray | null
  FENCE_RE.lastIndex = 0
  while ((m = FENCE_RE.exec(text)) !== null) {
    const info = m[1] ?? ''
    const body = m[2]?.trim() ?? ''
    if (body.length < 2) continue
    const path = pathFromFenceMeta(info, body)
    if (!path) continue
    out.push({ path, content: body })
  }
  return out
}
