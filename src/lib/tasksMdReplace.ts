/** Checkbox updates in .februus/specs/.../tasks.md (weak/local model str_replace). */

const TASK_LINE_RE = /^(\s*-\s*)\[([x ~!])\](\s*)(.+)$/i

export function checkboxChar(mark: string): string {
  const m = /\[([x ~!])\]/i.exec(mark.trim())
  if (m) return m[1] === 'x' ? 'x' : m[1] === '~' ? '~' : m[1] === '!' ? '!' : ' '
  const c = mark.replace(/[\[\]]/g, '').trim()
  if (c === 'x' || c === '~' || c === '!') return c
  return ' '
}

/** `- [ ] 1.1 Title` → { id: 1.1, title: 'Title' }`; `- [ ] 1. Title` too. */
export function parseTaskLineSuffix(suffix: string): {
  id: number | null
  idLabel: string
  title: string
} {
  const trimmed = suffix.trim()
  const m = /^(\d+(?:\.\d+)?)(?:\.\s+|\s+)(.+)$/.exec(trimmed)
  if (m) {
    return { id: parseFloat(m[1]), idLabel: m[1], title: m[2].trim() }
  }
  return { id: null, idLabel: '', title: trimmed }
}

function idsEqual(a: number | null, b: number | null): boolean {
  if (a == null || b == null) return false
  return Math.abs(a - b) < 1e-9
}

function titleMatches(lineTitle: string, hint: string): boolean {
  const a = lineTitle.trim().toLowerCase()
  const b = hint.trim().toLowerCase()
  if (!b) return false
  return a === b || a.startsWith(b) || b.startsWith(a)
}

/** str_replace on tasks.md targets a checkbox change (not arbitrary text edit). */
export function looksLikeTasksMdCheckboxEdit(
  old: string,
  newStr: string,
  taskId?: number,
): boolean {
  if (taskId != null) return true
  if (/\[[ x~!]\]/i.test(newStr)) return true
  if (TASK_LINE_RE.test(old.trim())) return true
  if (/^\s*\[[ x~!]\]\s*$/i.test(old.trim())) return true
  return false
}

/** Статус чекбокса задачи по task_id в tasks.md. */
export function getTaskCheckboxStatus(
  content: string,
  taskId: number,
): 'pending' | 'in_progress' | 'done' | 'failed' | null {
  for (const line of content.split('\n')) {
    const m = TASK_LINE_RE.exec(line)
    if (!m) continue
    const parsed = parseTaskLineSuffix(m[4])
    if (!idsEqual(parsed.id, taskId)) continue
    const c = m[2].toLowerCase()
    if (c === 'x') return 'done'
    if (c === '~') return 'in_progress'
    if (c === '!') return 'failed'
    return 'pending'
  }
  return null
}

export type TasksMdCheckboxResult =
  | { ok: true; content: string; changed: true }
  | { ok: true; content: string; changed: false; status: 'pending' | 'in_progress' | 'done' | 'failed' }
  | { ok: false }

/**
 * Replace one task line checkbox.
 * Matches by taskId, by number/title from old_string (checkbox in file may differ),
 * or first open task when old is `[ ]` only.
 */
export function replaceTasksMdCheckboxResult(
  content: string,
  opts: { old: string; new: string; taskId?: number },
): TasksMdCheckboxResult {
  const patched = replaceTasksMdCheckbox(content, opts)
  if (patched === null) return { ok: false }
  if (patched === content) {
    const id = opts.taskId ?? parseTaskLineSuffix(opts.old.trim()).id
    const status = id != null ? getTaskCheckboxStatus(content, id) : null
    return {
      ok: true,
      content,
      changed: false,
      status: status ?? 'pending',
    }
  }
  return { ok: true, content: patched, changed: true }
}

/**
 * Replace one task line checkbox.
 * Matches by taskId, by number/title from old_string (checkbox in file may differ),
 * or first open task when old is `[ ]` only.
 */
export function replaceTasksMdCheckbox(
  content: string,
  opts: { old: string; new: string; taskId?: number },
): string | null {
  const next = checkboxChar(opts.new)
  const lines = content.split('\n')

  const refuseRevertDone = (currentMark: string): boolean =>
    currentMark.toLowerCase() === 'x' && next !== 'x'

  const oldTrim = opts.old.trim()
  const oldLine = TASK_LINE_RE.exec(oldTrim)
  const oldParsed = oldLine ? parseTaskLineSuffix(oldLine[4]) : null
  const targetId = opts.taskId ?? oldParsed?.id ?? null
  const titleHint = oldParsed?.title ?? null
  const wantOldCheckbox = oldLine ? oldLine[2] : checkboxChar(opts.old)

  // 1) By numeric id (1 or 1.1) — ignore current checkbox in file
  if (targetId != null) {
    for (let i = 0; i < lines.length; i++) {
      const m = TASK_LINE_RE.exec(lines[i])
      if (!m) continue
      const parsed = parseTaskLineSuffix(m[4])
      if (!idsEqual(parsed.id, targetId)) continue
      if (titleHint && parsed.title && !titleMatches(parsed.title, titleHint)) continue
      if (refuseRevertDone(m[2])) return content
      lines[i] = `${m[1]}[${next}]${m[3]}${m[4]}`
      return lines.join('\n')
    }
  }

  // 2) By title hint only (no id in old_string)
  if (titleHint) {
    for (let i = 0; i < lines.length; i++) {
      const m = TASK_LINE_RE.exec(lines[i])
      if (!m) continue
      const parsed = parseTaskLineSuffix(m[4])
      if (!titleMatches(parsed.title, titleHint)) continue
      if (refuseRevertDone(m[2])) return content
      lines[i] = `${m[1]}[${next}]${m[3]}${m[4]}`
      return lines.join('\n')
    }
  }

  // 3) Checkbox-only: first line with matching current checkbox
  if (/^\[[ x~!]\]$/i.test(oldTrim.replace(/\s/g, '')) || oldTrim === '[ ]' || oldTrim === '[~]') {
    for (let i = 0; i < lines.length; i++) {
      const m = TASK_LINE_RE.exec(lines[i])
      if (!m) continue
      if (m[2] !== wantOldCheckbox && opts.old.trim()) continue
      if (refuseRevertDone(m[2])) return content
      lines[i] = `${m[1]}[${next}]${m[3]}${m[4]}`
      return lines.join('\n')
    }
  }

  // 4) Legacy: first numbered line with matching old checkbox
  for (let i = 0; i < lines.length; i++) {
    const m = TASK_LINE_RE.exec(lines[i])
    if (!m) continue
    const parsed = parseTaskLineSuffix(m[4])
    if (parsed.id == null) continue
    if (m[2] !== wantOldCheckbox && opts.old.trim()) continue
    if (refuseRevertDone(m[2])) return content
    lines[i] = `${m[1]}[${next}]${m[3]}${m[4]}`
    return lines.join('\n')
  }

  return null
}
