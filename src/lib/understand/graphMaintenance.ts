/**
 * Авто-обновление knowledge-graph при изменениях.
 *
 * Аналог UA `auto-update-prompt` hook: после того как агент закончил задачу и
 * что-то поменял в файлах, перестраиваем граф — чтобы `graph_query` отвечал по
 * актуальной структуре, а не по устаревшему срезу.
 *
 * Намеренно НЕ создаём граф, если его ещё нет: первый скан остаётся явным
 * действием пользователя (панель графа / режим изучения). Здесь только
 * освежаем уже существующий.
 */

const inFlight = new Set<string>()
const pendingTimers = new Map<string, ReturnType<typeof setTimeout>>()
const RESCAN_DEBOUNCE_MS = 1500

async function doRescan(projectRoot: string): Promise<void> {
  const api = window.februus?.understand
  if (!api) return
  if (inFlight.has(projectRoot)) return
  inFlight.add(projectRoot)
  try {
    const status = await api.status(projectRoot)
    if (!status?.ok || !status.hasGraph) return
    await api.scan(projectRoot)
  } catch {
    // ignore — устаревший граф лучше, чем падение фоновой задачи
  } finally {
    inFlight.delete(projectRoot)
  }
}

/**
 * Перестроить граф, если он уже существует. Debounced — серия изменений
 * (например, несколько write_file подряд) приводит к одному скану.
 */
export function scheduleGraphRescan(projectRoot: string | null | undefined): void {
  if (!projectRoot || typeof window === 'undefined') return
  const existing = pendingTimers.get(projectRoot)
  if (existing) clearTimeout(existing)
  pendingTimers.set(
    projectRoot,
    setTimeout(() => {
      pendingTimers.delete(projectRoot)
      void doRescan(projectRoot)
    }, RESCAN_DEBOUNCE_MS),
  )
}
