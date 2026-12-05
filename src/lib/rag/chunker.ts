/**
 * Chunker — разбиение текста на перекрывающиеся чанки для RAG-индексации.
 *
 * Requirements 3.2
 *
 * Алгоритм:
 *  - Оценка токенов: `chars / 3.5` (округление вверх).
 *  - Предпочтение границ пустых строк при разбиении.
 *  - Перекрытие `overlapTokens` между соседними чанками.
 *  - Последний чанк может быть меньше `maxTokens`.
 */

export interface IndexedChunk {
  /** 0-based индекс чанка в файле. */
  idx: number
  /** 1-based номер первой строки чанка. */
  startLine: number
  /** 1-based номер последней строки чанка (включительно). */
  endLine: number
  /** Текстовое содержимое чанка. */
  content: string
}

// ---------------------------------------------------------------------------
// Утилиты
// ---------------------------------------------------------------------------

/** Оценка числа токенов по числу символов. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.5)
}

// ---------------------------------------------------------------------------
// Публичный API
// ---------------------------------------------------------------------------

/**
 * Разбивает текст на перекрывающиеся чанки.
 *
 * @param content       Исходный текст.
 * @param maxTokens     Максимальное число токенов в одном чанке (default 800).
 * @param overlapTokens Число токенов перекрытия между соседними чанками (default 80).
 * @returns             Массив чанков с 0-based idx и 1-based line numbers.
 */
export function chunkText(
  content: string,
  maxTokens = 800,
  overlapTokens = 80,
): IndexedChunk[] {
  if (content.length === 0) return []

  const lines = content.split('\n')
  const totalLines = lines.length

  // Предвычисляем токены для каждой строки.
  const lineTokens = lines.map((l) => estimateTokens(l + '\n'))

  const chunks: IndexedChunk[] = []
  let startLineIdx = 0 // 0-based

  while (startLineIdx < totalLines) {
    // Набираем строки до maxTokens.
    let tokenCount = 0
    let endLineIdx = startLineIdx // exclusive

    while (endLineIdx < totalLines) {
      const t = lineTokens[endLineIdx]
      if (tokenCount + t > maxTokens && endLineIdx > startLineIdx) {
        // Превышаем лимит — пробуем найти ближайшую пустую строку назад.
        const breakAt = findParagraphBreak(lines, startLineIdx, endLineIdx)
        if (breakAt > startLineIdx) {
          endLineIdx = breakAt
        }
        break
      }
      tokenCount += t
      endLineIdx++
    }

    // Если не продвинулись (одна строка > maxTokens) — берём хотя бы одну строку.
    if (endLineIdx === startLineIdx) {
      endLineIdx = startLineIdx + 1
    }

    const chunkLines = lines.slice(startLineIdx, endLineIdx)
    const chunkContent = chunkLines.join('\n')

    chunks.push({
      idx: chunks.length,
      startLine: startLineIdx + 1, // 1-based
      endLine: endLineIdx,         // 1-based (последняя включительно)
      content: chunkContent,
    })

    // Вычисляем следующую стартовую позицию с учётом перекрытия.
    const overlapLines = computeOverlapLines(lines, endLineIdx, overlapTokens)
    const nextStart = endLineIdx - overlapLines

    // Защита от бесконечного цикла: всегда продвигаемся вперёд.
    startLineIdx = Math.max(nextStart, startLineIdx + 1)
  }

  return chunks
}

// ---------------------------------------------------------------------------
// Внутренние утилиты
// ---------------------------------------------------------------------------

/**
 * Ищет ближайшую пустую строку назад от `endIdx` (не включая `startIdx`).
 * Возвращает индекс строки ПОСЛЕ пустой (т.е. конец чанка).
 * Если не найдено — возвращает `endIdx`.
 */
function findParagraphBreak(lines: string[], startIdx: number, endIdx: number): number {
  for (let i = endIdx - 1; i > startIdx; i--) {
    if (lines[i].trim() === '') {
      return i + 1 // включаем пустую строку в чанк, следующий начинается после
    }
  }
  return endIdx
}

/**
 * Вычисляет количество строк перекрытия, набирая `overlapTokens` токенов
 * назад от `endIdx`.
 */
function computeOverlapLines(lines: string[], endIdx: number, overlapTokens: number): number {
  let tokens = 0
  let count = 0
  for (let i = endIdx - 1; i >= 0; i--) {
    const t = estimateTokens(lines[i] + '\n')
    if (tokens + t > overlapTokens) break
    tokens += t
    count++
  }
  return count
}
