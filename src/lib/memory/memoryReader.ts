/**
 * Memory_Reader — orchestrator чтения трёх Memory_File и сборки секции
 * `[Память]` для системного промпта.
 *
 * Часть подсистемы Februus v0.9.0 «Memory layer». Полный pipeline:
 *
 *   1. Read 3 files (`user.md`, `project.md`, `notes.md`) parallel-ом
 *      через `readMemoryFile` (renderer wrapper) — REQ 2.1.
 *   2. Сборка секции `[Память]` через `assembleMemorySection` —
 *      гарантирует порядок user → project → notes (REQ 3.1) и пустую
 *      строку, если все три файла пусты (REQ 3.2).
 *   3. Урезание до 25% от `contextWindowTokens` через
 *      `compactMemorySection` — REQ 4.6.
 *
 * ## Short-circuit без IPC (REQ 2.3, 2.4, 3.3)
 *
 * Если `flags.memory === false` ИЛИ `projectRoot === null` — функция
 * возвращает `''` СРАЗУ, не вызывая `readMemoryFile`. Это даёт
 * byte-for-byte идентичное поведение v0.8.x при выключенной подсистеме
 * (REQ 21.3) — никаких IPC, никаких console.warn.
 *
 * ## Graceful degradation (REQ 2.2, 2.5)
 *
 * `readMemoryFile` сам нормализует ENOENT в пустую строку и логирует
 * остальные IPC-сбои через `console.warn`. На случай, если выше
 * (sandbox-validation, баги bridge) поднимется неожиданное исключение
 * — мы оборачиваем каждое чтение в `.catch()` с тем же контрактом:
 * ENOENT-подобные ошибки → `''` молча, прочие → `console.warn` + `''`.
 * Это defence-in-depth: даже при изменениях нижележащих слоёв
 * Memory_Reader не уронит agent loop.
 *
 * ## Бюджет 25% (REQ 4.6, design.md § Future work — Multi-key Mesh)
 *
 * `budgetTokens = Math.floor(contextWindowTokens * 0.25)`. `Math.floor`
 * — чтобы для нечётного окна не округлять вверх и не нарушать строгий
 * инвариант `estimateTokens(result) ≤ Memory_Budget`.
 *
 * ## Зависимости
 *
 * - `memory.ts` — renderer wrapper для IPC-чтения (sibling).
 * - `memorySection.ts` — leaf-сборка секции (sibling).
 * - `memoryCompactor.ts` — leaf-урезание (sibling).
 * - `pricing.ts` — `estimateTokens` для оценки бюджета. Инжектится в
 *   `compactMemorySection` через параметр `estimate`, чтобы leaf-модуль
 *   компактора оставался изолирован от pricing.
 */

import { estimateTokens } from '../pricing'
import { readMemoryFile, type MemoryFile } from './memory'
import { assembleMemorySection, type MemoryFiles } from './memorySection'
import { compactMemorySection } from './memoryCompactor'

/** Опции для {@link loadMemorySection}. */
export interface MemoryReaderOptions {
  /** Корень проекта. `null` → подсистема выключена для текущей сессии. */
  projectRoot: string | null
  /** Подмножество `SubsystemFlags`, нужное Memory_Reader-у. */
  flags: { memory: boolean }
  /**
   * Размер контекстного окна провайдера в токенах. Используется как
   * база для `Memory_Budget = floor(contextWindowTokens * 0.25)`.
   * Источник истины: `provider.contextWindow ?? effectiveTotalContext`.
   */
  contextWindowTokens: number
}

/** Доля контекстного окна, выделяемая под Memory_Section. */
const MEMORY_BUDGET_FRACTION = 0.25

/**
 * Безопасное чтение одного Memory_File. `readMemoryFile` уже
 * нормализует ENOENT и логирует прочие ошибки — этот wrapper закрывает
 * остаточные риски (sandbox-исключения, нарушения bridge-контракта),
 * чтобы ни одно исключение не утекло в `Promise.all` и не уронило
 * сборку секции (REQ 2.2, 2.5).
 */
async function safeRead(
  projectRoot: string,
  file: MemoryFile,
): Promise<string> {
  try {
    return await readMemoryFile(projectRoot, file)
  } catch (err) {
    // ENOENT может прилететь только если кто-то ниже сменит контракт и
    // начнёт бросать его как исключение. Сейчас этого не происходит,
    // но мы остаёмся в духе REQ 2.2 — отсутствующий файл = `''`
    // молча, без шума в логах.
    const code = (err as NodeJS.ErrnoException | undefined)?.code
    if (code === 'ENOENT') return ''
    console.warn(
      `[memory] loadMemorySection: read ${file}.md failed: ` +
        `${err instanceof Error ? err.message : String(err)}; ` +
        `using empty string`,
    )
    return ''
  }
}

/**
 * Полный pipeline Memory_Reader: read → assemble → compact → return.
 *
 * - Возвращает `''` без IPC, если `flags.memory === false` ИЛИ
 *   `projectRoot === null` (REQ 2.3, 2.4, 3.3).
 * - Возвращает `''`, если все три файла пусты (REQ 3.2).
 * - Иначе возвращает строку, прошедшую через {@link compactMemorySection}
 *   и удовлетворяющую `estimateTokens(result) ≤ floor(contextWindowTokens * 0.25)`
 *   (REQ 4.6).
 */
export async function loadMemorySection(
  opts: MemoryReaderOptions,
): Promise<string> {
  // REQ 2.3, 2.4, 3.3 — short-circuit без IPC.
  if (!opts.flags.memory || opts.projectRoot === null) return ''

  const projectRoot = opts.projectRoot

  // REQ 2.1 — три чтения параллельно. REQ 2.2/2.5 — каждое чтение
  // обёрнуто в safeRead, поэтому Promise.all не упадёт.
  const [user, project, notes] = await Promise.all([
    safeRead(projectRoot, 'user'),
    safeRead(projectRoot, 'project'),
    safeRead(projectRoot, 'notes'),
  ])

  const files: MemoryFiles = { user, project, notes }

  const assembled = assembleMemorySection(files)
  // REQ 3.2 — если все три файла были пустыми, секция не вставляется.
  if (assembled === '') return ''

  // REQ 4.6 — бюджет 25% от окна контекста, floor для строгого
  // соблюдения инварианта.
  const budgetTokens = Math.floor(opts.contextWindowTokens * MEMORY_BUDGET_FRACTION)

  return compactMemorySection({
    files,
    budgetTokens,
    estimate: estimateTokens,
  })
}
