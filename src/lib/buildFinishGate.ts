/**
 * Block premature finish_task on "create app / electron" requests until a
 * minimal project scaffold exists (not just start.bat or project.md).
 */

import {
  looksLikeCreationRequest,
  looksLikePlanExecutionRequest,
  looksLikeStackSpecified,
  looksLikePlanOnlyRequest,
  requiresProjectFileWork,
  looksLikeLaunchScriptTask,
  looksLikeLaunchScriptVerifyOnly,
} from './buildIntent'
import { isTasksMdPath } from './buildPlan'
import { resolveSpecTasksRelPath } from './spec/resolveSpecPath'

const META_OR_DOC = /(?:^|\/)(?:project\.md|start\.bat|readme\.md|tasks\.md)$/i
const CODE_FILE =
  /\.(json|html?|js|ts|tsx|jsx|css|mjs|cjs|vue|svelte|astro|mdx|svg)$/i

function norm(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '')
}

function isFebruusMeta(p: string): boolean {
  return norm(p).includes('.februus/')
}

export function changedPathsIncludePackageJson(paths: Iterable<string>): boolean {
  for (const raw of paths) {
    const p = norm(raw)
    if (META_OR_DOC.test(p) && !/package\.json$/i.test(p)) continue
    if (/package\.json$/i.test(p)) return true
  }
  return false
}

export function changedPathsIncludeAppCode(paths: Iterable<string>): boolean {
  for (const raw of paths) {
    const p = norm(raw)
    if (isFebruusMeta(p)) continue
    if (META_OR_DOC.test(p)) continue
    if (CODE_FILE.test(p) || p === 'package.json') return true
  }
  return false
}

/** start.bat/.cmd создан/проверен run_command — можно finish_task. */
export function launchScriptFinishAllowed(args: {
  userTask: string
  changedFiles: Iterable<string>
  toolsUsed: string[]
}): boolean {
  if (!looksLikeLaunchScriptTask(args.userTask)) return false
  const hasRun =
    args.toolsUsed.includes('run_command') || args.toolsUsed.includes('shell')
  if (!hasRun) return false

  const paths = [...args.changedFiles].map(norm)
  if (paths.some((p) => /\.(?:bat|cmd)$/i.test(p))) return true

  // «если есть — проверь»: read/find + run_command достаточно без write_file.
  if (looksLikeLaunchScriptVerifyOnly(args.userTask)) {
    const hasRead = args.toolsUsed.some(
      (t) => t === 'read_file' || t === 'find_files',
    )
    return hasRead
  }

  return false
}

function parsePackageJson(content: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(content) as Record<string, unknown>
    return v && typeof v === 'object' ? v : null
  } catch {
    return null
  }
}

export function packageJsonHasElectron(pkg: Record<string, unknown>): boolean {
  const deps = (pkg.dependencies as Record<string, unknown>) ?? {}
  const dev = (pkg.devDependencies as Record<string, unknown>) ?? {}
  return 'electron' in deps || 'electron' in dev
}

export async function readProjectPackageJson(
  projectRoot: string,
): Promise<Record<string, unknown> | null> {
  if (!projectRoot || typeof window === 'undefined' || !window.februus?.readFile) {
    return null
  }
  const sep = projectRoot.includes('\\') ? '\\' : '/'
  const path = `${projectRoot.replace(/[\\/]+$/, '')}${sep}package.json`
  try {
    const res = await window.februus.readFile(path)
    if (!res.ok || !res.content?.trim()) return null
    return parsePackageJson(res.content)
  } catch {
    return null
  }
}

export function toolsUsedIncludeFileMutation(toolsUsed: string[]): boolean {
  return toolsUsed.some((t) => t === 'write_file' || t === 'str_replace')
}

/** finish_task после только tasks.md в фазе «только план» — разрешён. */
export function planOnlyFinishAllowed(
  userTask: string,
  changedFiles: Iterable<string>,
  toolsUsed: string[],
): boolean {
  if (!looksLikePlanOnlyRequest(userTask)) return false
  if (!toolsUsedIncludeFileMutation(toolsUsed)) return false
  const paths = [...changedFiles].map(norm)
  if (paths.length === 0) return false
  return paths.every((p) => isTasksMdPath(p) || isFebruusMeta(p))
}

/** Блок finish без write_file/str_replace (memory_save не считается работой). */
export function noFileToolsFinishBlockReason(
  userTask: string,
  toolsUsed: string[],
  changedFiles: Iterable<string> = [],
): string | null {
  if (
    launchScriptFinishAllowed({ userTask, changedFiles, toolsUsed })
  ) {
    return null
  }
  if (!requiresProjectFileWork(userTask)) return null
  if (toolsUsedIncludeFileMutation(toolsUsed)) return null
  const usedMemory = toolsUsed.includes('memory_save')
  return (
    '[finish_task] Отклонено: задача требует файлов в проекте.\n' +
    (usedMemory
      ? 'memory_save не заменяет write_file. Следующий шаг: write_file для файлов выбранной архитектуры.'
      : 'Следующий шаг: write_file для исходников по согласованному стеку (пути из tasks.md или чата).') +
    ' finish_task — только после реальных файлов.'
  )
}

