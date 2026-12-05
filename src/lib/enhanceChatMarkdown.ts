/**
 * Light post-processing for conversational assistant replies when the model
 * skips Markdown structure and dumps a plain wall of text.
 */
export function enhanceChatMarkdown(content: string): string {
  const s = content.trim()
  if (!s) return s

  let out = s
    .split('\n')
    .map((line) => {
      const trimmed = line.trim()
      const headingOnly = trimmed.match(/^([А-ЯA-ZЁ][а-яА-ЯёЁa-zA-Z0-9\s./-]{2,52}):\s*$/)
      if (headingOnly) return `### ${headingOnly[1].trim()}`
      const headingLead = trimmed.match(/^([А-ЯA-ZЁ][а-яА-ЯёЁa-zA-Z0-9\s./-]{2,40}):\s+(.+)$/)
      if (headingLead && headingLead[2].length > 24) {
        return `### ${headingLead[1].trim()}\n\n${headingLead[2]}`
      }
      return line
    })
    .join('\n')

  const hasTitle = /^#{1,3}\s/m.test(out)
  if (!hasTitle && out.length > 120 && !out.includes('\n\n')) {
    out = `## Ответ\n\n${out}`
  }

  return out.replace(/\n{3,}/g, '\n\n').trim()
}
