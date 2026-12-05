/**
 * Embedding-кэш для skills. Хранится в
 * `<projectRoot>/.februus/skills/.embeddings.json`.
 *
 * Контракт:
 *  - Ключ — `SHA-1(skill content)`. Меняется тело skill — пересчитываем
 *    только его, остальные читаем из кэша.
 *  - Значение — массив чисел (sequence of float64), плюс размер
 *    (`dim`) и timestamp создания.
 *  - Файл версионируется (`version: 1`). Несовместимая версия —
 *    игнорируем кэш и пересоздаём.
 *
 * Cache хранится в .februus/skills/, но НЕ попадает в `listSkills`
 * (main-handler фильтрует только `*.md`-файлы). Так что обратная
 * совместимость не страдает.
 *
 * Все операции best-effort: если IPC падает — кэш считается пустым,
 * семантический матчер просто заново посчитает эмбеддинги. Никаких
 * исключений в кейсы фоллбека.
 */

export interface CachedEmbedding {
  /** Float64 значения вектора, сериализованные как обычный массив. */
  vector: number[]
  /** Размерность вектора. */
  dim: number
  /** Время создания, ms since epoch. */
  ts: number
}

export interface CacheFile {
  version: 1
  /** model id → contentHash → CachedEmbedding */
  byModel: Record<string, Record<string, CachedEmbedding>>
}

const CACHE_VERSION = 1
const CACHE_RELATIVE_PATH = '.februus/skills/.embeddings.json'

/**
 * Стабильный хэш контента skill-файла. Используем простой
 * djb2 + длина — для нашего количества skills (≤ ~100) даёт надёжное
 * различение и работает синхронно без crypto-API.
 *
 * djb2 — простая хэш-функция Bernstein (1991). Для cache-key достаточно.
 */
export function hashSkillContent(content: string): string {
  let hash = 5381
  for (let i = 0; i < content.length; i++) {
    hash = (hash * 33) ^ content.charCodeAt(i)
  }
  // Используем length как доп. discriminator (защита от коллизии длины).
  return `${(hash >>> 0).toString(16)}-${content.length}`
}

/**
 * Loads cache from disk. Возвращает пустую структуру при любой ошибке.
 *
 * Контракт `window.februus.readFile` — `{ ok, content?, error? }`.
 */
export async function loadCache(projectRoot: string): Promise<CacheFile> {
  const empty: CacheFile = { version: CACHE_VERSION, byModel: {} }
  if (!projectRoot) return empty
  const w = (typeof window !== 'undefined' ? window : null) as
    | { februus?: { readFile?: unknown } }
    | null
  const readFile = w?.februus?.readFile
  if (typeof readFile !== 'function') return empty
  const filePath = joinProjectPath(projectRoot, CACHE_RELATIVE_PATH)
  try {
    const res = await (readFile as (p: string) => Promise<{
      ok: boolean
      content?: string
    }>)(filePath)
    if (!res.ok || typeof res.content !== 'string') return empty
    const parsed = JSON.parse(res.content) as Partial<CacheFile>
    if (parsed.version !== CACHE_VERSION) return empty
    if (!parsed.byModel || typeof parsed.byModel !== 'object') return empty
    return { version: CACHE_VERSION, byModel: parsed.byModel as CacheFile['byModel'] }
  } catch {
    return empty
  }
}

/**
 * Сохранить кэш на диск. Best-effort: при ошибке записи просто
 * молча не сохраняем. Следующий запуск пересчитает.
 */
export async function saveCache(
  projectRoot: string,
  cache: CacheFile,
): Promise<void> {
  if (!projectRoot) return
  const w = (typeof window !== 'undefined' ? window : null) as
    | { februus?: { writeFile?: unknown } }
    | null
  const writeFile = w?.februus?.writeFile
  if (typeof writeFile !== 'function') return
  const filePath = joinProjectPath(projectRoot, CACHE_RELATIVE_PATH)
  try {
    await (writeFile as (p: string, c: string) => Promise<{ ok: boolean }>)(
      filePath,
      JSON.stringify(cache, null, 0),
    )
  } catch {
    /* ignore — cache is non-critical */
  }
}

/**
 * Lookup в кэше по `(model, contentHash)`. Возвращает Float64Array
 * или `null` если нет записи.
 */
export function lookupCache(
  cache: CacheFile,
  model: string,
  contentHash: string,
): Float64Array | null {
  const byModel = cache.byModel[model]
  if (!byModel) return null
  const rec = byModel[contentHash]
  if (!rec) return null
  if (!Array.isArray(rec.vector) || rec.vector.length === 0) return null
  const out = new Float64Array(rec.vector.length)
  for (let i = 0; i < rec.vector.length; i++) {
    const v = rec.vector[i]
    if (typeof v !== 'number' || !Number.isFinite(v)) return null
    out[i] = v
  }
  return out
}

/**
 * Сохранить новую запись в кэш. Возвращает обновлённый `CacheFile`.
 * Не мутирует переданный кэш — возвращает копию.
 */
export function putCache(
  cache: CacheFile,
  model: string,
  contentHash: string,
  vector: Float64Array,
): CacheFile {
  const next: CacheFile = {
    version: CACHE_VERSION,
    byModel: { ...cache.byModel },
  }
  const prevModel = next.byModel[model] ?? {}
  const arr = new Array<number>(vector.length)
  for (let i = 0; i < vector.length; i++) arr[i] = vector[i]
  next.byModel[model] = {
    ...prevModel,
    [contentHash]: { vector: arr, dim: vector.length, ts: Date.now() },
  }
  return next
}

/**
 * Удалить из кэша записи, для которых нет соответствующего
 * `contentHash` в `keepHashes`. Это garbage-collection: skill удалили —
 * его эмбеддинг тоже не нужен.
 */
export function pruneCache(
  cache: CacheFile,
  keepHashes: Set<string>,
): CacheFile {
  const next: CacheFile = {
    version: CACHE_VERSION,
    byModel: {},
  }
  for (const [model, rec] of Object.entries(cache.byModel)) {
    const filtered: Record<string, CachedEmbedding> = {}
    for (const [hash, entry] of Object.entries(rec)) {
      if (keepHashes.has(hash)) filtered[hash] = entry
    }
    if (Object.keys(filtered).length > 0) next.byModel[model] = filtered
  }
  return next
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function joinProjectPath(root: string, rel: string): string {
  // На Windows и POSIX `/` работает в большинстве IPC-handler'ов
  // (Node нормализует). Сборка через простой replace, как в skills.ts.
  const cleaned = root.replace(/\\+$/g, '').replace(/\/+$/g, '')
  return `${cleaned}/${rel}`
}
