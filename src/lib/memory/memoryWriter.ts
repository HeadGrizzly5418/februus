/**
 * Memory_Writer — orchestrator XML-тулов `<memory_save>` и `<memory_recall>`.
 *
 * Часть подсистемы Februus v0.9.0 «Memory layer» (см. requirements.md §
 * Requirement 5/6 и design.md § Components → Memory_Writer). Объединяет
 * чистый codec ({@link parseMemory} / {@link serializeMemory}) и
 * renderer-side wrapper IPC ({@link readMemoryFile}, {@link writeMemoryFile},
 * {@link ensureMemoryDir}) в две операции, безопасных для вызова из
 * `executeTool` (задача 24).
 *
 * ## Routing по prefix ключа (REQ 5.2–5.4)
 *
 *  - `user.*`     → `user.md`
 *  - `project.*`  → `project.md`
 *  - всё остальное (включая `notes.*` и bare keys без точки) → `notes.md`
 *
 * Префикс определяется по ПЕРВОМУ сегменту ключа (`split('.')[0]`), а не
 * по `startsWith` — это устойчиво к ключам вида `userland.*`, у которых
 * корневой сегмент `userland`, не `user`.
 *
 * ## Контракты ошибок
 *
 *  - REQ 5.5/6.4 — невалидный ключ (не матчит {@link MEMORY_KEY_REGEX}):
 *    возвращаем `{ ok: false }` с observation `[memory_save] Ошибка: ...`
 *    или `[memory_recall] Ошибка: ...`. Файлы НЕ трогаем.
 *  - REQ 5.6 — sandbox violation (renderer wrapper бросает
 *    {@link PathSandboxError}): observation
 *    `[memory_save] Ошибка: путь вне проекта`. Аналогичная семантика для
 *    `recall` — обернуто в более общий `Ошибка: ...`.
 *  - Прочие исключения (ENOENT/EACCES в main, JSON parse и т.д.):
 *    observation с текстом ошибки, `ok: false`.
 *
 * ## Не требует confirmation (REQ 5.7, 6.5)
 *
 * Этот модуль НЕ управляет confirmation flow — он просто выполняет
 * upsert/lookup и возвращает observation. Решение «нужно ли подтверждение»
 * принимается в `executeTool` (задача 24): для `memory_save` /
 * `memory_recall` `needsConfirmation: false` (см. design.md § Components
 * → executeTool table).
 */

import {
  MEMORY_KEY_REGEX,
  asMemoryKey,
  parseMemory,
  serializeMemory,
} from './memorySectionCodec'
import {
  ensureMemoryDir,
  readMemoryFile,
  writeMemoryFile,
  type MemoryFile,
} from './memory'
import { PathSandboxError } from '../sandbox/pathSandbox'

/** Результат `<memory_save>`-операции. observation идёт в transcript агента. */
export interface MemorySaveResult {
  ok: boolean
  observation: string
}

/** Результат `<memory_recall>`-операции. */
export interface MemoryRecallResult {
  ok: boolean
  observation: string
}

/**
 * Routing ключа по first-segment в один из трёх Memory_File (REQ 5.2–5.4).
 *
 * `key` уже валидирован {@link MEMORY_KEY_REGEX} к моменту вызова — функция
 * не пытается перепроверить формат.
 */
function fileForKey(key: string): MemoryFile {
  const head = key.split('.', 1)[0]
  if (head === 'user') return 'user'
  if (head === 'project') return 'project'
  // `notes.*` И любые bare keys без точки (`X` → head=`X`) идут сюда.
  return 'notes'
}

/**
 * Upsert одной записи в соответствующий Memory_File.
 *
 * Алгоритм:
 *  1. Валидируем `key` через {@link MEMORY_KEY_REGEX} (REQ 5.5).
 *  2. Routing → `MemoryFile` (REQ 5.2–5.4).
 *  3. `ensureMemoryDir` — гарантируем существование директории.
 *  4. `readMemoryFile` → `parseMemory` → `Map.set(key, content)` →
 *     `serializeMemory` → `writeMemoryFile`. `Map.set` для существующего
 *     ключа сохраняет его позицию в insertion order — идеальный upsert.
 *  5. PathSandboxError → REQ 5.6 observation; прочие ошибки → текст
 *     ошибки в observation (graceful, без throw).
 *
 * Не мутирует входные параметры.
 */
