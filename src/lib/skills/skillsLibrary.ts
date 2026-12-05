/**
 * Skills_Library — orchestrator подсистемы Skills (REQ 8, REQ 10, REQ 11.2).
 *
 * Тонкий layer поверх leaf-модулей:
 *  - {@link parseSkill}, {@link SkillParseError} — codec.
 *  - {@link buildSkillIndex}, {@link matchSkills}, {@link SkillIndex} — matcher.
 *  - {@link assembleSkillInjection} — injection assembler.
 *  - {@link listSkills}, {@link readSkill}, {@link bootstrapSkills} — renderer
 *    wrapper (двойная PathSandbox-валидация выполняется внутри них).
 *  - {@link estimateTokens} из `pricing.ts` — оценка размера инжекта.
 *
 * Контракт:
 *
 *  - {@link SkillsLibrary.init} — первичный запуск на проект:
 *    `bootstrapSkills` (idempotent, no-op если директория уже есть —
 *    REQ 11.2) → {@link SkillsLibrary.rebuild}.
 *
 *  - {@link SkillsLibrary.rebuild} — re-list + re-parse + buildSkillIndex.
 *    `listSkills` возвращает refs; для каждого — `readSkill` + `parseSkill`.
 *    Если `parseSkill` бросает {@link SkillParseError} — `console.warn`
 *    с file path и `error.code`, skill в индекс не попадает (REQ 8.3).
 *    Если `readSkill` упал по другой причине (например, EACCES) —
 *    тоже warn и skip, чтобы один битый файл не валил весь rebuild.
 *
 *  - {@link SkillsLibrary.matchAndInject} — pure helper для agent loop:
 *    при `flags.skills === false` → `''` (REQ 10.6); при пустом
 *    `matchSkills` → `''` (REQ 10.5); иначе — `assembleSkillInjection`
 *    с бюджетом 1500 токенов и `bodyLineLimit` 200 строк
 *    (REQ 10.1, 10.2, 10.3).
 *
 * Этот модуль НЕ импортирует ни `store`, ни `agentLoop`, ни UI — он
 * передаёт `SkillIndex` через аргументы и параметры. Источник истины
 * для индекса — `store` (см. задача 26); этот orchestrator просто
 * умеет его строить и применять.
 */

import { estimateTokens } from '../pricing'
import {
  parseSkill,
  SkillParseError,
  type Skill,
} from './skillFrontmatterCodec'
import {
  buildSkillIndex,
  matchSkills,
  type SkillIndex,
  type ScoredSkill,
} from './skillMatcher'
import { assembleSkillInjection, SKILL_INJECTION_BUDGET_TOKENS } from './skillInjection'
import {
  bootstrapSkills,
  listSkills,
  readSkill,
  type SkillFileRef,
} from './skills'
import { embedText } from './embedClient'
import {
  hashSkillContent,
  loadCache,
  lookupCache,
  putCache,
  pruneCache,
  saveCache,
} from './embedCache'
import { detectStacks, type Stack } from './projectStack'
import { semanticMatchSkills, skillKey } from './semanticMatcher'

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/**
 * Минимальный поднабор `SubsystemFlags`, который нужен Skills_Library.
 * Использование структурного подмножества вместо импорта полного
 * `SubsystemFlags` развязывает orchestrator с `src/types/settings.ts`
 * (упрощает unit-тесты, не требует stub-ить весь набор флагов).
 */
export interface SkillsFlags {
  skills: boolean
  /** Включает семантический матчинг (Ollama embeddings + stack-aware). */
  skillsSemantic?: boolean
}

/**
 * Семантический контекст: embeddings всех skills + detected стеки
 * проекта. Строится один раз при `init()` (или при `rebuildSemantic()`),
 * хранится в store, передаётся в `matchAndInject`. Если `null` —
 * семантика не доступна, библиотека использует substring-фоллбек.
 */
export interface SkillsSemanticContext {
  /** Map: `category/name` → embedding (Float64Array). */
  skillEmbeddings: Map<string, Float64Array>
  /** Detected стеки проекта. */
  stacks: Set<Stack>
  /** Имя embed-модели, использованной для индекса. */
  embedModel: string
}

/** Аргументы {@link SkillsLibrary.matchAndInject}. */
export interface MatchAndInjectInput {
  userMessage: string
  index: SkillIndex
  flags: SkillsFlags
  /**
   * Опциональный семантический контекст. Если передан и
   * `flags.skillsSemantic === true` — используется semanticMatcher;
   * иначе — substring через matchSkills.
   *
   * Эмбеддинг user-message здесь — уже посчитан caller-ом (агент loop
   * делает это асинхронно параллельно с подготовкой остального промпта,
   * см. `agentLoop.ts`).
   */
  semantic?: {
    ctx: SkillsSemanticContext | null
    userEmbedding: Float64Array | null
  }
}

