/**
 * Skill_Matcher — leaf-модуль fuzzy-матчинга skills по `when`-паттернам
 * и tag-overlap.
 *
 * Реализует требования REQ 8.6, 9.1–9.6 и 21.1 из design.md / requirements.md:
 *
 *  - {@link buildSkillIndex} — собирает in-memory индекс skills с
 *    lowercased `byTag` map и flatten `byWhen` массивом (REQ 8.6).
 *  - {@link matchSkills} — pure-функция fuzzy-match по `userMessage`,
 *    возвращает массив `ScoredSkill[]`, отсортированный по
 *    `(score desc, matchedTags desc, skill.meta.name asc)` (REQ 9.4).
 *
 * Tokenizer (REQ 9.2): `lowercase + strip punctuation + split /\s+/`.
 * "Punctuation" — всё, что не является unicode-буквой, цифрой,
 * символом `_` или whitespace; такие символы заменяются на пробел до
 * split-а. Это работает и для ASCII, и для кириллицы, и для дефисов
 * внутри слов («react-component» → ["react", "component"]).
 *
 * Score (REQ 9.3): `max over patterns of |tokens(msg) ∩ tokens(pattern)|`.
 * Skill попадает в результат iff `score > 0`.
 *
 * matchedTags (REQ 9.4): `|tokens(msg) ∩ skill.tags.lowercased|`. Теги
 * сравниваются как целые lowercased-строки (без token-split-а внутри
 * тега), что соответствует литературному прочтению design.md и
 * соглашению `byTag` index-а.
 *
 * Детерминизм (REQ 9.5): итерация `index.skills` идёт в insertion-order;
 * сортировка стабильна (V8 Array.prototype.sort с Tim-sort); финальный
 * tie-break по `name` гарантирует уникальный порядок при равных score
 * и matchedTags.
 *
 * Чистая функция (REQ 9.6): не мутирует ни `userMessage`, ни `index`,
 * ни `index.skills` / `index.byTag` / `index.byWhen`. Все агрегаты —
 * локальные.
 *
 * Leaf-модуль: единственный импорт — типы `Skill` / `SkillFrontmatter`
 * из соседнего codec-а (REQ 21.1).
 */

import type { Skill, SkillFrontmatter } from './skillFrontmatterCodec'

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/**
 * In-memory представление skill-индекса (REQ 8.6).
 *
 *  - `skills` — исходный массив (insertion-order сохраняется для
 *    детерминизма {@link matchSkills}).
 *  - `byTag` — `Map<lowercased tag, Skill[]>`. Один skill попадает во
 *    все списки своих тегов; порядок skills внутри списка совпадает с
 *    их порядком в `skills`.
 *  - `byWhen` — flatten-массив пар `{ skill, pattern }`, по одной паре
 *    на каждый элемент `skill.meta.when`. Сохраняет порядок:
 *    сначала все patterns первого skill в порядке `when`, затем второго,
 *    и т.д.
 */
export interface SkillIndex {
  skills: Skill[]
  byTag: Map<string, Skill[]>
  byWhen: { skill: Skill; pattern: string }[]
}

/**
 * Результат match-а одного skill против userMessage. См. {@link matchSkills}.
 */