export function tasksMdHasOpenSteps(content: string): boolean {
  return /- \[[ ~]\]/m.test(content)
}

function extractTasksMdRelFromPrompt(userTask: string): string | null {
  const m = userTask.match(/`?(\.februus\/specs\/[^\s`]+?\/tasks\.md)`?/i)
  return m?.[1] ?? null
}

/** Run all — не finish, пока в tasks.md есть [ ] / [~] или нет кода приложения. */
export async function planRunAllFinishBlockReason(args: {
  userTask: string
  projectRoot: string
  changedFiles: Iterable<string>
  toolsUsed: string[]
}): Promise<string | null> {
  const { userTask, projectRoot, changedFiles, toolsUsed } = args
  if (!/Выполни\s+ВСЕ|все\s+оставшиеся\s+шаги/i.test(userTask)) return null

  if (!toolsUsedIncludeFileMutation(toolsUsed)) {
    return (
      '[finish_task] Отклонено: Run all — нужны write_file/str_replace по каждому шагу.\n' +
      'Не вызывай finish_task, пока не созданы исходники по плану и все шаги [x] в tasks.md.'
    )
  }

  const hinted = extractTasksMdRelFromPrompt(userTask)
  if (hinted && typeof window !== 'undefined' && window.februus?.readFile) {
    try {
      const rel = await resolveSpecTasksRelPath(projectRoot, hinted)
      const sep = projectRoot.includes('\\') ? '\\' : '/'
      const abs = `${projectRoot.replace(/[\\/]+$/, '')}${sep}${rel.replace(/\//g, sep)}`
      const res = await window.februus.readFile(abs)
      if (res.ok && res.content && tasksMdHasOpenSteps(res.content)) {
        return (
          '[finish_task] Отклонено: в tasks.md ещё есть шаги [ ] или [~].\n' +
          'Отметь каждый шаг [x] после write_file, затем один finish_task.'
        )
      }
    } catch {
      /* ignore */
    }
  }

  if (!changedPathsIncludeAppCode(changedFiles)) {
    return (
      '[finish_task] Отклонено: Run all — нет исходников приложения в этой сессии.\n' +
      'Создай файлы по выбранной архитектуре (см. tasks.md / согласование в чате).'
    )
  }

  return null
}

export async function projectLacksAppScaffold(projectRoot: string): Promise<boolean> {
  if (typeof window === 'undefined' || !window.februus?.listFiles) return true
  try {
    const list = await window.februus.listFiles(projectRoot)
    const hasSource = list.some((p) => {
      const n = norm(p)
      if (isFebruusMeta(n)) return false
      return CODE_FILE.test(n)
    })
    return !hasSource
  } catch {
    return true
  }
}

/**
 * Returns a rejection message for finish_task, or null if finish is allowed.
 */
export async function creationFinishBlockReason(args: {
  userTask: string
  projectRoot: string | null
  changedFiles: Iterable<string>
  toolsUsed: string[]
}): Promise<string | null> {
  const { userTask, projectRoot, changedFiles, toolsUsed } = args
  if (planOnlyFinishAllowed(userTask, changedFiles, toolsUsed)) return null
  if (launchScriptFinishAllowed({ userTask, changedFiles, toolsUsed })) return null
  if (!looksLikeCreationRequest(userTask)) return null

  const noFiles = noFileToolsFinishBlockReason(userTask, toolsUsed)
  if (noFiles) return noFiles

  const paths = [...changedFiles]

  const hasCode = changedPathsIncludeAppCode(paths)
  const hasPkgInChanges = changedPathsIncludePackageJson(paths)

  // Plan Run: creation gate слишком строгий для отдельных шагов.
  // planRunStepFinishBlockReason (ниже по цепочке) сделает свою проверку.
  if (looksLikePlanExecutionRequest(userTask) && hasCode) return null

  let pkg: Record<string, unknown> | null = null
  if (projectRoot) {
    pkg = await readProjectPackageJson(projectRoot)
  }

  const wantsElectron = looksLikeStackSpecified(userTask) && /electron/i.test(userTask)
  const wantsNodeStack =
    looksLikeStackSpecified(userTask) &&
    /\b(?:node|npm|electron|vite|react|vue|svelte|solid|astro|next|nuxt|gatsby|tailwind|postcss|typescript|javascript)\b/i.test(userTask)

  if (!hasCode) {
    if (paths.every((p) => META_OR_DOC.test(norm(p)) || isFebruusMeta(p))) {
      return (
        '[finish_task] Отклонено: нет исходного кода — только ' +
        paths.map((p) => norm(p).split('/').pop()).join(', ') +
        '.\nСоздай файлы по выбранной архитектуре, затем finish_task.'
      )
    }
    return (
      '[finish_task] Отклонено: созданы только вспомогательные файлы (start.bat / project.md).\n' +
      'Нужны исходники приложения по согласованному стеку.'
    )
  }

  if (wantsNodeStack && !hasPkgInChanges && !pkg) {
    return (
      '[finish_task] Отклонено: для Node/Electron-стека нужен manifest (package.json).\n' +
      'Создай package.json под выбранный стек, затем точки входа из tasks.md.'
    )
  }

  if (wantsElectron && pkg && !packageJsonHasElectron(pkg)) {
    return (
      '[finish_task] Отклонено: пользователь выбрал Electron, но в package.json нет electron.\n' +
      'Добавь electron в dependencies и scripts.start.'
    )
  }

  return null
}

