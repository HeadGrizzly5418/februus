/**
 * Build mode: plan-first workflow via `.februus/specs/<id>/tasks.md`.
 */
import type { ChatMessage } from '../types'
import { generateFeatureId, getTasksSummary, parseTasksMd, type SpecTask } from './spec/specRunner'
import { buildChatHandoffWorkflowSnippet } from './chatBuildHandoff'
import {
  looksLikeAdjustmentRequest,
  looksLikeConversationalTurn,
  looksLikeCreationRequest,
  looksLikeExecutePlanGo,
  looksLikeInformationalQuestion,
  looksLikeNewPlanRequest,
  looksLikePlanExecutionRequest,
  looksLikePlanOnlyRequest,
  looksLikePlanWaitAck,
  looksLikePlanningRequest,
  looksLikeSinglePlanRunStep,
  looksLikeLaunchScriptTask,
  parsePlanRunStepId,
  needsArchitectureChoiceFirst,
} from './buildIntent'

export function isTasksMdPath(path: string): boolean {
  return /(?:^|[\\/])tasks\.md$/i.test(path.replace(/\\/g, '/'))
}

/** План уже предложен в этом ответе агента (даже если файл ещё не принят пользователем). */
export function sessionHasTasksMdPlan(
  messages: ChatMessage[],
  sinceUserMessageId?: string,
): boolean {
  let startIdx = 0
  if (sinceUserMessageId) {
    const idx = messages.findIndex((m) => m.id === sinceUserMessageId)
    if (idx >= 0) startIdx = idx
  } else {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'user' && !messages[i].hidden) {
        startIdx = i
        break
      }
    }
  }

  for (let i = startIdx + 1; i < messages.length; i++) {
    const m = messages[i]
    const step = m.step
    if (step && 'path' in step && isTasksMdPath(step.path)) {
      if (step.kind === 'create' || step.kind === 'edit') return true
    }
    for (const tc of m.toolCalls ?? []) {
      if (tc.name === 'write_file' && isTasksMdPath(String(tc.args.path ?? ''))) return true
    }
  }
  return false
}

/** Блокировать полный write_file на tasks.md при выполнении; replan — разрешён. */
export function tasksMdRewriteBlockReason(
  path: string,
  opts: {
    tasksOnDisk: boolean
    sessionHasPlan: boolean
    planFirst: boolean
    existingContent?: string | null
    userText?: string | null
  },
): string | null {
  if (!isTasksMdPath(path)) return null
  const userText = opts.userText?.trim()
  if (userText && (looksLikeNewPlanRequest(userText) || looksLikePlanOnlyRequest(userText))) {
    return null
  }
  const existing = opts.existingContent?.trim()
  if (existing && existing.length >= 80) {
    return (
      `[write_file ${path}] План уже на диске (${existing.split('\n').length} строк). ` +
      `Не перезаписывай tasks.md — создай/правь ИСХОДНИКИ по задаче [~]. ` +
      `Новый план: попроси «новый план для улучшений» или «составь план…». ` +
      `Чекбоксы: str_replace task_id=<N> old="[ ]" new="[~]" или "[x]".`
    )
  }
  return null
}

/** План на диске, выполнение ещё не начинали (все [ ]). */
export function planAwaitingExecutionStart(tasksContent: string): boolean {
  const parsed = parseTasksMd(tasksContent)
  if (parsed.tasks.length === 0) return false
  return parsed.tasks.every((t) => t.status === 'pending')
}