/**
 * Public-контракт orchestrator-а. Singleton-инстанс экспортируется как
 * {@link skillsLibrary}; интерфейс выделен ради удобства unit-тестов
 * (можно подменить inline-моком).
 */
export interface SkillsLibrary {
  /**
   * Первичная инициализация для проекта:
   *  1. {@link bootstrapSkills} — копирует bundled skills, если
   *     `<projectRoot>/.februus/skills/` отсутствует (REQ 11.2).
   *     Идемпотентен — повторный вызов на готовом проекте no-op.
   *  2. {@link SkillsLibrary.rebuild} — собирает {@link SkillIndex} из
   *     всего, что есть на диске (REQ 8.1).
   *
   * При фатальной ошибке `bootstrapSkills` (например, IPC недоступен)
   * — пробрасываем; caller (`store.rebuildSkillIndex`, `Settings`
   * toggle) сам решает как реагировать.
   */
  init(projectRoot: string): Promise<SkillIndex>

  /**
   * Перестроить индекс с диска. Вызывается:
   *  - после `<skill_save>` / `<skill_update>` (REQ 8.5);
   *  - после удаления skill через {@link SkillsPanel};
   *  - при включении `flags.skills` в Settings.
   *
   * Возвращает новый {@link SkillIndex}. Битые файлы (`SkillParseError`
   * или I/O ошибка чтения) логируются через `console.warn` и пропуска-
   * ются (REQ 8.3) — один кривой файл не должен ломать весь индекс.
   */
  rebuild(projectRoot: string): Promise<SkillIndex>

  /**
   * Построить семантический контекст: embed всех skills + detect стеков
   * проекта. Использует кэш `.februus/skills/.embeddings.json` —
   * эмбеддит только новые/изменённые skills.
   *
   * Возвращает `null` если Ollama недоступна / нет embed-модели, или
   * если ничего не удалось эмбеддить. Это сигнал caller-у, что нужно
   * работать в substring-режиме.
   */
  buildSemanticContext(
    projectRoot: string,
    index: SkillIndex,
    options?: { embedModel?: string; ollamaBaseUrl?: string },
  ): Promise<SkillsSemanticContext | null>

  /**
   * Посчитать эмбеддинг для одного user-message (для использования
   * в `matchAndInject`). Возвращает `null` при любой проблеме —
   * caller отвечает за фоллбек.
   */
  embedUserMessage(
    text: string,
    options?: { embedModel?: string; ollamaBaseUrl?: string; timeoutMs?: number },
  ): Promise<Float64Array | null>

  /**
   * Вычислить блок инжекта в системный промпт для текущего
   * `userMessage` и `index`.
   *
   * Возвращает `''` если:
   *  - `flags.skills === false` (REQ 10.6);
   *  - матчер не нашёл ни одного релевантного skill (REQ 10.5);
   *  - бюджет 1500 токенов исчерпан до того, как добавили хоть один
   *    skill (REQ 10.3).
   */
  matchAndInject(input: MatchAndInjectInput): string
}

// ---------------------------------------------------------------------------
// Internal: skill injection constants
// ---------------------------------------------------------------------------

/** Сколько первых строк body брать у каждого выбранного skill (REQ 10.2). */
const SKILL_INJECTION_BODY_LINE_LIMIT = 200

// ---------------------------------------------------------------------------
// Internal: парсинг одного skill-файла с graceful skip
// ---------------------------------------------------------------------------

/**
 * Прочитать и распарсить один skill-файл. Возвращает {@link Skill} или
 * `null` если файл невалиден / нечитаем. В случае `null` уже выведен
 * `console.warn` (REQ 8.3).
 *
 * Не бросает — gracefully degrade'ит на per-file ошибках, чтобы один
 * битый skill не валил весь индекс.
 */
async function tryLoadSkill(
  projectRoot: string,
  ref: SkillFileRef,
): Promise<Skill | null> {
  let content: string
  try {
    content = await readSkill(projectRoot, ref)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.warn(`[skills] read failed: ${ref.path}: ${msg}`)
    return null
  }

  try {
    const { meta, body } = parseSkill(content)
    return { meta, body, path: ref.path }
  } catch (err) {
    if (err instanceof SkillParseError) {
      // REQ 8.3: console.warn с file path и error code.
      console.warn(
        `[skills] parse failed: ${ref.path}: ${err.code}` +
          (err.field ? ` (field=${err.field})` : ''),
      )
      return null
    }
    // Неожиданная ошибка из парсера — тоже не валим весь rebuild.
    const msg = err instanceof Error ? err.message : String(err)
    console.warn(`[skills] parse error: ${ref.path}: ${msg}`)
    return null
  }
}

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------

