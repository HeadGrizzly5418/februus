/**
 * Apply_Engine — наложение ханков с конфликт-детекцией и чекпоинтом.
 *
 * Requirements 1.4, 1.5, 1.6, 1.7, 1.8
 *
 * Алгоритм:
 *  1. Точное совпадение контекста и `-` строк.
 *  2. Fuzzy-fallback ±20 строк при несовпадении.
 *  3. Статус `conflict` без изменения файла при полном несовпадении.
 *  4. Checkpoint только если хотя бы один ханк применён.
 *     `checkpoint.before === original content`.
 */

import type { Hunk, HunkDecision, ApplyResult } from '../../types/diff'

// ---------------------------------------------------------------------------
// Константы
// ---------------------------------------------------------------------------

const FUZZY_WINDOW = 20

// ---------------------------------------------------------------------------
// Публичный API
// ---------------------------------------------------------------------------

/**
 * Применяет ханки к тексту файла.
 *
 * @param current    Текущее содержимое файла.
 * @param hunks      Список ханков для применения.
 * @param decisions  Решение для каждого ханка: 'apply' | 'reject'.
 *                   Если массив короче `hunks`, оставшиеся считаются 'apply'.
 * @returns          `ApplyResult` с финальным содержимым и статусами ханков.
 */
export function applyHunksTo(
  current: string,
  hunks: Hunk[],
  decisions: HunkDecision[] = [],
): ApplyResult {
  const originalContent = current
  const hasTrailingNewline = current.endsWith('\n') || current.endsWith('\r\n')
  const lines = splitLines(current)
  const resultLines = [...lines]
  const hunkStatuses: Array<'applied' | 'rejected' | 'conflict'> = []
  let offset = 0 // смещение из-за предыдущих применённых ханков
  let anyApplied = false

  for (let i = 0; i < hunks.length; i++) {
    const hunk = hunks[i]
    const decision = decisions[i] ?? 'apply'

    if (decision === 'reject') {
      hunkStatuses.push('rejected')
      continue
    }

    // Пытаемся применить ханк.
    const result = tryApplyHunk(resultLines, hunk, offset)
    if (result.success) {
      // Заменяем строки в resultLines.
      resultLines.splice(result.startIdx, result.removeCount, ...result.newLines)
      offset += result.newLines.length - result.removeCount
      hunkStatuses.push('applied')
      anyApplied = true
    } else {
      hunkStatuses.push('conflict')
    }
  }

  const finalContent = joinLines(resultLines, hasTrailingNewline)

  const applyResult: ApplyResult = {
    finalContent,
    hunkStatuses,
  }

  if (anyApplied) {
    applyResult.checkpoint = { before: originalContent }
  }

  return applyResult
}

// ---------------------------------------------------------------------------
// Внутренние утилиты
// ---------------------------------------------------------------------------

interface ApplyAttempt {
  success: true
  startIdx: number
  removeCount: number
  newLines: string[]
}

interface ApplyFailure {
  success: false
}

type ApplyAttemptResult = ApplyAttempt | ApplyFailure

/**
 * Пытается применить один ханк к массиву строк.
 * Сначала точное совпадение, затем fuzzy ±FUZZY_WINDOW.
 */
function tryApplyHunk(
  lines: string[],
  hunk: Hunk,
  offset: number,
): ApplyAttemptResult {
  // Строки контекста и удаления из ханка.
  const contextAndRemoved = hunk.lines
    .filter((l) => l.kind === ' ' || l.kind === '-')
    .map((l) => l.text)

  // Строки для вставки (контекст + добавленные).
  const newLines = hunk.lines
    .filter((l) => l.kind === ' ' || l.kind === '+')
    .map((l) => l.text)

  // Ожидаемая позиция (0-based) с учётом смещения.
  const expectedStart = hunk.oldStart - 1 + offset

  // Точное совпадение.
  if (matchesAt(lines, contextAndRemoved, expectedStart)) {
    return {
      success: true,
      startIdx: expectedStart,
      removeCount: contextAndRemoved.length,
      newLines,
    }
  }

  // Fuzzy поиск в окне ±FUZZY_WINDOW.
  for (let delta = 1; delta <= FUZZY_WINDOW; delta++) {
    for (const sign of [1, -1]) {
      const pos = expectedStart + sign * delta
      if (pos < 0 || pos + contextAndRemoved.length > lines.length) continue
      if (matchesAt(lines, contextAndRemoved, pos)) {
        return {
          success: true,
          startIdx: pos,
          removeCount: contextAndRemoved.length,
          newLines,
        }
      }
    }
  }

  return { success: false }
}

/**
 * Проверяет, совпадают ли строки `expected` с `lines` начиная с позиции `start`.
 */
function matchesAt(lines: string[], expected: string[], start: number): boolean {
  if (start < 0) return false
  if (start + expected.length > lines.length) return false
  for (let i = 0; i < expected.length; i++) {
    if (lines[start + i] !== expected[i]) return false
  }
  return true
}

function splitLines(text: string): string[] {
  if (text.length === 0) return []
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const lines = normalized.split('\n')
  // Убираем последний пустой элемент если текст заканчивается на \n.
  if (lines[lines.length - 1] === '') lines.pop()
  return lines
}

function joinLines(lines: string[], trailingNewline = false): string {
  const result = lines.join('\n')
  return trailingNewline ? result + '\n' : result
}
