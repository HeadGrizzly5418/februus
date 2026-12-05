import type { ToolContext } from '../../agentTools'
import { relativePath } from '../../utils'

/** Inject what the user is looking at — same idea as Sharrowkin [IDE Context]. */
export function buildIdeContextSnippet(ctx: ToolContext, activeTabPath?: string | null): string {
  const lines: string[] = []
  if (activeTabPath && ctx.projectRoot) {
    lines.push(`Active file: \`${relativePath(ctx.projectRoot, activeTabPath)}\``)
  }
  const open = ctx.tabs?.slice(0, 8) ?? []
  if (open.length > 0) {
    lines.push(
      'Open tabs:',
      ...open.map((t) => {
        const rel = ctx.projectRoot ? relativePath(ctx.projectRoot, t.path) : t.path
        const dirty = t.content !== t.originalContent ? ' (modified)' : ''
        return `  - ${rel}${dirty}`
      }),
    )
  }
  if (lines.length === 0) return ''
  return ['[IDE CONTEXT]', ...lines].join('\n')
}
