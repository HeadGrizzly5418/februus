/**
 * Memory_Consolidation_Lock — renderer-side порт
 * `claude-code/services/autoDream/consolidationLock.ts`.
 *
 * Назначение — координация фоновой консолидации Memory_File:
 *  - mtime лок-файла `.februus/memory/.consolidate-lock` = `lastConsolidatedAt`
 *  - body = PID удерживающего процесса (для PID-reuse guard)
 *
 * ## Поток жизни
 *
 *   1. `readLastConsolidatedAt(root)` — дёшево, один stat. Используется
 *      в time-gate (см. `consolidationGate.ts`).
 *   2. `tryAcquireConsolidationLock(root)` — оптимистический CAS:
 *      возвращает priorMtime либо null (если другой процесс держит лок).
 *      На успехе: mtime становится «сейчас», body — наш PID.
 *   3. После успешной консолидации lock остаётся как есть — следующий
 *      time-gate откроется через 24h по умолчанию.
 *   4. Если консолидация упала — `rollbackConsolidationLock(root, priorMtime)`
 *      перематывает mtime обратно, чтобы time-gate снова открылся без
 *      ожидания.
 *
 * ## Чем отличается от claude-code-оригинала
 *
 *  - Без `process.pid` напрямую — рендерер не имеет доступа; вместо этого
 *    main-handler пишет PID main-процесса (один на всё приложение).
 *  - Без `isProcessRunning(pid)`-liveness-check: в Electron-приложении лок
 *    может быть только у одного main-процесса, и если старый main умер —
 *    его lock-файл «осиротеет», но новый main при acquire с
 *    `expectedPriorMtime: null` его перезапишет (force-claim путь).
 *  - В отличие от Python/Bun-версии, мы не имеем `utimes` на стороне
 *    рендерера — rollback делается через main-IPC, что добавляет один
 *    round-trip, но не требует ослаблять path-sandbox.
 *
 * ## Безопасность
 *
 *  - Все пути проходят через `assertInsideRoot` в main-handler'ах.
 *  - Renderer никогда не получает абсолютный путь до lock-файла; работает
 *    только с `projectRoot`-handle.
 *  - PID — non-secret information; раскрытие не страшно, но и не
 *    публикуется в UI без необходимости.
 */

/**
 * Возвращает timestamp последней успешной консолидации в миллисекундах.
 * `0` — лок никогда не брался (файла нет либо stat недоступен).
 *
 * Никогда не throws — для нашего trigger-цикла отсутствие лока эквивалентно
 * «давно ничего не консолидировали»: time-gate откроется → попробуем acquire.
 */
export async function readLastConsolidatedAt(
  projectRoot: string,
): Promise<number> {
  try {
    const r = await window.februus.memory.lockStat(projectRoot)
    if (r.ok) return r.mtimeMs
    // не-ENOENT ошибка — например path_outside_project. Молча 0,
    // решение принимать вверх по стеку (consolidationGate скажет «не
    // запускаемся, нет проекта»).
    return 0
  } catch (err) {
    console.warn(
      '[memory] readLastConsolidatedAt failed:',
      err instanceof Error ? err.message : err,
    )
    return 0
  }
}

/**
 * Пытается захватить лок. Возвращает priorMtime (для rollback) при
 * успехе, либо `null` если лок занят / произошла ошибка.
 *
 * Семантика:
 *  - lock не существует → захватываем, priorMtime = 0
 *  - lock существует и body пустой → захватываем (force-claim после
 *    предыдущего rollback), priorMtime = его mtime
 *  - lock существует и body содержит PID, отличный от нашего main —
 *    другой процесс держит. Возвращаем null (не CAS-блокируем; main
 *    решит сам, является ли holder тем же process.pid).
 */
export async function tryAcquireConsolidationLock(
  projectRoot: string,
): Promise<number | null> {
  try {
    // Сначала stat, чтобы знать priorMtime. Это позволит сделать
    // оптимистический CAS-acquire (если за время нашего рассуждения
    // другой процесс перехватил — bail).
    const stat = await window.februus.memory.lockStat(projectRoot)
    if (!stat.ok) return null

    const expected = stat.mtimeMs > 0 ? stat.mtimeMs : null

    const r = await window.februus.memory.lockAcquire(projectRoot, expected)
    if (r.ok) return r.priorMtime
    // 'busy' — другой процесс взял; 'error' — fs/sandbox.
    return null
  } catch (err) {
    console.warn(
      '[memory] tryAcquireConsolidationLock failed:',
      err instanceof Error ? err.message : err,
    )
    return null
  }
}

/**
 * Откатить mtime обратно на priorMtime. Вызывается после неудачной
 * консолидации, чтобы time-gate снова открылся.
 *
 * Best-effort: если откат не удался, в худшем случае мы потеряем одно
 * окно (24h по умолчанию) до следующего trigger'а — это лучше, чем
 * крашить весь loop.
 */
export async function rollbackConsolidationLock(
  projectRoot: string,
  priorMtime: number,
): Promise<void> {
  try {
    await window.februus.memory.lockRollback(projectRoot, priorMtime)
  } catch (err) {
    console.warn(
      '[memory] rollbackConsolidationLock failed:',
      err instanceof Error ? err.message : err,
    )
  }
}

/**
 * Записать «успешную консолидацию» — обновить mtime до now без acquire-flow.
 * Используется для случая, когда внешний триггер (manual /consolidate из
 * Settings, /skill в claude-code) уже выполнил работу и просто хочет
 * сдвинуть стамп. Эквивалент `recordConsolidation` из claude-code.
 */
export async function recordConsolidation(
  projectRoot: string,
): Promise<void> {
  try {
    // expectedPriorMtime: null — force-claim. Это не идеальный путь
    // (теоретически может перезаписать чужой lock), но соответствует
    // best-effort семантике оригинала.
    await window.februus.memory.lockAcquire(projectRoot, null)
  } catch (err) {
    console.warn(
      '[memory] recordConsolidation failed:',
      err instanceof Error ? err.message : err,
    )
  }
}
