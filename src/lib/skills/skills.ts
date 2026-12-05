/**
 * Skills_Renderer_API — renderer-side wrapper над `window.februus.skills.*`.
 *
 * Реализует требования design.md § «Skills_Renderer_API» и REQ 20.4
 * (двойная PathSandbox-валидация: и здесь, и в main-handler).
 *
 * Контракт:
 *  - `listSkills(projectRoot)` — нормализует skills-root и проверяет, что
 *    он действительно лежит внутри `projectRoot` (защита от
 *    `projectRoot`, который сам по себе содержит `..`-сегменты или
 *    abs-traversal). Затем вызывает IPC и возвращает refs as-is. Для
 *    каждого вернувшегося ref дополнительно проверяет, что
 *    `ref.path` лежит внутри skills-root — это защищает renderer от
 *    скомпрометированного main-handler-а (REQ 20.4 — defence in depth).
 *  - `readSkill` / `writeSkill` / `deleteSkill` — выполняют двойную
 *    sandbox-валидацию `ref.path` против skills-root ДО IPC; в IPC
 *    отправляются только `category` и `name` (исходный API в preload).
 *  - `bootstrapSkills(projectRoot)` — IPC напрямую. Источник bundled
 *    assets, destination валидируется в main; renderer-side проверка
 *    не имеет смысла, так как нет конкретного `ref.path` для проверки
 *    до IPC.
 *
 * При нарушении PathSandbox — функции бросают `PathSandboxError`
 * (тот же класс, что использует main). Не глотаем — caller (orchestrator,
 * UI) решает как обработать.
 *
 * ## Типизация bridge
 *
 * Глобальный `window.februus` в `src/types.ts` не содержит поля `skills`
 * (legacy v0.7 typing). Чтобы НЕ трогать legacy декларацию (REQ 21 —
 * strictly additive), используем локальный типизированный аксессор
 * `skillsBridge()` через узкий cast — это держит skills.ts
 * самодостаточным модулем v0.9.0 и избегает declaration merge-конфликта
 * с types.ts.
 *
 * Чистый renderer-модуль. НЕ импортирует `node:path` — Vite dev-server
 * для renderer не умеет резолвить node-built-ins. Сборка skills-root
 * идёт через простую string-конкатенацию (`/`-separator), main-handler
 * сам нормализует под платформу.
 */

import { assertInsideRoot } from '../sandbox/pathSandbox'

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/** Ссылка на skill-файл, как её возвращает `skills:list` IPC. */
export interface SkillFileRef {
  category: string
  name: string
  /** Absolute path, нормализованный main-handler-ом. */
  path: string
}

// ---------------------------------------------------------------------------
// Internal: typed bridge accessor
// ---------------------------------------------------------------------------

/**
 * Контракт IPC-bridge `window.februus.skills`, exposed в
 * `electron/preload.ts` (см. задача 14). Дублируется здесь как локальный
 * тип, чтобы skills.ts не зависел от глобального `Window`-расширения и
 * не вызывал TS2717 при будущем дополнении `src/types.ts`.
 */
interface SkillsBridge {
  list(projectRoot: string): Promise<
    | { ok: true; refs: SkillFileRef[] }
    | { ok: false; error: string }
  >
  read(
    projectRoot: string,
    category: string,
    name: string,
  ): Promise<{ ok: true; content: string } | { ok: false; error: string }>
  write(
    projectRoot: string,
    category: string,
    name: string,
    content: string,
  ): Promise<{ ok: true } | { ok: false; error: string }>
  delete(
    projectRoot: string,
    category: string,
    name: string,
  ): Promise<{ ok: true } | { ok: false; error: string }>
  bootstrap(projectRoot: string): Promise<
    | { ok: true; copied: number; skipped: number; errors: string[] }
    | { ok: false; error: string }
  >
}

/**
 * Извлечь typed bridge из `window.februus`.
 *
 * Cast выполняется через `unknown` чтобы TS не пытался согласовать
 * legacy `Window['februus']` (без `.skills`) с новым `SkillsBridge`.
 * Если `skills`-поле отсутствует в runtime (например, IPC ещё не
 * зарегистрирован при unit-тесте), вызов соответствующего метода
 * упадёт стандартной TypeError — это явное программное условие,
 * caller узнает о проблеме сразу.
 */
function skillsBridge(): SkillsBridge {
  return (window.februus as unknown as { skills: SkillsBridge }).skills
}

// ---------------------------------------------------------------------------
// Internal: sandbox helpers
// ---------------------------------------------------------------------------

