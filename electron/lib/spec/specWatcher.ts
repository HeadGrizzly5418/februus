/**
 * Spec_Watcher — chokidar-based live update для `.februus/specs/<id>/tasks.md`.
 *
 * Главный процесс держит ОДИН watcher на каждый projectRoot. Renderer-окно
 * подписывается через `spec:watch-start` (IPC) и получает события
 * `spec:changed` всякий раз, когда любой `tasks.md` под этим корнем
 * изменился, был создан или удалён.
 *
 * Поведение:
 *  - Watcher автоматически рекурсивно следит за `<root>/.februus/specs/`
 *    с глубиной 2 (хватает: `<id>/tasks.md`).
 *  - События дебаунсятся через chokidar `awaitWriteFinish` — типичный
 *    паттерн «агент пишет файл двумя `write` за 50 мс» не приводит к
 *    дублирующимся апдейтам в UI.
 *  - При закрытии окна или явном `spec:watch-stop` watcher останавливается;
 *    если на projectRoot больше нет подписчиков — освобождаются ресурсы.
 *
 * Безопасность: путь, переданный из renderer'а, проверяется через
 * `assertInsideRoot(root, root)` — формальная защита от пустых строк и
 * относительных путей. Watcher'ы создаются ТОЛЬКО для существующих
 * абсолютных путей.
 */

import { existsSync } from 'node:fs'
import * as path from 'node:path'
import chokidar, { type FSWatcher } from 'chokidar'
import type { BrowserWindow, WebContents } from 'electron'

/** Сообщение, которое renderer получает по каналу `spec:changed`. */
export interface SpecChangedEvent {
  /** Абсолютный путь projectRoot — renderer фильтрует «своё». */
  projectRoot: string
  /**
   * Тип изменения. Соответствует chokidar event'ам, нормализованный.
   * Renderer обычно реагирует одним и тем же действием — refresh всего
   * списка специй, поэтому различение нужно только для логов.
   */
  type: 'add' | 'change' | 'unlink'
  /** Абсолютный путь к изменённому `tasks.md`. */
  tasksPath: string
}

/**
 * Per-project watcher. Хранит список подписанных WebContents — иначе
 * после закрытия окна события продолжали бы лететь в мёртвый канал.
 */
interface WatchEntry {
  watcher: FSWatcher
  subscribers: Set<WebContents>
}

const watchers = new Map<string, WatchEntry>()

/**
 * Зарегистрировать подписчика на проект. Если watcher уже есть — просто
 * добавляем WebContents в подписчики; иначе создаём новый. Идемпотентно.
 *
 * Возвращает `true` при успешной подписке. `false` означает, что путь
 * не существует или вне допустимого формата.
 */
export function startWatch(
  projectRoot: string,
  webContents: WebContents,
): boolean {
  if (typeof projectRoot !== 'string' || !projectRoot) return false
  if (!path.isAbsolute(projectRoot)) return false
  if (!existsSync(projectRoot)) return false

  // Папки `.februus/specs` может ещё не быть — это норма (агент создаст её
  // при первом spec'е). Watcher умеет следить за несуществующими путями
  // в режиме `ignoreInitial: true`, но для надёжности следим за корнем
  // `<root>/.februus` — chokidar сам заметит подсоздание `specs/`.
  const targetDir = path.join(projectRoot, '.februus')

  let entry = watchers.get(projectRoot)
  if (entry) {
    entry.subscribers.add(webContents)
    cleanupOnDestroyed(webContents, projectRoot)
    return true
  }

  // Новый watcher. Глобально следим только за `tasks.md` файлами под
  // `<root>/.februus/specs/<id>/`. На любые другие изменения (плагины,
  // memory-файлы) этот watcher не реагирует.
  const matcher = path.join(targetDir, 'specs')
  const watcher = chokidar.watch(matcher, {
    persistent: true,
    ignoreInitial: true,
    depth: 2, // <id>/tasks.md
    awaitWriteFinish: {
      // Агент пишет файл одним write'ом, но editor может вызвать два
      // подряд (Save → format on save → Save again). 200 мс хватает,
      // чтобы UI получил один апдейт вместо двух.
      stabilityThreshold: 200,
      pollInterval: 50,
    },
    ignorePermissionErrors: true,
  })

  function emit(type: SpecChangedEvent['type'], filePath: string) {
    // chokidar отдаёт нормализованные форвард-слэши — не трогаем; renderer
    // и так нормализует через replace(/\\/g, '/').
    if (!filePath.endsWith('tasks.md')) return
    const event: SpecChangedEvent = {
      projectRoot,
      type,
      tasksPath: filePath,
    }
    const ent = watchers.get(projectRoot)
    if (!ent) return
    for (const wc of ent.subscribers) {
      // wc может быть destroyed между подпиской и emit — try/catch чтобы не
      // ронять весь watcher.
      try {
        if (!wc.isDestroyed()) wc.send('spec:changed', event)
      } catch {
        /* ignore — drop next iteration через cleanupOnDestroyed */
      }
    }
  }

  watcher.on('add', (p) => emit('add', p))
  watcher.on('change', (p) => emit('change', p))
  watcher.on('unlink', (p) => emit('unlink', p))
  // Ошибки watcher'а не должны валить main; логируем и продолжаем.
  watcher.on('error', (err) => {
    console.warn('[spec-watcher] error:', err instanceof Error ? err.message : err)
  })

  entry = { watcher, subscribers: new Set([webContents]) }
  watchers.set(projectRoot, entry)
  cleanupOnDestroyed(webContents, projectRoot)
  return true
}

/**
 * Отписаться. Если подписчиков больше не осталось — закрываем watcher,
 * освобождаем дескрипторы ОС. Идемпотентно.
 */
export function stopWatch(
  projectRoot: string,
  webContents: WebContents,
): void {
  const entry = watchers.get(projectRoot)
  if (!entry) return
  entry.subscribers.delete(webContents)
  if (entry.subscribers.size === 0) {
    void entry.watcher.close().catch(() => {
      /* ignore — chokidar закрывается best-effort */
    })
    watchers.delete(projectRoot)
  }
}

/**
 * Внутренний хелпер: повесить cleanup на `'destroyed'` WebContents, чтобы
 * закрытое окно автоматически снимало с себя подписку. Без этого закрытие
 * окна оставляет «зомби»-WebContents в `subscribers`.
 */
function cleanupOnDestroyed(wc: WebContents, projectRoot: string): void {
  // listener регистрируется один раз — Electron сам обеспечивает
  // single-fire поведение `'destroyed'`.
  wc.once('destroyed', () => stopWatch(projectRoot, wc))
}

/**
 * Принудительно закрыть все watcher'ы (тестовый/shutdown helper). Не
 * вызывается из main по умолчанию — Electron сам убивает процессы при
 * выходе. Полезно если в будущем поедем в multi-window pruning.
 */
export function closeAllWatchers(): Promise<void> {
  const tasks: Promise<void>[] = []
  for (const [, entry] of watchers) {
    tasks.push(entry.watcher.close().catch(() => undefined))
  }
  watchers.clear()
  return Promise.all(tasks).then(() => undefined)
}

/** Internal hook for ad-hoc broadcast in tests. */
export function _broadcastForTests(
  projectRoot: string,
  event: SpecChangedEvent,
  windows: BrowserWindow[],
): void {
  for (const w of windows) {
    if (!w.isDestroyed()) w.webContents.send('spec:changed', event)
  }
  void projectRoot // mute unused warning
}