class SkillsLibraryImpl implements SkillsLibrary {
  async init(projectRoot: string): Promise<SkillIndex> {
    // REQ 11.2: bootstrap идемпотентен — main вернёт `copied: 0` если
    // директория уже есть. Делаем это до rebuild, чтобы при первом
    // открытии проекта в индекс сразу попали bundled skills.
    await bootstrapSkills(projectRoot)
    return this.rebuild(projectRoot)
  }

  async rebuild(projectRoot: string): Promise<SkillIndex> {
    // REQ 8.1: list всех skill-файлов под `<projectRoot>/.februus/skills/`.
    let refs: SkillFileRef[]
    try {
      refs = await listSkills(projectRoot)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.warn(`[skills] list failed: ${msg}`)
      return buildSkillIndex([])
    }

    const loaded = await Promise.all(
      refs.map((ref) => tryLoadSkill(projectRoot, ref)),
    )
    const skills: Skill[] = []
    for (const s of loaded) {
      if (s !== null) skills.push(s)
    }

    return buildSkillIndex(skills)
  }

  /**
   * Эмбеддит все skills с использованием кэша. Параллелим запросы по
   * 4 штуки за раз — Ollama не любит когда ей бросают 50 параллельных
   * embed-запросов (cold-load очереди).
   */
  async buildSemanticContext(
    projectRoot: string,
    index: SkillIndex,
    options?: { embedModel?: string; ollamaBaseUrl?: string },
  ): Promise<SkillsSemanticContext | null> {
    const embedModel = options?.embedModel ?? 'nomic-embed-text'
    const baseUrl = options?.ollamaBaseUrl ?? 'http://localhost:11434'

    if (index.skills.length === 0) {
      // Пустой индекс — даём минимальный контекст с stacks, чтобы UI
      // не показывал «семантика недоступна».
      const stacks = await detectProjectStacks(projectRoot)
      return {
        skillEmbeddings: new Map(),
        stacks,
        embedModel,
      }
    }

    // 1) Загружаем дисковый кэш и собираем contentHash для каждого skill.
    const cache = await loadCache(projectRoot)
    const hashes = new Map<string, string>()
    for (const skill of index.skills) {
      const key = skillKey(skill.meta.category, skill.meta.name)
      // Хэш считаем по фронтматтер + body, как сериализуется на диск.
      // Достаточно body + name для нашего use-case (frontmatter в основном
      // повторяется), но возьмём всё ради надёжности.
      const content = serializeForHash(skill)
      hashes.set(key, hashSkillContent(content))
    }

    // 2) Параллельный embed с конкурентностью 4. Кэш-hit идёт без
    // network-запросов. Если 3 подряд `null` — считаем что Ollama не
    // отвечает и сдаёмся (probe-fail).
    const embeddings = new Map<string, Float64Array>()
    let updatedCache = cache
    let consecutiveFails = 0
    let totalEmbedded = 0

    const queue = index.skills.slice()
    const concurrency = 4
    async function worker(this: void) {
      while (queue.length > 0) {
        const skill = queue.shift()
        if (!skill) return
        const key = skillKey(skill.meta.category, skill.meta.name)
        const hash = hashes.get(key)!
        // Cache hit?
        const cached = lookupCache(updatedCache, embedModel, hash)
        if (cached) {
          embeddings.set(key, cached)
          consecutiveFails = 0
          continue
        }
        // Cache miss — embed.
        const text = embedTextRepresentation(skill)
        const vec = await embedText(text, { baseUrl, model: embedModel })
        if (vec) {
          embeddings.set(key, vec)
          updatedCache = putCache(updatedCache, embedModel, hash, vec)
          totalEmbedded += 1
          consecutiveFails = 0
        } else {
          consecutiveFails += 1
          if (consecutiveFails >= 3) {
            // Ollama явно не отвечает — выбрасываем оставшуюся очередь.
            queue.length = 0
            return
          }
        }
      }
    }

    const workers: Promise<void>[] = []
    for (let i = 0; i < concurrency; i++) workers.push(worker())
    await Promise.all(workers)

    // 3) Если совсем ничего не получилось — возвращаем null (substring fallback).
    if (embeddings.size === 0) {
      return null
    }

    // 4) Pruning: убираем из кэша записи, которых нет в текущем индексе.
    const keep = new Set<string>(hashes.values())
    updatedCache = pruneCache(updatedCache, keep)

    // 5) Сохраняем кэш если что-то поменялось.
    if (totalEmbedded > 0) {
      await saveCache(projectRoot, updatedCache)
    }

    // 6) Detect стеки проекта.
    const stacks = await detectProjectStacks(projectRoot)

    return {
      skillEmbeddings: embeddings,
      stacks,
      embedModel,
    }
  }