export function buildPlanOnlySnippet(userText: string, projectRoot: string | null): string {
  const tasksPath = specTasksRelPath(userText)
  const rootHint = projectRoot
    ? 'Корень проекта открыт — путь относительный.'
    : 'Создавай файлы с относительными путями от корня проекта.'
  const newPlan = looksLikeNewPlanRequest(userText)

  return [
    '',
    '[BUILD — ТОЛЬКО ПЛАН (как Cursor)]',
    'Сейчас фаза PLAN ONLY: пользователь хочет tasks.md, не код.',
    newPlan
      ? 'Запрос на НОВЫЙ план — можно write_file tasks.md (новый `.februus/specs/<id>/tasks.md` или обновление).'
      : `Один tool call: write_file \`${tasksPath}\` с чеклистом.`,
    '',
    'Формат:',
    '# Tasks — <название>',
    '## Группа',
    '- [ ] 1. Шаг',
    '- [ ] 2. Шаг',
    '',
    'После write_file tasks.md — СРАЗУ finish_task с текстом:',
    '«План готов. Напиши «приступаем» когда начать выполнение (или Run в Plan).»',
    '',
    'ЗАПРЕЩЕНО в этом ходе:',
    '- write_file/str_replace для исходников проекта',
    '- run_command, чекбоксы [~]/[x]',
    '- продолжать после tasks.md без finish_task',
    '',
    rootHint,
  ].join('\n')
}

export function buildPlanAwaitGoSnippet(tasksPath: string): string {
  const rel = tasksPath.replace(/^.*\.februus[/\\]/, '.februus/')
  return [
    '',
    '[BUILD — ПЛАН ГОТОВ, ЖДЁМ СТАРТ]',
    `План: \`${rel}\` — выполнение не начато (все шаги [ ]).`,
    'Не пиши код, пока пользователь не напишет «приступаем» / «начинай» или не нажмёт Run в Plan.',
    'Кратко ответь на вопросы; для работы по плану жди явного go.',
  ].join('\n')
}

export function buildTasksFirstSnippet(userText: string, projectRoot: string | null): string {
  return buildPlanOnlySnippet(userText, projectRoot)
}

export function specTasksRelPath(userText: string): string {
  const id = generateFeatureId(userText)
  return `.februus/specs/${id}/tasks.md`
}

/** Нужен явный план перед кодом — только явный запрос, не любое длинное сообщение. */
export function shouldPlanFirst(
  userText: string,
  hasTasksMd: boolean,
  debugIntent: boolean,
): boolean {
  if (debugIntent) return false
  const t = userText.trim()
  if (!t) return false
  if (looksLikeInformationalQuestion(t)) return false
  if (looksLikeNewPlanRequest(t)) return true
  if (hasTasksMd) return false
  if (looksLikeAdjustmentRequest(t)) return false
  if (looksLikePlanningRequest(t)) return true
  if (looksLikeCreationRequest(t)) return true
  // Короткий однострочный фикс / вопрос — без auto tasks.md
  if (t.length < 72 && !/\n/.test(t)) return false
  return false
}

/** @deprecated План пишет модель (write_file), не шаблон на диске. */
export function shouldAutoSeedTasksMd(
  _userText: string,
  _hasTasksMd: boolean,
  _debugIntent: boolean,
): boolean {
  return false
}

export function tasksMdTemplate(userText: string, lang: 'ru' | 'en' = 'ru'): string {
  const goal = userText.trim().slice(0, 200)
  if (lang === 'en') {
    return [
      '# Tasks',
      '',
      `- [ ] 1. Understand the request: ${goal}`,
      '- [ ] 2. Agree architecture/stack with user (entry files per chosen stack)',
      '- [ ] 3. Implement core UI / logic',
      '- [ ] 4. Wire dependencies and run scripts',
      '- [ ] 5. Verify and summarize',
      '',
    ].join('\n')
  }
  return [
    '# Tasks',
    '',
    `- [ ] 1. Понять задачу: ${goal}`,
    '- [ ] 2. Согласовать архитектуру/стек и структуру папок с пользователем',
    '- [ ] 3. Основной UI и логика',
    '- [ ] 4. Зависимости и скрипты запуска',
    '- [ ] 5. Проверка и итог',
    '',
  ].join('\n')
}

export function buildPlanningSnippet(userText: string, projectRoot: string | null): string {
  const tasksPath = specTasksRelPath(userText)
  const rootHint = projectRoot
    ? 'Корень проекта открыт — все пути относительные.'
    : 'Создавай файлы с относительными путями от корня проекта.'

  return [
    '',
    '[BUILD — PLAN ONLY — после выбора стека]',
    `If no plan yet: write_file \`${tasksPath}\` with checklist → finish_task («напиши «приступаем»»).`,
    'Do NOT start task #1 in the same session.',
    '',
    rootHint,
  ].join('\n')
}

