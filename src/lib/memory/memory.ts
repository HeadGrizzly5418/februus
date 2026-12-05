/**
 * Memory_Renderer_API — renderer-side wrapper над `window.februus.memory.*`
 * IPC bridge с обязательной PathSandbox-валидацией ДО любого IPC-вызова.
 *
 * Часть подсистемы Februus v0.9.0 «Memory layer». Точка изоляции между
 * чистыми leaf-модулями (`memorySectionCodec`, `memorySection`,
 * `memoryCompactor`) и Electron IPC. Используется orchestrator-ами
 * `memoryReader.ts` и `memoryWriter.ts` (см. design.md § Components).
 *
 * ## Двойная sandbox-валидация (REQ 20.4)
 *
 * Каждая функция вычисляет абсолютный путь и вызывает
 * `assertInsideRoot(abs, memRoot)` ЕЩЁ ДО `window.februus.memory.*`.
 * Это даёт defence-in-depth: даже если main-процесс пропустит вредоносный
 * путь, renderer уже отказал. Симметричная проверка повторяется в IPC
 * handler-ах `electron/main.ts` (см. `memory:read-file` и др.).
 *
 * ## Graceful degradation (REQ 2.2, 2.5)
 *
 * `readMemoryFile` НЕ бросает на отсутствующем файле или IPC-ошибке —
 * возвращает пустую строку с `console.warn` для не-ENOENT случаев. Это
 * нужно потому, что Memory_Reader (REQ 2.1–2.5) обязан собрать секцию
 * `[Память]` даже когда часть файлов недоступна.
 *
 * `writeMemoryFile` / `ensureMemoryDir` пробрасывают PathSandboxError
 * (это программная ошибка вызывающего кода) и кидают `Error` при
 * неуспешном IPC — потребители решают как реагировать.
 *
 * ## Зависимости
 *
 * - `pathSandbox.ts` (sibling leaf) — sandbox-проверки. НЕ импортируем
 *   `node:path`, поскольку renderer-bundle в dev-режиме Vite не умеет
 *   его разрешать. Вместо этого собираем путь через простую string-
 *   конкатенацию: separator всегда `/`, бэкенд (electron main) сам
 *   нормализует в Windows backslashes.
 * - `memorySection.ts` — re-export типа `MemoryFile` для синхронизации
 *   единого источника истины (REQ 3.1, см. design.md § Data Models).
 */

import { assertInsideRoot } from '../sandbox/pathSandbox'
import type { MemoryFile } from './memorySection'

// Re-export `MemoryFile` чтобы потребители wrapper-а импортировали тип
// из одной точки. memorySection.ts остаётся источником истины.
export type { MemoryFile }

/**
 * Корень песочницы для memory-файлов: `<projectRoot>/.februus/memory`.
 *
 * Помогает держать вычисление в одном месте — и для sandbox-проверок,
 * и для IPC-вызовов.
 */
function memoryRootFor(projectRoot: string): string {
  // Используем `/` универсально; main-handler нормализует под платформу.
  return projectRoot.replace(/\\+$/g, '').replace(/\/+$/g, '') + '/.februus/memory'
}

function memoryFilePath(projectRoot: string, file: MemoryFile): string {
  return memoryRootFor(projectRoot) + '/' + file + '.md'
}

/**
 * Прочитать содержимое `<projectRoot>/.februus/memory/<file>.md`.
 *
 * - Перед IPC прогоняет путь через `assertInsideRoot` (REQ 20.4); при
 *   нарушении песочницы бросает {@link PathSandboxError} — это
 *   программная ошибка, ловить её должен Memory_Reader.
 * - Если IPC handler сообщает `{ ok: false }` — пишет `console.warn` и
 *   возвращает пустую строку (REQ 2.5, graceful degradation).
 * - ENOENT нормализуется в main-процессе в `{ ok: true, content: '' }`,
 *   так что отсутствующие файлы возвращают `''` без шума в логе
 *   (REQ 2.2).
 */
export async function readMemoryFile(
  projectRoot: string,
  file: MemoryFile,
): Promise<string> {
  const memRoot = memoryRootFor(projectRoot)
  const target = memoryFilePath(projectRoot, file)

  // REQ 20.4 — renderer-side guard ДО IPC. PathSandboxError всплывает
  // как программная ошибка, потребитель (memoryReader) её обернёт в
  // graceful path.
  assertInsideRoot(target, memRoot)

  const res = await window.februus.memory.readFile(projectRoot, file)
  if (res.ok) return res.content

  // Не-ENOENT ошибки IPC — логируем и возвращаем пустую строку.
  // ENOENT в main конвертируется в `{ ok: true, content: '' }`, поэтому
  // сюда попадают только реальные сбои (EACCES, EBUSY, sandbox в main).
  console.warn(
    `[memory] readMemoryFile(${file}.md) failed: ${res.error}; ` +
      `returning empty string`,
  )
  return ''
}

/**
 * Записать содержимое `<projectRoot>/.februus/memory/<file>.md`.
 *
 * - Sandbox-проверка ДО IPC (REQ 20.4); при нарушении бросает
 *   PathSandboxError.
 * - При неуспешном IPC бросает `Error(res.error)` — write-операции
 *   вызываются `<memory_save>`-тулом, и потребитель должен видеть
 *   реальную причину сбоя для пользовательской observation.
 */
export async function writeMemoryFile(
  projectRoot: string,
  file: MemoryFile,
  content: string,
): Promise<void> {
  const memRoot = memoryRootFor(projectRoot)
  const target = memoryFilePath(projectRoot, file)

  assertInsideRoot(target, memRoot) // REQ 20.4

  const res = await window.februus.memory.writeFile(projectRoot, file, content)
  if (!res.ok) {
    throw new Error(`[memory] writeMemoryFile(${file}.md) failed: ${res.error}`)
  }
}

/**
 * Гарантировать наличие `<projectRoot>/.februus/memory/`.
 *
 * Sandbox-инвариант для директории: проверяем `assertInsideRoot(memRoot, memRoot)`
 * — равные пути валидны (см. `pathSandbox.ts`). Это защищает от ситуаций,
 * когда в будущем `memoryRootFor` начнёт принимать произвольный
 * подкаталог (REQ 20.4 — defence-in-depth).
 */
export async function ensureMemoryDir(projectRoot: string): Promise<void> {
  const memRoot = memoryRootFor(projectRoot)

  assertInsideRoot(memRoot, memRoot) // REQ 20.4

  const res = await window.februus.memory.ensureDir(projectRoot)
  if (!res.ok) {
    throw new Error(`[memory] ensureMemoryDir failed: ${res.error}`)
  }
}

// ---------------------------------------------------------------------------
// Bridge typing для `window.februus.memory.*` декларирован централизованно
// в `src/types.ts` (см. interface Window в declare global). Здесь мы только
// потребляем типы — никаких локальных augmentations, чтобы не плодить
// несовместимые declaration merges.
// ---------------------------------------------------------------------------
