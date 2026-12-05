/**
 * Бюджет вложений в user message (ChatPane).
 * Без лимита открытый файл на тысячи строк съедает весь контекст.
 */

export const MAX_ATTACH_CHARS = 14_000
export const MAX_ATTACH_LINES = 350

export function capFileContentForAttach(
  content: string,
  displayPath: string,
): { text: string; truncated: boolean } {
  const lines = content.split('\n')
  const overChars = content.length > MAX_ATTACH_CHARS
  const overLines = lines.length > MAX_ATTACH_LINES
  if (!overChars && !overLines) {
    return { text: content, truncated: false }
  }

  let kept = lines.slice(0, MAX_ATTACH_LINES).join('\n')
  if (kept.length > MAX_ATTACH_CHARS) {
    kept = kept.slice(0, MAX_ATTACH_CHARS)
  }
  const note =
    `\n\n[…файл «${displayPath}» усечён для контекста чата: ${lines.length} строк, ` +
    `${content.length.toLocaleString('ru-RU')} симв. Полный текст — через read_file / graph_query]`
  return { text: kept + note, truncated: true }
}