/** Подсказка первых файлов по названию задачи (не дефолт — только эвристика). */
export function suggestExecutePaths(task: SpecTask): string[] {
  const out = new Set<string>(task.files ?? [])
  const t = `${task.title} ${task.description ?? ''}`.toLowerCase()
  if (/cmake|msvc|сборк|build system/i.test(t)) out.add('CMakeLists.txt')
  if (/vcpkg/i.test(t)) out.add('vcpkg.json')
  if (/package\.json|npm|node|electron/i.test(t)) out.add('package.json')
  if (/readme/i.test(t)) out.add('README.md')
  if (/main\.cpp|core|ядро/i.test(t)) out.add('src/main.cpp')
  if (/overlay|imgui|dx11/i.test(t)) out.add('src/overlay.cpp')
  return [...out]
}

export function buildExecutionSnippet(
  tasksPath: string,
  tasksContent: string,
  nextTask: SpecTask | null,
): string {
  const summary = getTasksSummary(tasksContent)
  const rel = tasksPath.replace(/^.*\.februus[/\\]/, '.februus/')

  if (!nextTask) {
    return [
      '',
      `[BUILD — PHASE 2: EXECUTE (plan ${summary.done}/${summary.total} done)]`,
      `Plan file: \`${rel}\` — all tasks complete or none left.`,
      'Call finish_task with a summary of what was built.',
    ].join('\n')
  }

  const extra: string[] = [
    'План уже в блоке [CURRENT PLAN] выше — НЕ read_file и НЕ write_file tasks.md.',
    'Чекбоксы только: str_replace + task_id ([ ]→[~]→[x]). Не меняй текст/формат плана.',
    'После создания исходников: один str_replace task_id new="[x]" → finish_task. Не зацикливайся.',
  ]
  if (nextTask.status === 'in_progress') {
    extra.push(`#${nextTask.id} уже [~] — СЛЕДУЮЩИЙ tool = write_file/str_replace исходников (не tasks.md).`)
  }

  const nextFileHint =
    nextTask.files?.length
      ? `СЛЕДУЮЩИЙ tool: write_file/str_replace — ${nextTask.files.map((f) => `\`${f}\``).join(', ')}.`
      : 'СЛЕДУЮЩИЙ tool: write_file / str_replace — артефакты текущей задачи (не tasks.md).'
  if (/архитектур|стек|структур|scaffold|stack/i.test(nextTask.title)) {
    extra.push(
      'If stack not chosen yet: ask user in chat (2–4 options). If chosen: scaffold files for THAT stack only — do not default to package.json/Electron.',
    )
  }

  return [
    '',
    `[BUILD — PHASE 2: EXECUTE (${summary.done}/${summary.total} done)]`,
    `Plan: \`${rel}\``,
    '',
    `CURRENT TASK: #${nextTask.id} "${nextTask.title}"`,
    ...extra,
    nextTask.files?.length ? `Files: ${nextTask.files.map((f) => `\`${f}\``).join(', ')}` : '',
    nextTask.description ? `Details: ${nextTask.description}` : '',
    '',
    nextFileHint,
    nextTask.status === 'pending'
      ? `После файлов: str_replace task_id=${nextTask.id} new="[x]" в tasks.md.`
      : `После файлов: str_replace task_id=${nextTask.id} new="[x]".`,
    '',
    'ONE tool per turn. Не зацикливайся на tasks.md.',
  ]
    .filter(Boolean)
    .join('\n')
}

/** Активная задача плана: in_progress → pending → failed (retry). */
export function getActivePlanTask(tasksMd: string): SpecTask | null {
  const parsed = parseTasksMd(tasksMd)
  return (
    parsed.tasks.find((t) => t.status === 'in_progress') ??
    parsed.tasks.find((t) => t.status === 'pending') ??
    parsed.tasks.find((t) => t.status === 'failed') ??
    null
  )
}

export function getPlanTaskById(tasksMd: string, id: number): SpecTask | null {
  return (
    parseTasksMd(tasksMd).tasks.find((t) => Math.abs(t.id - id) < 1e-9) ?? null
  )
}

export function resolvePlanRunTargetTask(
  userText: string,
  tasksContent: string,
): SpecTask | null {
  const stepId = parsePlanRunStepId(userText)
  if (stepId != null) {
    return getPlanTaskById(tasksContent, stepId) ?? getActivePlanTask(tasksContent)
  }
  return getActivePlanTask(tasksContent)
}

/** Правка / фикс без полного replan. */
export function buildAdjustmentSnippet(userText: string, projectRoot: string | null): string {
  const rootHint = projectRoot
    ? 'Корень проекта открыт — пути относительные.'
    : 'Пути относительно корня проекта.'
  const goal = userText.trim().slice(0, 500)
  return [
    '',
    '[BUILD — ПРАВКА / ИСПРАВЛЕНИЕ]',
    'Пользователь просит изменить или починить — НЕ переписывай весь план с нуля.',
    '',
    `Запрос: ${goal}`,
    '',
    'Порядок:',
    '1. find_files / read_file — найди затронутые файлы',
    '2. str_replace или write_file — минимальный diff под задачу',
    '3. run_command — проверь (тест, запуск, lint), если уместно',
    '4. Если есть tasks.md — добавь пункт через str_replace в конец ИЛИ отметь [x] выполненное; не write_file tasks.md целиком',
    '5. finish_task — когда запрос выполнен и проверен',
    '',
    rootHint,
    'При ошибке терминала — прочитай вывод, исправь код, повтори команду.',
  ].join('\n')
}

/** Общий цикл Plan → Execute → Fix для Build (когда плана ещё нет). */
export function buildPlanExecuteWorkflowSnippet(userText: string, projectRoot: string | null): string {
  const tasksPath = specTasksRelPath(userText)
  const rootHint = projectRoot
    ? 'Корень проекта открыт.'
    : 'Открой проект или используй относительные пути.'
  return [
    '',
    '[BUILD — PLAN → EXECUTE → FIX]',
    'Нет tasks.md — для задачи средней сложности сначала план, потом код:',
    '',
    `1. PLAN: write_file \`${tasksPath}\` — чеклист; finish_task («План готов, напиши «приступаем»»).`,
    '2. EXECUTE: после «приступаем» / Run — код по одной задаче; [~] → файлы → [x].',
    '3. FIX: ошибка run_command → read_file → str_replace → run_command снова; не сдавайся после 1 fail',
    '',
    'Короткий однострочный фикс («исправь опечатку») — можно без tasks.md, сразу read_file + str_replace.',
    '',
    rootHint,
    'Запрос пользователя в блоке ТЕКУЩАЯ ЗАДАЧА — главный приоритет.',
  ].join('\n')
}

