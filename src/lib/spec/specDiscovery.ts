/**
 * Spec_Discovery — поиск всех `.februus/specs/<id>/tasks.md` в проекте.
 *
 * Используется PlanSidebar (read-only итерация 1): берём список тасков-файлов,
 * читаем их через `window.februus.readFile`, парсим через `parseTasksMd` и
 * рисуем в боковой панели в стиле openvibe.
 *
 * Live-обновление поверх этого discovery реализовано через chokidar в
 * `electron/lib/spec/specWatcher.ts` + IPC `spec:watch-start/stop`. Само
 * discovery остаётся «pull-based»: при событии renderer просто перевызывает
 * `discoverSpecs()` + `loadSpec()`. Это сильно проще, чем держать
 * инкрементальное состояние, и работает корректно для add/change/unlink.
 *
 * Контракты:
 *   - Не читает ничего за пределами `<projectRoot>/.februus/specs/`.
 *   - Все ошибки IPC проглатываются (read-only — не должно ничего ломать).
 *   - Пустой проект / отсутствующая папка → `{ specs: [] }`, без exception'ов.
 */

import {
  parseTasksMd,
  getTasksSummary,
  type ParsedTasks,
  type SpecTask,
} from './specRunner'

/** Identifier (folder name) для одного spec'а внутри `.februus/specs/`. */
export interface SpecRef {
  /** Голое имя папки (`<id>`), используется и как ключ React-списка. */
  id: string
  /** Абсолютный путь к `tasks.md`. */
  tasksPath: string
  /** Время последней модификации `tasks.md` — для сортировки «свежие сверху». */
  mtimeMs: number
}

/** Полная карточка spec'а после чтения и парсинга. */
export interface LoadedSpec {
  id: string
  tasksPath: string
  /** Заголовок из первой `# ...` строки tasks.md, либо id если нет. */
  title: string
  parsed: ParsedTasks
  summary: ReturnType<typeof getTasksSummary>
}

/**
 * Соберём все spec-папки вида `.februus/specs/<id>/tasks.md`.
 *
 * Используем `window.februus.listFiles` (рекурсивный обход с фильтром
 * IGNORED_DIRS из main-процесса) и оставляем только файлы, у которых путь
 * заканчивается на `/.februus/specs/<dir>/tasks.md` ровно с одним
 * промежуточным сегментом.
 *
 * Возвращаемый список НЕ содержит `mtimeMs` — Electron API сейчас не отдаёт
 * stat массово. Сортируем алфавитно по id; «свежий сверху» прикручивается в
 * следующей итерации, когда появится IPC `fs:stat`.
 */
export async function discoverSpecs(projectRoot: string): Promise<SpecRef[]> {
  if (!projectRoot) return []
  let allFiles: string[]
  try {
    allFiles = await window.februus.listFiles(projectRoot)
  } catch {
    return []
  }
  // Нормализуем разделители — на Windows listFiles может вернуть `\`.
  const normRoot = projectRoot.replace(/\\/g, '/').replace(/\/+$/, '')
  // Match: <root>/.februus/specs/<id>/tasks.md  (id = ровно один сегмент,
  //                                              без вложенных папок)
  const matchRe = new RegExp(
    `^${escapeRe(normRoot)}/\\.februus/specs/([^/]+)/tasks\\.md$`,
    'i',
  )
  const refs: SpecRef[] = []
  const seen = new Set<string>()
  for (const raw of allFiles) {
    const norm = raw.replace(/\\/g, '/')
    const m = matchRe.exec(norm)
    if (!m) continue
    const id = m[1]
    if (seen.has(id)) continue
    seen.add(id)
    refs.push({
      id,
      tasksPath: raw,
      mtimeMs: 0, // см. JSDoc — заполнится позже, когда появится stat-IPC
    })
  }
  refs.sort((a, b) => a.id.localeCompare(b.id))
  return refs
}

/**
 * Загрузить и распарсить `tasks.md` для одного spec'а. Возвращает `null`
 * на любой ошибке (read fail, пустой файл) — UI трактует это как «спец
 * существует, но битый» и просто не рисует строки.
 */
export async function loadSpec(ref: SpecRef): Promise<LoadedSpec | null> {
  let res: { ok: boolean; content?: string; error?: string }
  try {
    res = await window.februus.readFile(ref.tasksPath)
  } catch {
    return null
  }
  if (!res.ok || res.content === undefined) return null
  const parsed = parseTasksMd(res.content)
  const title = extractTitle(res.content) ?? ref.id
  const summary = getTasksSummary(res.content)
  return {
    id: ref.id,
    tasksPath: ref.tasksPath,
    title,
    parsed,
    summary,
  }
}

/**
 * Группирует задачи по секциям `## ...`. Когда в файле нет секций — все
 * задачи идут в одну дефолтную группу с пустым заголовком.
 *
 * Для итерации 1 это важно, чтобы UI выглядел как на скриншоте openvibe:
 * группы «Создание структуры», «Добавление CMake файла», «Настройка
 * зависимостей» и т. д.
 */
export function groupBySections(
  tasks: SpecTask[],
  raw: string,
): Array<{ title: string; tasks: SpecTask[] }> {
  if (tasks.length === 0) return []
  const taskIds = new Set(tasks.map((t) => t.id))
  // Build map id → section title по построчному скану raw.
  const sectionFor = new Map<number, string>()
  let current = ''
  let nextAutoId = 1
  const taskWithIdRe = /^\s*-\s*\[[x ~!]\]\s*(\d+)\.?\s*/i
  const taskPlainRe = /^\s*-\s*\[[x ~!]\]\s*(.+)$/i
  const sectionRe = /^##\s+(.+)$/
  for (const line of raw.split('\n')) {
    const sec = sectionRe.exec(line)
    if (sec) {
      current = sec[1].trim()
      continue
    }
    const withId = taskWithIdRe.exec(line)
    if (withId) {
      const id = parseInt(withId[1], 10)
      nextAutoId = Math.max(nextAutoId, id + 1)
      if (taskIds.has(id)) sectionFor.set(id, current)
      continue
    }
    const plain = taskPlainRe.exec(line)
    if (plain) {
      const id = nextAutoId++
      if (taskIds.has(id)) sectionFor.set(id, current)
    }
  }
  // Group preserving original task order.
  const groups: Array<{ title: string; tasks: SpecTask[] }> = []
  for (const t of tasks) {
    const title = sectionFor.get(t.id) ?? ''
    let g = groups[groups.length - 1]
    if (!g || g.title !== title) {
      g = { title, tasks: [] }
      groups.push(g)
    }
    g.tasks.push(t)
  }
  return groups
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function extractTitle(raw: string): string | null {
  const m = /^\s*#\s+(.+)$/m.exec(raw)
  if (!m) return null
  // Snip leading "Tasks: " если оно есть — оставляем именно название spec'а.
  return m[1].replace(/^Tasks?\s*:\s*/i, '').trim() || null
}
