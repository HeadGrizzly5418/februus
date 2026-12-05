/**
 * semanticMatcher — улучшенный матчер skills c эмбеддингами и
 * стек-aware скорингом. Слой ПОВЕРХ старого `matchSkills`.
 *
 * Контракт graceful-fallback:
 *   1. Если `embeddings === null` (модели нет / Ollama выключена) →
 *      работает только substring через `matchSkills`.
 *   2. Если `embeddings` есть, но user-message embedding не получился
 *      (timeout) → тоже substring.
 *   3. Если есть оба — комбинируем: substring score (норм. 0..1) +
 *      cosine similarity (0..1, отбрасываем отрицательные) с весами
 *      0.4 / 0.6 — семантика чуть важнее, потому что substring уже
 *      учтён в `matchSkills` в виде целочисленного `score`.
 *   4. Stack-bonus: skills с тегом, совпадающим с одним из стеков
 *      проекта → +0.10. Skills с тегом, противоречащим стеку →
 *      −0.15. Без stack-info → бонус 0 (нейтрально).
 *
 * Чистая функция: не дёргает IPC/network. Все вычисления синхронные;
 * caller (skillsLibrary.matchAndInject) предварительно подгружает
 * эмбеддинги и стеки.
 */

import { matchSkills, type ScoredSkill, type SkillIndex } from './skillMatcher'
import { cosineSimilarity } from './embedClient'
import { tagMatchesStack, type Stack } from './projectStack'

export interface SemanticMatchInput {
  userMessage: string
  index: SkillIndex
  /** Эмбеддинг user-message. `null` — фоллбек на substring. */
  userEmbedding: Float64Array | null
  /**
   * Map: skill identity (`category/name`) → embedding-вектор. Если
   * для skill вектора нет — он скорится только substring-ом.
   */
  skillEmbeddings: Map<string, Float64Array>
  /**
   * Обнаруженные стеки проекта. Пустой Set — без stack-bonus
   * (нейтрально).
   */
  stacks: Set<Stack>
}

export interface SemanticScored extends ScoredSkill {
  /** Финальный комбинированный score [0..1+]. */
  finalScore: number
  /**
   * Источник скоринга: `'semantic'` — был использован cosine,
   * `'substring'` — фоллбек на старый матчер.
   */
  via: 'semantic' | 'substring'
}

const WEIGHT_SUBSTRING = 0.4
const WEIGHT_SEMANTIC = 0.6
const STACK_MATCH_BONUS = 0.10
const STACK_MISMATCH_PENALTY = -0.15

/**
 * Skills, у которых есть «стек-теги» (react, python, go и т.п.). Если
 * skill имеет хотя бы один стек-тег и НИ ОДИН не совпадает с
 * detected стеком проекта — применяем штраф.
 *
 * Если у skill вообще нет стек-тегов — он считается «универсальным»
 * (например, git-skill, refactor-skill), штраф не применяется.
 */
const STACK_TAG_VOCABULARY = new Set<string>([
  'react', 'vue', 'svelte', 'angular', 'next', 'vite',
  'node', 'js', 'javascript', 'nodejs', 'ts', 'typescript',
  'python', 'py', 'django', 'fastapi', 'flask',
  'go', 'golang', 'rust', 'java', 'kotlin',
  'electron', 'tailwind', 'tailwindcss', 'tw', 'docker',
])

/**
 * Identity skill для маппинга `skillEmbeddings`. Соответствует
 * ключу, используемому в `embedCache` (через contentHash).
 */
export function skillKey(category: string, name: string): string {
  return `${category}/${name}`
}

/**
 * Главный алгоритм. Возвращает отсортированный по `finalScore desc`
 * список скоренных skills. Сохраняет совместимость с `ScoredSkill`
 * (`score` и `matchedTags` остаются в точности теми же что и у
 * substring-матчера).
 */