/**
 * start.bat / launch script в существующем проекте — создать и проверить через консоль.
 */
export function buildLaunchScriptVerifySnippet(
  userText: string,
  projectRoot: string | null,
): string {
  const goal = userText.trim().slice(0, 400)
  const rootHint = projectRoot
    ? 'Корень проекта открыт — пути относительные, cwd для run_command = корень.'
    : 'Открой папку проекта в проводнике.'
  return [
    '',
    '[BUILD — LAUNCH SCRIPT + ПРОВЕРКА В КОНСОЛИ]',
    `Задача: ${goal}`,
    '',
    'Порядок (один tool за раунд):',
    '1. find_files / read_file — как запускаются backend и frontend (package.json, requirements.txt, app.py, vite.config).',
    '2. write_file — start.bat (или .cmd) в КОРНЕ проекта ТОЛЬКО если файла нет или содержимое неверное.',
    '   Если read_file показал рабочий start.bat — НЕ перезаписывай, переходи к шагу 3.',
    '   ВАЖНО для .bat: первая строка `@echo off`, текст echo — ТОЛЬКО ASCII (никакой кириллицы),',
    '   без `chcp 65001`. Кириллица + UTF-8 в .bat ломает cmd.exe («\'cho\' is not recognized»).',
    '3. run_command — ОБЯЗАТЕЛЬНАЯ проверка (PowerShell, без UAC/elevated):',
    '   • `if (Test-Path start.bat) { Write-Host OK } else { exit 1 }`',
    '   • `python --version` и `node --version` — зависимости на месте',
    '   • `pip show flask` или `pip install -r backend\\requirements.txt --dry-run` если уместно',
    '   • `npm --prefix frontend run -s` только если в package.json есть script test/lint',
    '   НЕ запускай start.bat целиком (откроет серверы) — только smoke-check.',
    '4. Если run_command exit≠0 — read_file start.bat → str_replace → один повтор проверки.',
    '5. finish_task когда start.bat создан И хотя бы одна проверка run_command прошла (exit 0).',
    '',
    'ЗАПРЕЩЕНО: write_file start.bat дважды подряд; >4 run_command без правок; finish_task без run_command.',
    '',
    rootHint,
  ].join('\n')
}