  async embedUserMessage(
    text: string,
    options?: { embedModel?: string; ollamaBaseUrl?: string; timeoutMs?: number },
  ): Promise<Float64Array | null> {
    if (!text || text.trim().length === 0) return null
    return embedText(text, {
      baseUrl: options?.ollamaBaseUrl,
      model: options?.embedModel ?? 'nomic-embed-text',
      timeoutMs: options?.timeoutMs,
    })
  }

  matchAndInject(input: MatchAndInjectInput): string {
    if (!input.flags.skills) return ''

    // Решаем какой матчер использовать.
    const useSemantic =
      input.flags.skillsSemantic === true &&
      input.semantic?.ctx !== null &&
      input.semantic?.ctx !== undefined

    // Получаем ScoredSkill[] — единый формат для assembleSkillInjection.
    let scored: ScoredSkill[]
    if (useSemantic && input.semantic?.ctx) {
      const semScored = semanticMatchSkills({
        userMessage: input.userMessage,
        index: input.index,
        userEmbedding: input.semantic.userEmbedding,
        skillEmbeddings: input.semantic.ctx.skillEmbeddings,
        stacks: input.semantic.ctx.stacks,
      })
      // Конвертируем SemanticScored → ScoredSkill, сохраняя порядок.
      // assembleSkillInjection использует только `skill` и `score` для
      // топ-3 и бюджета — `score` подменяем на нормализованный finalScore
      // умноженный на 100 (целое число для совместимости).
      scored = semScored.map((s) => ({
        skill: s.skill,
        score: Math.max(1, Math.round(s.finalScore * 100)),
        matchedTags: s.matchedTags,
      }))
    } else {
      scored = matchSkills(input.userMessage, input.index)
    }

    if (scored.length === 0) return ''

    return assembleSkillInjection({
      scored,
      estimate: estimateTokens,
      budgetTokens: SKILL_INJECTION_BUDGET_TOKENS,
      bodyLineLimit: SKILL_INJECTION_BODY_LINE_LIMIT,
    })
  }
}

// ---------------------------------------------------------------------------
// Internal helpers for embedding
// ---------------------------------------------------------------------------

/**
 * Текстовое представление skill для эмбеддинга. Включаем самое
 * информативное: name, description, tags, и первые ~30 строк body.
 * Это даёт хороший семантический сигнал, но не раздувает запрос
 * до тысяч токенов.
 */
function embedTextRepresentation(skill: Skill): string {
  const parts: string[] = []
  parts.push(`Skill: ${skill.meta.name}`)
  if (skill.meta.description) parts.push(`Описание: ${skill.meta.description}`)
  if (skill.meta.tags.length > 0) {
    parts.push(`Теги: ${skill.meta.tags.join(', ')}`)
  }
  if (skill.meta.when && skill.meta.when.length > 0) {
    parts.push(`Когда применять: ${skill.meta.when.join('; ')}`)
  }
  // Первые 30 строк body — обычно самая суть skill-а.
  const bodyLines = skill.body.split('\n').slice(0, 30).join('\n')
  if (bodyLines.trim().length > 0) {
    parts.push(bodyLines)
  }
  return parts.join('\n\n')
}

/**
 * Сериализация skill-а в строку для хэширования. Нам не нужен
 * стабильный YAML-формат (как `serializeSkill`) — достаточно
 * стабильно-detertminированной строки от меты + body.
 */
function serializeForHash(skill: Skill): string {
  const tags = skill.meta.tags.slice().sort().join(',')
  const when = (skill.meta.when ?? []).slice().sort().join(',')
  return [
    skill.meta.category,
    skill.meta.name,
    skill.meta.description ?? '',
    tags,
    when,
    skill.body,
  ].join('\n---\n')
}

/**
 * Список файлов проекта через IPC + детект стеков. Возвращает пустой
 * Set при любой ошибке.
 */
async function detectProjectStacks(projectRoot: string): Promise<Set<Stack>> {
  if (!projectRoot) return new Set()
  const w = (typeof window !== 'undefined' ? window : null) as
    | { februus?: { listFiles?: unknown } }
    | null
  const listFiles = w?.februus?.listFiles
  if (typeof listFiles !== 'function') return new Set()
  try {
    const all = await (listFiles as (root: string) => Promise<string[]>)(projectRoot)
    return detectStacks(all)
  } catch {
    return new Set()
  }
}

// ---------------------------------------------------------------------------
// Singleton export
// ---------------------------------------------------------------------------

/**
 * Один общий instance на всё приложение. Он stateless (не хранит index
 * внутри — index живёт в `store`), поэтому singleton безопасен и
 * упрощает wiring в `store.rebuildSkillIndex` / `agentLoop` / `Settings`.
 */
export const skillsLibrary: SkillsLibrary = new SkillsLibraryImpl()