export function semanticMatchSkills(input: SemanticMatchInput): SemanticScored[] {
  const substringResults = matchSkills(input.userMessage, input.index)
  // substringScore нормализуем в 0..1 по максимуму. Если все равны 0 —
  // используем 1, чтобы не делить на ноль (но матч пустой → ничего и
  // не вернётся ниже).
  const maxSubstring =
    substringResults.length > 0
      ? Math.max(...substringResults.map((r) => r.score))
      : 1

  const haveSemantic = input.userEmbedding !== null
  const out: SemanticScored[] = []

  // Идём по ВСЕМ skills (не только substring-matched), потому что
  // семантика может найти то, что substring пропустил («React component»
  // ↔ «компонент»). Substring-only skills тоже попадают если у них
  // score > 0.
  const seen = new Set<string>()
  for (const sub of substringResults) {
    seen.add(skillKey(sub.skill.meta.category, sub.skill.meta.name))
  }

  // 1) Скорим substring-матчи.
  for (const sub of substringResults) {
    const key = skillKey(sub.skill.meta.category, sub.skill.meta.name)
    const subNorm = sub.score / maxSubstring
    let semNorm = 0
    let via: 'semantic' | 'substring' = 'substring'
    if (haveSemantic) {
      const skillVec = input.skillEmbeddings.get(key)
      if (skillVec && input.userEmbedding) {
        const c = cosineSimilarity(input.userEmbedding, skillVec)
        if (c > 0) {
          semNorm = c
          via = 'semantic'
        }
      }
    }
    const stackAdj = stackAdjustment(sub.skill.meta.tags, input.stacks)
    const final = combineScores(subNorm, semNorm, haveSemantic) + stackAdj
    out.push({ ...sub, finalScore: final, via })
  }

  // 2) Семантика-only skills: если есть user-embedding, проверяем все
  // skills, которые НЕ попали в substring-результат, и берём те, у
  // которых cosine ≥ порог (0.55 — эмпирический минимум для
  // nomic-embed-text, ниже — слишком общие совпадения).
  if (haveSemantic && input.userEmbedding) {
    for (const skill of input.index.skills) {
      const key = skillKey(skill.meta.category, skill.meta.name)
      if (seen.has(key)) continue
      const vec = input.skillEmbeddings.get(key)
      if (!vec) continue
      const c = cosineSimilarity(input.userEmbedding, vec)
      if (c < 0.55) continue
      const stackAdj = stackAdjustment(skill.meta.tags, input.stacks)
      const final = combineScores(0, c, true) + stackAdj
      out.push({
        skill,
        score: 0,
        matchedTags: 0,
        finalScore: final,
        via: 'semantic',
      })
    }
  }

  // Сортировка по finalScore desc → matchedTags desc → name asc.
  out.sort((a, b) => {
    if (a.finalScore !== b.finalScore) return b.finalScore - a.finalScore
    if (a.matchedTags !== b.matchedTags) return b.matchedTags - a.matchedTags
    const an = a.skill.meta.name
    const bn = b.skill.meta.name
    if (an < bn) return -1
    if (an > bn) return 1
    return 0
  })

  return out
}

/**
 * Объединение substring-скора и семантического. При отсутствии
 * семантики работает только substring (вес 1.0). Это сохраняет
 * совместимость со старым поведением.
 */
function combineScores(subNorm: number, semNorm: number, hasSemantic: boolean): number {
  if (!hasSemantic) return subNorm
  return WEIGHT_SUBSTRING * subNorm + WEIGHT_SEMANTIC * semNorm
}

/**
 * Считает stack-bonus/penalty по тегам skill-а. Если у skill ВСЕ
 * стек-теги совпадают со стеками проекта → +bonus. Если есть стек-тег,
 * который НЕ совпадает ни с одним стеком проекта → −penalty. Если
 * стек-тегов нет вообще или нет stacks → 0 (нейтрально).
 *
 * Логика «есть НЕсовпадающий стек-тег» защищает от ложного буста
 * для react-skill в python-проекте.
 */
function stackAdjustment(tags: string[], stacks: Set<Stack>): number {
  if (stacks.size === 0) return 0
  let hasStackTag = false
  let hasMatch = false
  let hasMismatch = false
  for (const tag of tags) {
    const lower = tag.toLowerCase()
    if (!STACK_TAG_VOCABULARY.has(lower)) continue
    hasStackTag = true
    if (tagMatchesStack(lower, stacks)) hasMatch = true
    else hasMismatch = true
  }
  if (!hasStackTag) return 0
  if (hasMatch && !hasMismatch) return STACK_MATCH_BONUS
  if (hasMismatch && !hasMatch) return STACK_MISMATCH_PENALTY
  // Mixed (skill релевантен и текущему стеку, и каким-то другим):
  // даём небольшой бонус, потому что хотя бы один стек подходит.
  return STACK_MATCH_BONUS / 2
}