/**
 * Пользователь просит создать, но стек не указан — сначала выбор архитектуры в чате.
 */
export function buildArchitectureChoiceSnippet(userText: string): string {
  const goal = userText.trim().slice(0, 400)
  return [
    '',
    '[BUILD — ВЫБОР АРХИТЕКТУРЫ]',
    'Пользователь просит создать что-то, но НЕ указал стек/структуру проекта.',
    '',
    `Задача: ${goal}`,
    '',
    'СЕЙЧАС: ответь текстом в чате (без write_file и без finish_task).',
    'Предложи 2–4 варианта архитектуры под задачу. Для каждого кратко:',
    '- название стека (например Electron+React, Tauri+Vue, static HTML, FastAPI+HTML, Go+embed, C++/CMake)',
    '- плюсы/минусы в 1 строку',
    '- пример структуры папок и точек входа (конкретные пути файлов)',
    '',
    'Заверши вопросом: «Какой вариант выбираешь? (1/2/3 или свой стек)»',
    '',
    'ЗАПРЕЩЕНО на этом шаге:',
    '- write_file / str_replace / run_command',
    '- автоматически создавать package.json, main.js, index.html, CMakeLists.txt',
    '- finish_task',
    '',
    'После явного выбора пользователя — создай tasks.md под выбранный стек и начинай scaffold.',
  ].join('\n')
}

/**
 * Какой workflow-snippet инжектить в Build mode.
 */
export function buildConversationalSnippet(): string {
  return [
    '',
    '[BUILD — РАЗГОВОР]',
    'Пользователь общается или задаёт общий/технический вопрос — это не задача на код в проекте.',
    'Ответь в чате структурированным Markdown (инструменты не вызывай, tasks.md не создавай):',
    '- Первая строка: `##` заголовок по теме (коротко).',
    '- Дальше: абзацы, списки `- пункт`, нумерация `1.`, **ключевые термины**.',
    '- Сравнения / стек / плюсы-минусы — таблица `| A | B |` или подзаголовки `###`.',
    '- Не оборачивай весь ответ в ``` и не пиши «стеной» одним абзацем.',
    'Если в следующем сообщении попросят создать/исправить код — тогда write_file и остальное.',
  ].join('\n')
}

/**
 * Какой workflow-snippet инжектить в Build mode.
 */