/** Возвращает abs-путь skills-root и валидирует, что он внутри projectRoot. */
function skillsRootFor(projectRoot: string): string {
  // Сборка через `/`-separator: main-handler нормализует под платформу.
  // `pathSandbox.assertInsideRoot` сравнивает пути после нормализации
  // (умеет в Windows/POSIX), поэтому слэш-стиль не имеет значения.
  const skillsRoot =
    projectRoot.replace(/\\+$/g, '').replace(/\/+$/g, '') +
    '/.februus/skills'
  // Защита от malicious `projectRoot` (например `C:\proj\..\elsewhere`).
  // `assertInsideRoot` нормализует оба пути перед сравнением, поэтому
  // такая ситуация будет поймана.
  assertInsideRoot(skillsRoot, projectRoot)
  return skillsRoot
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Вернуть список всех skill-файлов проекта.
 *
 * Бросает `PathSandboxError` если skills-root оказывается вне
 * `projectRoot`, либо если IPC-handler возвращает ref, чей path вне
 * skills-root (защита от скомпрометированного main).
 *
 * При IPC-ошибке (`{ ok: false }`) — пробрасывает `Error` с текстом
 * ошибки от main; пустой результат — `[]`.
 */
export async function listSkills(projectRoot: string): Promise<SkillFileRef[]> {
  const skillsRoot = skillsRootFor(projectRoot)
  const res = await skillsBridge().list(projectRoot)
  if (!res.ok) {
    throw new Error(`[skills:list] ${res.error}`)
  }
  // Defence in depth: re-validate каждого ref'а вернувшегося из main.
  // Любой path вне skillsRoot → PathSandboxError (REQ 20.4).
  for (const ref of res.refs) {
    assertInsideRoot(ref.path, skillsRoot)
  }
  return res.refs
}

/**
 * Прочитать содержимое skill-файла по `ref`.
 *
 * Двойная sandbox-валидация: проверяем `ref.path` против skills-root
 * ДО отправки IPC (REQ 20.4); main выполнит ту же проверку независимо.
 */
export async function readSkill(
  projectRoot: string,
  ref: SkillFileRef,
): Promise<string> {
  const skillsRoot = skillsRootFor(projectRoot)
  assertInsideRoot(ref.path, skillsRoot)
  const res = await skillsBridge().read(projectRoot, ref.category, ref.name)
  if (!res.ok) {
    throw new Error(`[skills:read] ${res.error}`)
  }
  return res.content
}

/**
 * Записать содержимое skill-файла. Перезаписывает существующий файл
 * целиком (versioning не предусмотрен v0.9.0, см. requirements.md
 * § «Решения по открытым развилкам»).
 *
 * Двойная sandbox-валидация перед IPC.
 */
export async function writeSkill(
  projectRoot: string,
  ref: SkillFileRef,
  content: string,
): Promise<void> {
  const skillsRoot = skillsRootFor(projectRoot)
  assertInsideRoot(ref.path, skillsRoot)
  const res = await skillsBridge().write(
    projectRoot,
    ref.category,
    ref.name,
    content,
  )
  if (!res.ok) {
    throw new Error(`[skills:write] ${res.error}`)
  }
}

/**
 * Удалить skill-файл.
 *
 * Двойная sandbox-валидация перед IPC.
 */
export async function deleteSkill(
  projectRoot: string,
  ref: SkillFileRef,
): Promise<void> {
  const skillsRoot = skillsRootFor(projectRoot)
  assertInsideRoot(ref.path, skillsRoot)
  const res = await skillsBridge().delete(
    projectRoot,
    ref.category,
    ref.name,
  )
  if (!res.ok) {
    throw new Error(`[skills:delete] ${res.error}`)
  }
}

/**
 * Скопировать bundled skills в `<projectRoot>/.februus/skills/` если
 * директория ещё не существует (REQ 11.1, 11.2). Идемпотентен:
 * повторный вызов на готовом проекте — no-op (main вернёт `copied: 0`).
 *
 * Renderer-side sandbox-проверки не нужны (комментарий в task 16):
 *  - источник — bundled assets, разрешённый только main-процессу;
 *  - destination валидируется в main для каждого копируемого файла.
 *
 * Возвращает счётчики копирования и список ошибок per-file (best-effort
 * семантика — REQ 11.6).
 */
export async function bootstrapSkills(projectRoot: string): Promise<{
  copied: number
  skipped: number
  errors: string[]
}> {
  const res = await skillsBridge().bootstrap(projectRoot)
  if (!res.ok) {
    throw new Error(`[skills:bootstrap] ${res.error}`)
  }
  return { copied: res.copied, skipped: res.skipped, errors: res.errors }
}
