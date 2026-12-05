/**
 * Skill_Injection_Assembler — leaf-модуль сборки блока инжекта skills в
 * системный промпт.
 *
 * Реализует требования REQ 10.1–10.3 и 21.1 из design.md / requirements.md:
 *
 *  - REQ 10.1: берёт top-3 skills (`scored.slice(0, 3)`).
 *  - REQ 10.2: для каждого выбранного skill формирует блок формата
 *    ```
 *    ## Skill: <name>
 *    <description>
 *
 *    <первые bodyLineLimit строк body>
 *    ```
 *    Между блоками двух skill-ов вставляется один пустой пробельный
 *    разделитель (`\n\n`) — это согласуется с form-feed-стилем
 *    {@link assembleMemorySection} и не порождает «слипшихся» секций.
 *  - REQ 10.3: если суммарная оценка > `budgetTokens`, выкидывает skills
 *    с **конца** массива по одному, пока не уложится ИЛИ массив пуст.
 *  - Возвращает пустую строку, если результирующий список пуст
 *    (`scored` сам по себе пуст, либо все были выкинуты бюджетом).
 *
 * Inject-pattern для `estimate` (REQ 21.1, тестируемость): функция
 * оценки токенов передаётся снаружи. Это позволяет property-тестам
 * использовать тривиальный `text => Math.ceil(text.length / 4)` без
 * затягивания зависимости `pricing.ts`.
 *
 * Leaf-модуль: единственный импорт — тип `ScoredSkill` из соседнего
 * `skillMatcher.ts` (REQ 21.1).
 */

import type { ScoredSkill } from './skillMatcher'

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/**
 * Вход для {@link assembleSkillInjection}.
 *
 *  - `scored` — выход {@link import('./skillMatcher').matchSkills}; уже
 *    отсортирован по `(score desc, matchedTags desc, name asc)`.
 *  - `estimate` — функция оценки размера текста в токенах. Обычно
 *    `estimateTokens` из `src/lib/pricing.ts`, но модуль не импортирует
 *    её напрямую (REQ 21.1, inject-pattern).
 *  - `budgetTokens` — верхний лимит для всего инжекта (по умолчанию
 *    1500, см. REQ 10.3 / Skill_Injection_Budget). Отрицательные
 *    значения трактуются как `0`.
 *  - `bodyLineLimit` — сколько первых строк body брать у каждого skill
 *    (по умолчанию 200, REQ 10.2). Отрицательные/нулевые значения дают
 *    пустой body для всех skills.
 */
export interface SkillInjectionInput {
  scored: ScoredSkill[]
  estimate: (text: string) => number
  budgetTokens: number
  bodyLineLimit: number
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Берёт первые `limit` строк `body` (split по `\n`, обратно join по
 * `\n`). Если `limit ≤ 0` — возвращает пустую строку. Если строк
 * меньше, чем `limit` — возвращает body как есть (без trailing-склейки
 * лишних newline-ов).
 *
 * Чистая: не мутирует вход.
 */
function takeFirstLines(body: string, limit: number): string {
  if (limit <= 0) return ''
  if (body === '') return ''
  const lines = body.split('\n')
  if (lines.length <= limit) return body
  return lines.slice(0, limit).join('\n')
}

/**
 * Форматирует один skill в блок REQ 10.2:
 *
 * ```
 * ## Skill: <name>
 * <description>
 *
 * <первые bodyLineLimit строк body>
 * ```
 *
 * Если body после truncation пуст — последняя строка не добавляется
 * (избегаем висящего trailing `\n`).
 *
 * Чистая: не мутирует `scored`.
 */
function formatSkillBlock(scored: ScoredSkill, bodyLineLimit: number): string {
  const { skill } = scored
  const head = `## Skill: ${skill.meta.name}\n${skill.meta.description}`
  const truncatedBody = takeFirstLines(skill.body, bodyLineLimit)
  if (truncatedBody === '') return head
  return `${head}\n\n${truncatedBody}`
}

/**
 * Собирает финальный текст инжекта из массива выбранных skills. Между
 * блоками двух skills вставляется пустая строка (`\n\n`), что
 * согласуется со стилем {@link assembleMemorySection} и не «слипает»
 * соседние секции.
 *
 * Возвращает пустую строку, если `selected.length === 0`.
 */
function joinBlocks(selected: ScoredSkill[], bodyLineLimit: number): string {
  if (selected.length === 0) return ''
  const blocks: string[] = []
  for (const s of selected) {
    blocks.push(formatSkillBlock(s, bodyLineLimit))
  }
  return blocks.join('\n\n')
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Дефолтный бюджет инжекта skills (REQ 10.3). */
export const SKILL_INJECTION_BUDGET_TOKENS = 1500

/**
 * Собирает блок Skill_Injection (REQ 10.1–10.3).
 *
 * Алгоритм:
 *  1. `selected = scored.slice(0, 3)` (REQ 10.1).
 *  2. Собрать `result = joinBlocks(selected, bodyLineLimit)`.
 *  3. Пока `estimate(result) > budgetTokens` — удалять skills с конца.
 *  4. Если `selected` опустел — вернуть `''`.
 */
export function assembleSkillInjection(input: SkillInjectionInput): string {
  const { estimate, bodyLineLimit } = input
  const budgetTokens = Math.max(0, input.budgetTokens)

  let selected: ScoredSkill[] = input.scored.slice(0, 3)
  if (selected.length === 0) return ''

  let result = joinBlocks(selected, bodyLineLimit)
  while (selected.length > 0 && estimate(result) > budgetTokens) {
    selected = selected.slice(0, -1)
    result = selected.length === 0 ? '' : joinBlocks(selected, bodyLineLimit)
  }

  return result
}