export function resolveBuildWorkflowSnippet(args: {
  userText: string
  projectRoot: string | null
  tasksPath?: string
  tasksContent?: string
}): string {
  const { userText, projectRoot, tasksPath, tasksContent } = args

  const chatHandoff = buildChatHandoffWorkflowSnippet(
    userText,
    projectRoot,
    tasksPath,
    tasksContent,
  )
  if (chatHandoff) return chatHandoff

  if (
    tasksContent &&
    tasksPath &&
    planAwaitingExecutionStart(tasksContent) &&
    !looksLikeExecutePlanGo(userText) &&
    !looksLikeCreationRequest(userText) &&
    (looksLikePlanWaitAck(userText) || looksLikePlanOnlyRequest(userText))
  ) {
    return buildPlanAwaitGoSnippet(tasksPath)
  }

  if (looksLikeConversationalTurn(userText)) {
    return buildConversationalSnippet()
  }

  if (needsArchitectureChoiceFirst(userText)) {
    return buildArchitectureChoiceSnippet(userText)
  }

  if (looksLikeLaunchScriptTask(userText)) {
    return buildLaunchScriptVerifySnippet(userText, projectRoot)
  }

  if (looksLikeAdjustmentRequest(userText)) {
    return buildAdjustmentSnippet(userText, projectRoot)
  }

  if (looksLikeExecutePlanGo(userText) && tasksContent && tasksPath) {
    return buildExecutionSnippet(
      tasksPath,
      tasksContent,
      resolvePlanRunTargetTask(userText, tasksContent),
    )
  }

  if (looksLikeSinglePlanRunStep(userText) && tasksContent && tasksPath) {
    const target = resolvePlanRunTargetTask(userText, tasksContent)
    return buildExecutionSnippet(tasksPath, tasksContent, target)
  }

  if (looksLikePlanOnlyRequest(userText)) {
    return buildPlanOnlySnippet(userText, projectRoot)
  }

  if (tasksContent && tasksPath && planAwaitingExecutionStart(tasksContent)) {
    if (!looksLikeExecutePlanGo(userText) && !looksLikeCreationRequest(userText)) {
      return buildPlanAwaitGoSnippet(tasksPath)
    }
  }

  if (tasksContent && tasksPath) {
    return buildExecutionSnippet(
      tasksPath,
      tasksContent,
      resolvePlanRunTargetTask(userText, tasksContent),
    )
  }

  if (looksLikePlanningRequest(userText)) {
    return buildPlanOnlySnippet(userText, projectRoot)
  }

  if (shouldPlanFirst(userText, !!tasksContent, false)) {
    return buildPlanOnlySnippet(userText, projectRoot)
  }

  return buildPlanExecuteWorkflowSnippet(userText, projectRoot)
}

export function buildCreationSnippet(userText: string, projectRoot: string | null): string {
  if (needsArchitectureChoiceFirst(userText)) {
    return buildArchitectureChoiceSnippet(userText)
  }
  return buildPlanningSnippet(userText, projectRoot)
}

/** Re-export intent helpers used by tests and UI. */
export { looksLikeAdjustmentRequest, looksLikePlanningRequest } from './buildIntent'

/** План уже в tasks.md — показываем прогресс в чате. */
export function getSessionTasksMd(
  messages: ChatMessage[],
): { path: string; content: string } | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const step = messages[i].step
    if (!step) continue
    const path = 'path' in step ? step.path : undefined
    if (!path || !isTasksMdPath(path)) continue
    const raw =
      step.kind === 'create'
        ? step.content
        : step.kind === 'edit'
          ? step.after
          : undefined
    if (raw?.trim()) return { path, content: raw }
  }
  return null
}

/** План уже в tasks.md — показываем прогресс в чате. */
export function parseTasksFromToolMessages(
  toolMessages: Array<{ step?: { kind: string; path?: string; content?: string; after?: string } }>,
): { path: string; tasks: ReturnType<typeof parseTasksMd>['tasks'] } | null {
  for (let i = toolMessages.length - 1; i >= 0; i--) {
    const step = toolMessages[i].step
    if (!step) continue
    const path = 'path' in step ? step.path : undefined
    if (!path || !/(?:^|[\\/])tasks\.md$/i.test(path)) continue
    const raw =
      step.kind === 'create'
        ? step.content
        : step.kind === 'edit'
          ? step.after
          : undefined
    if (!raw?.trim()) continue
    return { path, tasks: parseTasksMd(raw).tasks }
  }
  return null
}
