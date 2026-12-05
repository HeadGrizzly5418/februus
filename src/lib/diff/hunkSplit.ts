/**
 * hunkSplit — разбиение пары (oldText, newText) на ханки с ≥ 3 строками контекста.
 *
 * Requirements 1.1, 1.2
 *
 * Алгоритм:
 *  1. LCS-based diff для получения последовательности операций (equal/insert/delete).
 *  2. Группировка соседних изменений с ≤ 3 строками контекста между ними.
 *  3. Каждая группа → один Hunk с ровно 3 строками контекста до и после.
 */

import type { DiffLine, Hunk } from '../../types/diff'

// ---------------------------------------------------------------------------
// LCS-based diff
// ---------------------------------------------------------------------------

type EditOp =
  | { kind: 'equal'; oldIdx: number; newIdx: number }
  | { kind: 'delete'; oldIdx: number }
  | { kind: 'insert'; newIdx: number }

/**
 * Вычисляет edit script между двумя массивами строк через LCS (DP).
 */
function lcsEditScript(oldLines: string[], newLines: string[]): EditOp[] {
  const N = oldLines.length
  const M = newLines.length

  if (N === 0 && M === 0) return []
  if (N === 0) return newLines.map((_, i) => ({ kind: 'insert' as const, newIdx: i }))
  if (M === 0) return oldLines.map((_, i) => ({ kind: 'delete' as const, oldIdx: i }))

  // dp[i][j] = LCS length of oldLines[0..i-1] and newLines[0..j-1]
  const dp: number[][] = Array.from({ length: N + 1 }, () => new Array(M + 1).fill(0))

  for (let i = 1; i <= N; i++) {
    for (let j = 1; j <= M; j++) {
      if (oldLines[i - 1] === newLines[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1])
      }
    }
  }

  // Backtrack to build edit script
  const ops: EditOp[] = []
  let i = N
  let j = M

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && oldLines[i - 1] === newLines[j - 1]) {
      ops.unshift({ kind: 'equal', oldIdx: i - 1, newIdx: j - 1 })
      i--
      j--
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      ops.unshift({ kind: 'insert', newIdx: j - 1 })
      j--
    } else {
      ops.unshift({ kind: 'delete', oldIdx: i - 1 })
      i--
    }
  }

  return ops
}

// ---------------------------------------------------------------------------
// Публичный API
// ---------------------------------------------------------------------------

const CONTEXT_LINES = 3

/**
 * Разбивает пару (oldText, newText) на ханки с ≥ 3 строками контекста.
 *
 * @param oldText  Исходный текст (строки разделены `\n`).
 * @param newText  Новый текст.
 * @returns        Массив ханков в порядке появления в файле.
 */
