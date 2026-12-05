/**
 * Memory_Compactor — leaf-модуль урезания Memory_Section до бюджета.
 *
 * Реализует требования REQ 4.1–4.6: гарантирует, что итоговая строка
 * `Memory_Section` укладывается в `budgetTokens` (по оценке инжектируемой
 * функции `estimate`). Алгоритм урезания идёт по фиксированному порядку
 * приоритетов (sources of truth):
 *
 *   1. `notes.md` — режутся секции с **верха** (старейшие первыми, REQ 4.1).
 *   2. `project.md` — режутся секции с **низа** (новейшие первыми, REQ 4.2).
 *   3. `user.md` — режутся секции с **низа** (REQ 4.3).
 *   4. Фоллбек: только заголовок `[Память]` без подсекций (REQ 4.4).
 *
 * Особенности:
 *  - Не мутирует `input.files` и любые входы (REQ 4.5).
 *  - Чистая функция: `estimate` инжектится снаружи, никаких глобальных
 *    зависимостей и эффектов.
 *  - `parseMemory` отбрасывает текст вне `## <key>`-секций — это
 *    документированное ограничение: чтобы запись попала под управление
 *    компактора, она должна быть записана через `<memory_save>`, а не
 *    свободным текстом в файле.
 *  - Для отрицательных бюджетов используется `Math.max(0, budget)`.
 *  - Если даже одиночный заголовок `[Память]` не помещается в бюджет
 *    (например, `budget === 0`), возвращается пустая строка — это
 *    единственный способ соблюсти строгий инвариант REQ 4.6.
 *
 * Leaf-модуль: импортирует только sibling leaf-модули
 * ({@link memorySectionCodec} и {@link memorySection}). Никакой связи с
 * `pricing.ts`, IPC, store или UI (REQ 21.1).
 */

import {
  parseMemory,
  serializeMemory,
  type MemoryEntries,
  type MemoryKey,
} from './memorySectionCodec'
import {
  assembleMemorySection,
  type MemoryFiles,
} from './memorySection'

/** Вход для {@link compactMemorySection}. */
export interface CompactInput {
  /** Текущее содержимое трёх Memory_File. НЕ мутируется. */
  files: MemoryFiles
  /** Лимит токенов на итоговую секцию. Отрицательные значения → 0. */
  budgetTokens: number
  /**
   * Инжектируемая оценка размера в токенах. Обычно
   * `estimateTokens` из `src/lib/pricing.ts`, но компактор не зависит
   * от этого модуля напрямую — это упрощает unit/property-тесты.
   */
  estimate: (text: string) => number
}

/**
 * Возвращает последний ключ Map. Нужен для урезания «с низа» — у Map
 * порядок итерации = insertion order, поэтому последний ключ — самая
 * свежая запись.
 *
 * Вызывающая сторона гарантирует `entries.size > 0`.
 */
function lastKeyOf<K, V>(entries: Map<K, V>): K {
  let last: K | undefined
  for (const k of entries.keys()) last = k
  // safe: пользователи функции проверяют size > 0 перед вызовом
  return last as K
}

/**
 * Возвращает первый ключ Map (самая старая запись по insertion order).
 *
 * Вызывающая сторона гарантирует `entries.size > 0`.
 */
function firstKeyOf<K, V>(entries: Map<K, V>): K {
  const next = entries.keys().next()
  // safe: пользователи функции проверяют size > 0 перед вызовом
  return next.value as K
}

/**
 * Сжимает Memory_Section до `budgetTokens` по алгоритму, описанному в
 * шапке модуля. Гарантирует `estimate(result) ≤ Math.max(0, budgetTokens)`.
 *
 * Чистая функция: не мутирует ни `input.files`, ни входные строки/мапы.
 * Все рабочие копии создаются через `parseMemory` (вернёт новый Map).
 */
export function compactMemorySection(input: CompactInput): string {
  const budget = Math.max(0, input.budgetTokens)
  const { files, estimate } = input

  // Fast path: исходная сборка уже помещается — возвращаем её verbatim,
  // сохраняя любые non-heading фрагменты (parseMemory их потеряет).
  const originalAssembled = assembleMemorySection(files)
  if (estimate(originalAssembled) <= budget) {
    return originalAssembled
  }

  // Рабочие копии — парсим в Map<MemoryKey, string>. parseMemory
  // возвращает новый Map; мутации этих копий не затрагивают input.
  const userEntries: MemoryEntries = parseMemory(files.user)
  const projectEntries: MemoryEntries = parseMemory(files.project)
  const notesEntries: MemoryEntries = parseMemory(files.notes)

  /** Пере-сборка секции из текущего состояния трёх Map-ов. */
  const assembleCurrent = (): string =>
    assembleMemorySection({
      user: serializeMemory(userEntries),
      project: serializeMemory(projectEntries),
      notes: serializeMemory(notesEntries),
    })

  // После roundtrip через parse/serialize строка может стать короче
  // (выпадает текст вне секций) — проверяем ещё раз перед урезанием.
  let current = assembleCurrent()
  if (estimate(current) <= budget) {
    return current
  }

  // Шаг 1: режем notes.md с верха (старейшие первыми, REQ 4.1).
  while (notesEntries.size > 0) {
    notesEntries.delete(firstKeyOf<MemoryKey, string>(notesEntries))
    current = assembleCurrent()
    if (estimate(current) <= budget) {
      return current
    }
  }

  // Шаг 2: режем project.md с низа (новейшие первыми, REQ 4.2).
  while (projectEntries.size > 0) {
    projectEntries.delete(lastKeyOf<MemoryKey, string>(projectEntries))
    current = assembleCurrent()
    if (estimate(current) <= budget) {
      return current
    }
  }

  // Шаг 3: режем user.md с низа (REQ 4.3).
  while (userEntries.size > 0) {
    userEntries.delete(lastKeyOf<MemoryKey, string>(userEntries))
    current = assembleCurrent()
    if (estimate(current) <= budget) {
      return current
    }
  }

  // Шаг 4: фоллбек — только заголовок `[Память]` (REQ 4.4).
  const headingOnly = '[Память]'
  if (estimate(headingOnly) <= budget) {
    return headingOnly
  }

  // Последний рубеж: даже одиночный heading не помещается. Возвращаем
  // пустую строку, чтобы строго соблюсти инвариант REQ 4.6.
  return ''
}
