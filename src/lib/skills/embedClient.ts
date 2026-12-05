/**
 * Embedding-клиент для Ollama. Тонкий wrapper над `window.februus.net.fetch`
 * (тот же IPC-канал, что используется для проверки connectivity).
 *
 * Контракт:
 *  - {@link embedText} — POST к Ollama `/api/embeddings`. Возвращает
 *    Float64Array с вектором или `null` если что-то не сложилось:
 *    Ollama не запущена, нет такой модели, таймаут, parse error.
 *  - Не бросает исключений — caller всегда получает либо вектор,
 *    либо null. Это намеренный graceful-fallback для семантического
 *    матчера: при null он откатывается на substring-матчинг.
 *
 *  - Таймаут 5 сек: первый вызов после старта Ollama прогревает модель
 *    (cold load), это может занять 1-3 сек. Дальше — 50-150 ms на
 *    запрос. 5 сек — комфортный потолок.
 *
 * Для приёмосдатчика документация Ollama:
 *   https://github.com/ollama/ollama/blob/main/docs/api.md#generate-embeddings
 */

const DEFAULT_BASE_URL = 'http://localhost:11434'
const DEFAULT_TIMEOUT_MS = 5_000

export interface EmbedOptions {
  /** baseUrl Ollama; по умолчанию localhost:11434 */
  baseUrl?: string
  /**
   * Имя embed-модели. Рекомендуем `nomic-embed-text` — лёгкая (~280MB),
   * быстрая, многоязычная (англ/рус), 768-dim вектор. Можно подменить
   * на `mxbai-embed-large` (1024-dim, точнее, но медленнее) или
   * `bge-m3` (мультиязычная).
   */
  model?: string
  /** Таймаут запроса в миллисекундах. Default 5000. */
  timeoutMs?: number
}

interface NetFetchOk {
  ok: true
  status: number
  statusText: string
  headers: Record<string, string>
  body: string
}
interface NetFetchErr {
  ok: false
  error: string
}

/**
 * Вернуть проксированный `net.fetch` из preload, либо `null` если IPC
 * недоступен (renderer без preload, unit-тест).
 */
function getNetFetch():
  | ((
      url: string,
      init?: { method?: string; headers?: Record<string, string>; body?: string },
    ) => Promise<NetFetchOk | NetFetchErr>)
  | null {
  const w = (typeof window !== 'undefined' ? window : null) as
    | { februus?: { net?: { fetch?: unknown } } }
    | null
  const fn = w?.februus?.net?.fetch
  if (typeof fn !== 'function') return null
  return fn as (
    url: string,
    init?: { method?: string; headers?: Record<string, string>; body?: string },
  ) => Promise<NetFetchOk | NetFetchErr>
}

/**
 * Рассчитать эмбеддинг для одного текста. При любой ошибке возвращает
 * `null` — caller отвечает за фоллбек (substring).
 */
export async function embedText(
  text: string,
  opts?: EmbedOptions,
): Promise<Float64Array | null> {
  if (!text || typeof text !== 'string') return null

  const baseUrl = (opts?.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '')
  const model = opts?.model ?? 'nomic-embed-text'
  const url = `${baseUrl}/api/embeddings`

  const fetchFn = getNetFetch()
  if (!fetchFn) {
    // Renderer без preload (unit-test) — пробуем нативный fetch.
    return embedViaNativeFetch(url, model, text, opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  }

  // Через IPC-proxy (избегаем CORS, console-noise).
  // Note: net.fetch в preload не поддерживает signal/abort напрямую.
  // Эмулируем таймаут через Promise.race — main всё равно дочитает,
  // но мы перестанем ждать.
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const body = JSON.stringify({ model, prompt: text })
  let res: NetFetchOk | NetFetchErr
  try {
    res = await Promise.race([
      fetchFn(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      }),
      new Promise<NetFetchErr>((resolve) =>
        setTimeout(() => resolve({ ok: false, error: 'timeout' }), timeoutMs),
      ),
    ])
  } catch (e) {
    return null
  }

  if (!res.ok) return null
  if (res.status >= 400) return null

  return parseEmbeddingResponse(res.body)
}

/**
 * Native fetch fallback — для unit-тестов / dev-серверов где preload
 * не поднят. В production renderer всегда идёт через `net.fetch`.
 */
async function embedViaNativeFetch(
  url: string,
  model: string,
  prompt: string,
  timeoutMs: number,
): Promise<Float64Array | null> {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt }),
      signal: ctl.signal,
    })
    if (!res.ok) return null
    const text = await res.text()
    return parseEmbeddingResponse(text)
  } catch {
    return null
  } finally {
    clearTimeout(t)
  }
}

/**
 * Распарсить ответ Ollama `/api/embeddings`. Возвращает `null` при любой
 * проблеме формата (отсутствует `embedding`, не массив, нечисла).
 */
export function parseEmbeddingResponse(body: string): Float64Array | null {
  if (!body) return null
  let json: unknown
  try {
    json = JSON.parse(body)
  } catch {
    return null
  }
  const obj = json as { embedding?: unknown }
  const arr = obj.embedding
  if (!Array.isArray(arr) || arr.length === 0) return null
  const out = new Float64Array(arr.length)
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i]
    if (typeof v !== 'number' || !Number.isFinite(v)) return null
    out[i] = v
  }
  return out
}

/**
 * Косинусное сходство двух векторов одинаковой длины. Возвращает `0`
 * при mismatch размерностей или нулевой норме (защита от NaN).
 *
 * Чистая функция, не мутирует входные массивы.
 */
export function cosineSimilarity(
  a: Float64Array | number[],
  b: Float64Array | number[],
): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return 0
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < a.length; i++) {
    const x = a[i]
    const y = b[i]
    dot += x * y
    na += x * x
    nb += y * y
  }
  if (na === 0 || nb === 0) return 0
  return dot / (Math.sqrt(na) * Math.sqrt(nb))
}