export interface ScoredSkill {
  skill: Skill
  score: number
  matchedTags: number
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Tokenizer (REQ 9.2): `lowercase + strip punctuation + split /\s+/`.
 *
 * Реализация:
 *  1. `text.toLowerCase()` — нормализация регистра (включая кириллицу).
 *  2. Замена всех символов, кроме unicode-букв (`\p{L}`), цифр (`\p{N}`),
 *     `_` и whitespace, на пробел. Это корректно строит границы слов:
 *     `"react-component"` → `"react component"` → `["react", "component"]`.
 *  3. `split(/\s+/)` + filter пустых токенов (которые получаются из
 *     ведущих/висящих/повторных пробелов).
 *  4. Возврат `Set<string>` — для O(1) lookup-ов в intersection-е и для
 *    автоматической дедупликации.
 *
 * Не мутирует вход.
 */
function tokenize(text: string): Set<string> {
  const cleaned = text.toLowerCase().replace(/[^\p{L}\p{N}_\s]/gu, ' ')
  const out = new Set<string>()
  for (const tok of cleaned.split(/\s+/)) {
    if (tok.length > 0) out.add(tok)
  }
  return out
}

/**
 * Размер пересечения двух множеств строк. Итерируется по меньшему
 * множеству для O(min(|a|, |b|)) сложности.
 */
function intersectionSize(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0
  const [small, large] = a.size <= b.size ? [a, b] : [b, a]
  let n = 0
  for (const x of small) if (large.has(x)) n++
  return n
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Строит {@link SkillIndex} из массива skills (REQ 8.6).
 *
 *  - `byTag`: для каждого `tag` в `skill.meta.tags` добавляет skill в
 *    список под ключом `tag.toLowerCase()`. Если у skill дубликат тега —
 *    skill попадёт в список один раз (за счёт сетоподобного guard).
 *  - `byWhen`: flatten в порядке (skill, pattern). Длина =
 *    `Σ skill.meta.when.length`.
 *
 * Чистая: не мутирует ни `skills`, ни элементы внутри. Возвращаемый
 * `SkillIndex.skills` ссылается на тот же массив (caller обязан не
 * мутировать его, см. REQ 9.6).
 */
export function buildSkillIndex(skills: Skill[]): SkillIndex {
  const byTag = new Map<string, Skill[]>()
  const byWhen: { skill: Skill; pattern: string }[] = []

  for (const skill of skills) {
    // Дедуплицируем теги внутри одного skill, чтобы он не попал в
    // `byTag.get(t)` дважды для повторяющегося тега.
    const seenTags = new Set<string>()
    for (const tag of skill.meta.tags) {
      const lower = tag.toLowerCase()
      if (seenTags.has(lower)) continue
      seenTags.add(lower)
      let list = byTag.get(lower)
      if (!list) {
        list = []
        byTag.set(lower, list)
      }
      list.push(skill)
    }

    for (const pattern of skill.meta.when) {
      byWhen.push({ skill, pattern })
    }
  }

  return { skills, byTag, byWhen }
}

/**
 * Fuzzy-матчинг skills против `userMessage` (REQ 9.1–9.6).
 *
 * Алгоритм:
 *  1. Токенизировать `userMessage` через {@link tokenize}.
 *  2. Для каждого `skill` из `index.skills`:
 *     - Для каждого `pattern` из `skill.meta.when` посчитать
 *       `|msgTokens ∩ tokenize(pattern)|`; взять max (REQ 9.3).
 *     - Если `score === 0` — пропустить (REQ 9.3).
 *     - Посчитать `matchedTags` как
 *       `|msgTokens ∩ {tag.toLowerCase() : tag ∈ skill.meta.tags}|`
 *       (REQ 9.4). Дубликаты тегов внутри одного skill учитываются
 *       один раз.
 *  3. Отсортировать результаты по `(score desc, matchedTags desc,
 *     name asc)` (REQ 9.4).
 *
 * Чистая, детерминированная (REQ 9.5, 9.6): не мутирует `userMessage`
 * и `index` (включая `skills` / `byTag` / `byWhen`). Все промежуточные
 * структуры — локальные.
 */
export function matchSkills(
  userMessage: string,
  index: SkillIndex,
): ScoredSkill[] {
  const msgTokens = tokenize(userMessage)
  const out: ScoredSkill[] = []

  for (const skill of index.skills) {
    let score = 0
    for (const pattern of skill.meta.when) {
      const patternTokens = tokenize(pattern)
      const overlap = intersectionSize(msgTokens, patternTokens)
      if (overlap > score) score = overlap
    }
    if (score === 0) continue

    // matchedTags — set-cardinality по lowercased тегам skill-а;
    // дубликаты тегов внутри skill учитываются один раз.
    let matchedTags = 0
    const seen = new Set<string>()
    for (const tag of skill.meta.tags) {
      const lower = tag.toLowerCase()
      if (seen.has(lower)) continue
      seen.add(lower)
      if (msgTokens.has(lower)) matchedTags++
    }

    out.push({ skill, score, matchedTags })
  }

  // Сортировка: score desc → matchedTags desc → name asc (REQ 9.4).
  // Tim-sort в V8 стабилен; финальный tie-break по `name` детерминирует
  // порядок и при равных `name` (что для одного skill маловероятно, но
  // допустимо: тогда возвращается исходный относительный порядок).
  out.sort((a, b) => {
    if (a.score !== b.score) return b.score - a.score
    if (a.matchedTags !== b.matchedTags) return b.matchedTags - a.matchedTags
    const an = a.skill.meta.name
    const bn = b.skill.meta.name
    if (an < bn) return -1
    if (an > bn) return 1
    return 0
  })

  return out
}

// ---------------------------------------------------------------------------
// Re-exports for caller convenience (no new types — keeps leaf-status).
// ---------------------------------------------------------------------------

export type { Skill, SkillFrontmatter }
