/**
 * Diff_Printer — сериализация UnifiedDiff в текст unified-diff.
 *
 * Requirements 1.10
 *
 * Контракт:
 *  - Фиксированный порядок заголовков: `---`, `+++`, затем ханки.
 *  - Каждый ханк начинается со строки `@@ -oldStart,oldLines +newStart,newLines @@[ header]`.
 *  - Строки ханка сериализуются с ведущим символом `kind`.
 *  - Нет завершающего `\n` после последней строки ханка (каждая строка
 *    заканчивается `\n`, включая последнюю строку ханка).
 */

import type { Hunk, UnifiedDiff } from '../../types/diff'

// ---------------------------------------------------------------------------
// Публичный API
// ---------------------------------------------------------------------------

/**
 * Сериализует `UnifiedDiff` в строку unified-diff.
 */
export function printUnifiedDiff(d: UnifiedDiff): string {
  const parts: string[] = []

  parts.push(`--- ${d.oldFile}\n`)
  parts.push(`+++ ${d.newFile}\n`)

  for (const hunk of d.hunks) {
    parts.push(printHunkHeader(hunk))
    for (const line of hunk.lines) {
      parts.push(`${line.kind}${line.text}\n`)
    }
  }

  return parts.join('')
}

// ---------------------------------------------------------------------------
// Внутренние утилиты
// ---------------------------------------------------------------------------

function printHunkHeader(hunk: Hunk): string {
  const header = hunk.header !== undefined && hunk.header.length > 0
    ? ` ${hunk.header}`
    : ''
  return `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@${header}\n`
}