export async function memorySave(
  projectRoot: string,
  key: string,
  content: string,
): Promise<MemorySaveResult> {
  // REQ 5.5 — невалидный ключ. Файлы не трогаем, IPC не вызываем.
  if (!MEMORY_KEY_REGEX.test(key)) {
    return {
      ok: false,
      observation:
        '[memory_save] Ошибка: некорректный key. Формат: `user.lang`, `project.arch`, `notes.topic` ' +
        '(латиница a-z, цифры, подчёркивания, точки; 1–4 сегмента, первый — только буква).',
    }
  }

  const file = fileForKey(key)

  try {
    // ensureDir перед read — IPC main может не создавать директорию
    // лениво; чистый contract: writer гарантирует структуру.
    await ensureMemoryDir(projectRoot)

    const existing = await readMemoryFile(projectRoot, file)
    const entries = parseMemory(existing)

    // asMemoryKey-валидация уже прошла через regex выше, но brand-тип
    // требует прохода через guard для type-safety Map<MemoryKey, ...>.
    entries.set(asMemoryKey(key), content)

    await writeMemoryFile(projectRoot, file, serializeMemory(entries))

    return {
      ok: true,
      observation: `[memory_save ${key}] ok`,
    }
  } catch (e) {
    // REQ 5.6 — renderer-side sandbox guard в `memory.ts` бросает
    // PathSandboxError ДО IPC. Главное место, где это может случиться,
    // — нестандартный projectRoot с символическими ссылками.
    if (e instanceof PathSandboxError) {
      return {
        ok: false,
        observation: '[memory_save] Ошибка: путь вне проекта',
      }
    }
    const msg = e instanceof Error ? e.message : String(e)
    return {
      ok: false,
      observation: `[memory_save ${key}] Ошибка: ${msg}`,
    }
  }
}

/**
 * Lookup одной записи по ключу. Не мутирует Memory_File на диске.
 *
 *  - REQ 6.4 — невалидный ключ: observation `[memory_recall] Ошибка: ...`.
 *  - REQ 6.2 — найдено: observation `[memory_recall <key>]\n<value>`.
 *  - REQ 6.3 — не найдено: observation `[memory_recall <key>] нет такой записи`.
 *  - PathSandboxError / IPC-сбой → `ok: false` с текстом ошибки.
 */
export async function memoryRecall(
  projectRoot: string,
  key: string,
): Promise<MemoryRecallResult> {
  // REQ 6.4 — невалидный ключ.
  if (!MEMORY_KEY_REGEX.test(key)) {
    return {
      ok: false,
      observation:
        '[memory_recall] Ошибка: некорректный key. Пример: `project.stack`, `user.prefs`.',
    }
  }

  const file = fileForKey(key)

  try {
    const existing = await readMemoryFile(projectRoot, file)
    const entries = parseMemory(existing)
    const value = entries.get(asMemoryKey(key))

    if (value === undefined) {
      // REQ 6.3 — отсутствие записи. Это валидный путь, не ошибка.
      return {
        ok: true,
        observation: `[memory_recall ${key}] нет такой записи`,
      }
    }

    // REQ 6.2 — найдено.
    return {
      ok: true,
      observation: `[memory_recall ${key}]\n${value}`,
    }
  } catch (e) {
    if (e instanceof PathSandboxError) {
      return {
        ok: false,
        observation: '[memory_recall] Ошибка: путь вне проекта',
      }
    }
    const msg = e instanceof Error ? e.message : String(e)
    return {
      ok: false,
      observation: `[memory_recall ${key}] Ошибка: ${msg}`,
    }
  }
}