/** Plan Run «шаг #N» — не завершать, если не созданы артефакты шага. */
export function planRunStepFinishBlockReason(
  userTask: string,
  changedFiles: Iterable<string>,
  toolsUsed: string[] = [],
): string | null {
  if (!looksLikePlanExecutionRequest(userTask)) return null

  if (/Выполни\s+ВСЕ|все\s+оставшиеся\s+шаги/i.test(userTask)) {
    return null
  }

  if (/шаг\s*#?\s*1\b|понять задачу/i.test(userTask)) {
    return null
  }

  if (!toolsUsedIncludeFileMutation(toolsUsed)) {
    return (
      '[finish_task] Отклонено: шаг плана — сначала write_file/str_replace для кода.\n' +
      'Чекбоксы в tasks.md недостаточны.'
    )
  }

  const paths = [...changedFiles].map(norm)

  if (
    /шаг\s*#?\s*2|архитектур|структур.*проект|scaffold|stack/i.test(userTask)
  ) {
    const hasScaffold = changedPathsIncludeAppCode(paths)
    if (!hasScaffold) {
      return (
        '[finish_task] Отклонено: шаг #2 — нужны файлы scaffold по выбранной архитектуре.\n' +
        'Создай точки входа из tasks.md / согласования в чате, затем finish_task.'
      )
    }
  }

  if (/шаг\s*#?\s*3|основной ui|ui и логик/i.test(userTask)) {
    const hasUi = paths.some((p) =>
      /\.(html?|css|jsx|tsx|vue|svelte)$/i.test(p) || /(^|\/)public\//i.test(p),
    )
    if (!hasUi) {
      return (
        '[finish_task] Отклонено: шаг #3 — нужны UI-файлы (index.html, styles.css, client JS).\n' +
        'Не ограничивайся правками tasks.md.'
      )
    }
  }

  return null
}

export function buildCreationScaffoldSnippet(userTask: string, stackHint?: string): string {
  const goal = userTask.trim().slice(0, 120)
  const stack = stackHint?.trim() || 'выбранный пользователем стек'
  return [
    '',
    '[BUILD — CREATE APP — EXECUTE]',
    `Задача: ${goal}`,
    `Стек: ${stack}`,
    'ЗАПРЕЩЕНО: finish_task после одного start.bat или project.md.',
    'Порядок (по одному tool call за раунд):',
    '1. write_file tasks.md (если нет) — план под ЭТОТ стек с конкретными путями файлов',
    '2. Scaffold: точки входа и manifest для выбранного стека (не дефолт Electron, если не выбран)',
    '3. Основной UI / логика',
    '4. run_command для install/build, если нужно',
    'finish_task только когда есть рабочий скелет по выбранной архитектуре.',
  ].join('\n')
}

/** Пустая папка проекта — не искать файлы, сразу write_file. */
export function buildEmptyProjectWriteSnippet(effectiveTask: string): string {
  const goal = effectiveTask.trim().slice(0, 800)
  return [
    '',
    '[BUILD — ПУСТОЙ ПРОЕКТ]',
    'list_files / find_files вернули 0 — это нормально, проект ещё не создан.',
    'НЕ ищи .februus, package.json, README — их может не быть.',
    'НЕ выводи HTML/CSS/код в чат — только write_file.',
    `Задача: ${goal}`,
    'Следующий tool: write_file — создай первый файл (например landing/index.html или index.html).',
    'Большой лендинг можно дописывать str_replace или вторым write_file.',
    'finish_task когда файлы на диске.',
  ].join('\n')
}

/** @deprecated use buildArchitectureChoiceSnippet from buildPlan for stack-less creates */
export function buildArchitectureFirstSnippet(userTask: string): string {
  const goal = userTask.trim().slice(0, 120)
  return [
    '',
    '[BUILD — ARCHITECTURE FIRST]',
    `Задача: ${goal}`,
    'Стек не указан — сначала предложи 2–4 варианта в чате, дождись выбора.',
    'Не создавай package.json/main.js/index.html до явного выбора пользователя.',
  ].join('\n')
}