export function hunkSplit(oldText: string, newText: string): Hunk[] {
  const oldLines = splitLines(oldText)
  const newLines = splitLines(newText)

  const ops = lcsEditScript(oldLines, newLines)

  if (ops.length === 0) return []

  // Помечаем каждую строку старого файла как changed/unchanged.
  // changed[i] = true если строка i в старом файле изменена (удалена или заменена).
  const oldChanged = new Array(oldLines.length).fill(false)
  const newChanged = new Array(newLines.length).fill(false)

  for (const op of ops) {
    if (op.kind === 'delete') oldChanged[op.oldIdx] = true
    if (op.kind === 'insert') newChanged[op.newIdx] = true
  }

  // Находим диапазоны изменений в старом файле.
  // Каждый диапазон — это группа соседних изменённых строк.
  interface ChangeRange {
    oldStart: number // включительно
    oldEnd: number   // исключительно
    newStart: number
    newEnd: number
  }

  // Строим маппинг: для каждой позиции в ops — соответствующие индексы.
  // Группируем изменения в диапазоны с учётом контекста.

  // Собираем все "изменённые" позиции в старом файле.
  const changedOldPositions: number[] = []
  for (let i = 0; i < oldLines.length; i++) {
    if (oldChanged[i]) changedOldPositions.push(i)
  }

  // Также учитываем вставки (у них нет позиции в старом файле).
  // Для вставок нужно знать, после какой строки старого файла они идут.
  // Строим полный список событий.

  // Проще: строим список "групп изменений" через ops.
  // Группируем ops в блоки, разделённые ≥ 2*CONTEXT_LINES+1 равными строками.

  // Находим блоки изменений (последовательности не-equal ops).
  interface Block {
    ops: EditOp[]
    firstOldIdx: number
    lastOldIdx: number
    firstNewIdx: number
    lastNewIdx: number
  }

  const blocks: Block[] = []
  let currentBlock: EditOp[] | null = null
  let equalCount = 0

  for (const op of ops) {
    if (op.kind === 'equal') {
      if (currentBlock !== null) {
        equalCount++
        if (equalCount > 2 * CONTEXT_LINES) {
          // Достаточно разрыва — закрываем блок.
          blocks.push(buildBlock(currentBlock))
          currentBlock = null
          equalCount = 0
        } else {
          currentBlock.push(op)
        }
      }
    } else {
      if (currentBlock === null) {
        currentBlock = []
        equalCount = 0
      } else if (equalCount > 0) {
        // Добавляем накопленные equal строки в блок.
        // (они уже добавлены выше)
      }
      equalCount = 0
      currentBlock.push(op)
    }
  }
  if (currentBlock !== null && currentBlock.length > 0) {
    blocks.push(buildBlock(currentBlock))
  }

  if (blocks.length === 0) return []

  // Для каждого блока строим ханк с CONTEXT_LINES строками контекста.
  const hunks: Hunk[] = []

  for (const block of blocks) {
    const hunkLines: DiffLine[] = []

    // Контекст до блока.
    const ctxBefore = Math.max(0, block.firstOldIdx - CONTEXT_LINES)
    for (let i = ctxBefore; i < block.firstOldIdx; i++) {
      hunkLines.push({ kind: ' ', text: oldLines[i] })
    }

    // Строки блока.
    for (const op of block.ops) {
      if (op.kind === 'equal') {
        hunkLines.push({ kind: ' ', text: oldLines[op.oldIdx] })
      } else if (op.kind === 'delete') {
        hunkLines.push({ kind: '-', text: oldLines[op.oldIdx] })
      } else {
        hunkLines.push({ kind: '+', text: newLines[op.newIdx] })
      }
    }

    // Контекст после блока.
    const ctxAfter = Math.min(oldLines.length, block.lastOldIdx + CONTEXT_LINES + 1)
    for (let i = block.lastOldIdx + 1; i < ctxAfter; i++) {
      hunkLines.push({ kind: ' ', text: oldLines[i] })
    }

    // Вычисляем oldStart/newStart.
    const oldStart = ctxBefore + 1 // 1-based
    const oldLinesCount = hunkLines.filter((l) => l.kind !== '+').length
    const newLinesCount = hunkLines.filter((l) => l.kind !== '-').length

    // newStart: нужно вычислить через маппинг.
    // Для простоты: newStart = newStart блока - CONTEXT_LINES (с учётом границ).
    const newCtxBefore = Math.max(0, block.firstNewIdx - CONTEXT_LINES)
    const newStart = newCtxBefore + 1 // 1-based

    hunks.push({
      oldStart,
      oldLines: oldLinesCount,
      newStart,
      newLines: newLinesCount,
      lines: hunkLines,
    })
  }

  return hunks
}

// ---------------------------------------------------------------------------
// Вспомогательные функции
// ---------------------------------------------------------------------------

function splitLines(text: string): string[] {
  if (text.length === 0) return []
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const lines = normalized.split('\n')
  // Убираем последний пустой элемент если текст заканчивается на \n.
  if (lines[lines.length - 1] === '') lines.pop()
  return lines
}

function buildBlock(ops: EditOp[]): {
  ops: EditOp[]
  firstOldIdx: number
  lastOldIdx: number
  firstNewIdx: number
  lastNewIdx: number
} {
  let firstOldIdx = Infinity
  let lastOldIdx = -Infinity
  let firstNewIdx = Infinity
  let lastNewIdx = -Infinity

  for (const op of ops) {
    if (op.kind === 'equal' || op.kind === 'delete') {
      if (op.oldIdx < firstOldIdx) firstOldIdx = op.oldIdx
      if (op.oldIdx > lastOldIdx) lastOldIdx = op.oldIdx
    }
    if (op.kind === 'equal' || op.kind === 'insert') {
      if (op.newIdx < firstNewIdx) firstNewIdx = op.newIdx
      if (op.newIdx > lastNewIdx) lastNewIdx = op.newIdx
    }
  }

  // Если блок содержит только вставки (нет delete/equal).
  if (firstOldIdx === Infinity) firstOldIdx = 0
  if (lastOldIdx === -Infinity) lastOldIdx = -1
  if (firstNewIdx === Infinity) firstNewIdx = 0
  if (lastNewIdx === -Infinity) lastNewIdx = -1

  return { ops, firstOldIdx, lastOldIdx, firstNewIdx, lastNewIdx }
}
