/**
 * Diff_Parser — разбор unified-diff текста.
 *
 * Requirements 1.9
 *
 * Контракт:
 *  - Нормализует CRLF → LF перед разбором.
 *  - Возвращает `UnifiedDiff` с корректными `oldLines`/`newLines` счётчиками.
 *  - Опциональный `header` (текст после `@@ ... @@`) сохраняется без
 *    ведущего/завершающего пробела.
 *  - Строки без ведущего `+`/`-`/` ` трактуются как контекстные (` `).
 */

import type { DiffLine, Hunk, UnifiedDiff } from '../../types/diff'

// ---------------------------------------------------------------------------
// Публичный API
// ---------------------------------------------------------------------------

/**
 * Разбирает текст unified-diff в структурированный `UnifiedDiff`.
 * Нормализует CRLF → LF.
 */
export function parseUnifiedDiff(text: string): UnifiedDiff {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const lines = normalized.split('\n')

  let oldFile = ''
  let newFile = ''
  const hunks: Hunk[] = []

  let i = 0
  const n = lines.length

  // Пропускаем строки до первого `---`.
  while (i < n) {
    const line = lines[i]
    if (line.startsWith('--- ')) {
      oldFile = line.slice(4).trim()
      i++
      break
    }
    i++
  }

  // Читаем `+++`.
  if (i < n && lines[i].startsWith('+++ ')) {
    newFile = lines[i].slice(4).trim()
    i++
  }

  // Читаем ханки.
  while (i < n) {
    const line = lines[i]
    if (line.startsWith('@@ ')) {
      const hunk = parseHunkHeader(line)
      i++
      // Читаем строки ханка.
      const hunkLines: DiffLine[] = []
      let oldCount = 0
      let newCount = 0
      while (i < n && !lines[i].startsWith('@@ ') && !lines[i].startsWith('--- ')) {
        const l = lines[i]
        if (l.startsWith('+')) {
          hunkLines.push({ kind: '+', text: l.slice(1) })
          newCount++
        } else if (l.startsWith('-')) {
          hunkLines.push({ kind: '-', text: l.slice(1) })
          oldCount++
        } else if (l.startsWith(' ')) {
          hunkLines.push({ kind: ' ', text: l.slice(1) })
          oldCount++
          newCount++
        } else if (l === '\\ No newline at end of file') {
          // Игнорируем служебную строку.
        } else if (l.length === 0) {
          // Пустая строка в конце файла — может быть частью контекста.
          // Добавляем как контекстную только если ещё не набрали нужное кол-во строк.
          if (oldCount < hunk.oldLines || newCount < hunk.newLines) {
            hunkLines.push({ kind: ' ', text: '' })
            oldCount++
            newCount++
          } else {
            break
          }
        } else {
          // Неизвестный префикс — трактуем как контекст.
          hunkLines.push({ kind: ' ', text: l })
          oldCount++
          newCount++
        }
        i++
      }
      hunks.push({
        ...hunk,
        lines: hunkLines,
      })
    } else {
      i++
    }
  }

  return { oldFile, newFile, hunks }
}

// ---------------------------------------------------------------------------
// Внутренние утилиты
// ---------------------------------------------------------------------------

/**
 * Разбирает строку заголовка ханка вида:
 *   `@@ -oldStart,oldLines +newStart,newLines @@ optional header`
 */
function parseHunkHeader(line: string): Omit<Hunk, 'lines'> {
  // Формат: @@ -a,b +c,d @@ [header]
  const match = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/)
  if (!match) {
    // Fallback: возвращаем нулевые значения.
    return { oldStart: 1, oldLines: 0, newStart: 1, newLines: 0 }
  }
  const oldStart = parseInt(match[1], 10)
  const oldLines = match[2] !== undefined ? parseInt(match[2], 10) : 1
  const newStart = parseInt(match[3], 10)
  const newLines = match[4] !== undefined ? parseInt(match[4], 10) : 1
  const headerRaw = match[5] ?? ''
  // Убираем только ведущий пробел (после `@@ ... @@ `), trailing сохраняем.
  const header = headerRaw.startsWith(' ') ? headerRaw.slice(1) : headerRaw
  const result: Omit<Hunk, 'lines'> = { oldStart, oldLines, newStart, newLines }
  if (header.length > 0) result.header = header
  return result
}
