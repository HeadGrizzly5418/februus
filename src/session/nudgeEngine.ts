/**
 * NudgeEngine — rule-based nudge selection.
 *
 * Replaces the 200-line `pickContinueNudge` function in runAiSession.ts
 * with a priority-ordered rule table. Each rule evaluates the agent
 * state and returns a nudge string if it matches.
 *
 * Rules are pure functions — no store access. The orchestrator
 * builds the state snapshot and passes it in.
 */

export interface NudgeState {
  // Basic context
  isBuildMode: boolean
  isPentestMode: boolean
  isPentestLab: boolean
  isGemma4: boolean
  isGemma4Native: boolean
  isLocalLean: boolean

  // Agent behavior
  hadToolCalls: boolean
  finishReason: string
  hadTextOutput: boolean
  isLengthLimit: boolean

  // Specific detectors
  doomLoopDetected: boolean
  doomLoopFile: string | null
  repeatedReadDetected: boolean
  repeatedReadFile: string | null
  repeatedWriteDetected: boolean
  repeatedListDetected: boolean
  emptyProjectDetected: boolean
  explorationStallDetected: boolean
  brokenToolXmlDetected: boolean

  // Tool history
  tasksMdOps: number
  nonTasksMdPaths: string[]
  checkboxDone: boolean
  isPlanRunStep: boolean
  planRunStepId: number | null
  isLaunchScript: boolean

  // Errors
  finishTaskRejected: boolean
  hasBuildError: boolean
  hasGoNotInstalled: boolean
  hasPipeError: boolean
  checkboxAlreadyDone: boolean
  planOnDisk: boolean
  tasksMdError: boolean
  needWriteFirst: boolean
  wroteBatFile: boolean
  batFileVerified: boolean
  readBatCount: number
}

const DEFAULT_NUDGE = 'Продолжай текущую задачу: вызови нужный tool или finish_task когда готово.'

// ── Rule Table ─────────────────────────────────────────────────────────

interface NudgeRule {
  name: string
  priority: number
  match: (s: NudgeState) => boolean
  getNudge: (s: NudgeState) => string
}

const RULES: NudgeRule[] = [
  // Priority: highest first

  // ── Critical recovery ─────────────────────────────────────────────
  {
    name: 'length-no-tools',
    priority: 100,
    match: (s) => s.isLengthLimit && !s.hadToolCalls,
    getNudge: (s) =>
      s.isGemma4Native
        ? 'Ты достиг лимита вывода. Вызови finish_task если задача выполнена, иначе продолжай с текущего шага: напиши файл или finish_task.'
        : s.isGemma4
          ? 'Лимит вывода исчерпан. Вызови finish_task если выполнил задачу — или продолжай создавать файлы с текущего места.'
          : 'Лимит вывода исчерпан без tool-вызова. Если правки внесены — finish_task. Если нет — минимальный write_file/str_replace и finish_task.',
  },

  {
    name: 'empty-round',
    priority: 95,
    match: (s) => !s.hadToolCalls && !s.hadTextOutput,
    getNudge: (s) =>
      s.isGemma4
        ? 'Не отправляй пустые ответы. Если задача выполнена — finish_task. Иначе — tool call с path и content.'
        : 'Пустой ответ без инструментов. Если задача выполнена — finish_task. Иначе вызови write_file/str_replace.',
  },

  // ── Doom loops ────────────────────────────────────────────────────
  {
    name: 'doom-loop',
    priority: 90,
    match: (s) => s.doomLoopDetected,
    getNudge: (s) =>
      s.isGemma4
        ? 'Ты повторяешь одно и то же. Прекрати цикл: если файл уже обработан — двигайся дальше. Следующий шаг или finish_task.'
        : 'ЗАЦИКЛИВАНИЕ: ты повторяешь одни и те же операции. Если файл уже обработан — переходи к следующему инструменту или вызывай finish_task.',
  },

  {
    name: 'repeated-write',
    priority: 88,
    match: (s) => s.repeatedWriteDetected && s.isGemma4,
    getNudge: () =>
      'Ты перезаписываешь один и тот же файл. Если он готов — переходи к следующему шагу или finish_task.',
  },

  // ── Repeat offenders ──────────────────────────────────────────────
  {
    name: 'repeated-read',
    priority: 85,
    match: (s) => s.repeatedReadDetected && s.repeatedReadFile != null,
    getNudge: (s) =>
      `Файл "${s.repeatedReadFile}" уже прочитан несколько раз. НЕ читай его снова. Если данные получены — вызывай write_file/str_replace ИЛИ finish_task.`,
  },

  {
    name: 'repeated-list',
    priority: 84,
    match: (s) => s.repeatedListDetected,
    getNudge: () =>
      'Хватит перечислять файлы. Вызови read_file для чтения нужного файла ИЛИ write_file/str_replace для правок ИЛИ finish_task.',
  },

  // ── Pentest specific ──────────────────────────────────────────────
  {
    name: 'pentest-list-loop',
    priority: 83,
    match: (s) => s.isPentestLab && s.repeatedListDetected,
    getNudge: () =>
      'Хватит list_files. Запусти сканирование (run_command) или finish_task.',
  },

  {
    name: 'pentest-go-install',
    priority: 82,
    match: (s) => s.isPentestLab && s.hasGoNotInstalled,
    getNudge: () =>
      'Go не установлен. Установи через winget: winget install --id GoLang.Go. Или используй готовый бинарный инструмент.\nПерезапусти shell после установки.',
  },

  {
    name: 'pentest-execute',
    priority: 81,
    match: (s) => s.isPentestMode,
    getNudge: () =>
      'Не просто объясняй — выполняй. run_command с командой сканирования, затем finish_task с отчётом.',
  },

  // ── Exploration stall ─────────────────────────────────────────────
  {
    name: 'exploration-stall',
    priority: 80,
    match: (s) => s.explorationStallDetected,
    getNudge: () =>
      'Слишком много read/list без правок. Следующий tool ОБЯЗАТЕЛЬНО write_file или str_replace. Если файлы уже исправлены — run_command и finish_task.',
  },

  // ── Empty project ─────────────────────────────────────────────────
  {
    name: 'empty-project',
    priority: 78,
    match: (s) => s.emptyProjectDetected,
    getNudge: () =>
      'Проект пуст. СОЗДАЙ файлы: write_file для стартового шаблона. Не исследуй — создавай.',
  },

  // ── Tool markup ───────────────────────────────────────────────────
  {
    name: 'tool-markup',
    priority: 77,
    match: (s) => s.brokenToolXmlDetected,
    getNudge: () =>
      'Твой ответ похож на XML-разметку инструментов, но не был распознан как tool_call. Используй НАТИВНЫЙ инструмент (write_file, str_replace, ...) через API — не пиши XML в тексте.',
  },

  // ── Plan Run specific ─────────────────────────────────────────────
  {
    name: 'plan-run-completion',
    priority: 75,
    match: (s) => s.isPlanRunStep && (s.checkboxDone || (s.planRunStepId != null && s.nonTasksMdPaths.length > 0)),
    getNudge: (s) =>
      `Шаг ${s.planRunStepId ?? ''} из плана выполнен — чекбокс [x], артефакт ${s.nonTasksMdPaths.join(', ') ?? 'создан'}. Вызови finish_task.`,
  },

  {
    name: 'plan-run-write-stall',
    priority: 74,
    match: (s) => s.isPlanRunStep && !s.checkboxDone && s.nonTasksMdPaths.length > 0 && s.repeatedWriteDetected,
    getNudge: (s) =>
      `Файл${s.nonTasksMdPaths.length > 1 ? 'ы' : ''} уже создан${s.nonTasksMdPaths.length > 1 ? 'ы' : ''}: ${s.nonTasksMdPaths.join(', ')}. Больше не перезаписывай. Вызови finish_task.`,
  },

  {
    name: 'plan-run-write-first',
    priority: 73,
    match: (s) => s.isPlanRunStep && s.nonTasksMdPaths.length === 0,
    getNudge: () =>
      'СНАЧАЛА создай исходник (write_file с кодом проекта). НЕ трогай tasks.md — только код. После создания исходника — finish_task.',
  },

  {
    name: 'plan-run-execute-code',
    priority: 72,
    match: (s) => s.tasksMdOps >= 1 && s.nonTasksMdPaths.length === 0,
    getNudge: () =>
      'tasks.md прочитан, но код не написан. Вызови write_file для создания исходника. НЕ читай tasks.md снова.',

    // match with fallthrough to next
  },

  // ── Launch script ─────────────────────────────────────────────────
  {
    name: 'launch-script-finish',
    priority: 70,
    match: (s) => s.isLaunchScript && ((s.wroteBatFile && s.batFileVerified) || (s.batFileVerified && s.readBatCount >= 1)),
    getNudge: () =>
      'Скрипт готов и проверен. Вызови finish_task с описанием сделанного.',
  },

  {
    name: 'launch-script-double-read',
    priority: 69,
    match: (s) => s.isLaunchScript && s.readBatCount >= 2 && s.wroteBatFile,
    getNudge: () =>
      'Скрипт создан и прочитан. Запусти run_command для проверки ИЛИ сразу finish_task.',
  },

  {
    name: 'launch-script-verify',
    priority: 68,
    match: (s) => s.isLaunchScript && s.wroteBatFile,
    getNudge: () =>
      'Скрипт создан. Запусти run_command start.bat для проверки. Если всё ок — finish_task.',
  },

  // ── Pipe error ────────────────────────────────────────────────────
  {
    name: 'pipe-error',
    priority: 65,
    match: (s) => s.hasPipeError,
    getNudge: () =>
      'Ошибка ENOENT pipe. Запусти start.bat напрямую (без pipe): `cmd.exe /c start.bat` и прочитай вывод (exit 0 или ошибка).',
  },

  // ── Already done ──────────────────────────────────────────────────
  {
    name: 'checkbox-already-done',
    priority: 64,
    match: (s) => s.checkboxAlreadyDone,
    getNudge: () =>
      'Шаг уже [x]. Вызови finish_task — больше не трогай tasks.md.',
  },

  {
    name: 'plan-on-disk',
    priority: 63,
    match: (s) => s.planOnDisk,
    getNudge: () =>
      'tasks.md уже сохранён. НЕ write_file/read_file tasks.md. Правь исходники или вызови finish_task, если всё готово.',
  },

  // ── Finish rejected ───────────────────────────────────────────────
  {
    name: 'finish-rejected',
    priority: 62,
    match: (s) => s.finishTaskRejected,
    getNudge: () =>
      'finish_task был отклонён. Проверь что ты создал/изменил хотя бы один файл и выполнил все шаги. Затем попробуй finish_task снова.',
  },

  // ── Tasks.md error ────────────────────────────────────────────────
  {
    name: 'tasks-md-error',
    priority: 61,
    match: (s) => s.tasksMdError,
    getNudge: () =>
      'Ошибка при работе с tasks.md. Используй str_replace с task_id для отметки чекбокса — НЕ перезаписывай весь файл.',
  },

  // ── Need write first ──────────────────────────────────────────────
  {
    name: 'need-write-first',
    priority: 60,
    match: (s) => s.needWriteFirst,
    getNudge: () =>
      'СНАЧАЛА создай исходный код (write_file). НЕ трогай tasks.md пока не создашь файлы проекта.',
  },

  // ── Build error ───────────────────────────────────────────────────
  {
    name: 'build-error',
    priority: 55,
    match: (s) => s.hasBuildError,
    getNudge: () =>
      'Обнаружена ошибка в выводе run_command. Исправь (str_replace/write_file), затем снова run_command для проверки. Не finish_task пока ошибка не исправлена.',
  },

  // ── Gemma4 prose-to-tool conversion ───────────────────────────────
  {
    name: 'gemma4-text-no-tools',
    priority: 50,
    match: (s) => s.isGemma4 && !s.hadToolCalls && s.hadTextOutput && s.checkboxDone,
    getNudge: (s) =>
      s.isGemma4Native
        ? 'Чекбокс уже [x]. Вызови finish_task.'
        : 'Шаг выполнен. Вызови finish_task.',
  },

  {
    name: 'gemma4-text-request-tool',
    priority: 49,
    match: (s) => s.isGemma4 && !s.hadToolCalls && s.hadTextOutput,
    getNudge: (s) =>
      s.isGemma4Native
        ? 'Твой ответ должен быть tool_call. Вызови write_file / str_replace / run_command или finish_task.'
        : 'Ты написал текст вместо вызова инструмента. Используй write_file для создания файла или finish_task.',
  },
]

// ── Public API ─────────────────────────────────────────────────────────

/**
 * Select the best nudge for the current agent state.
 * Evaluates rules in priority order, returns first match.
 */
export function selectNudge(state: NudgeState): string {
  const sorted = [...RULES].sort((a, b) => b.priority - a.priority)
  for (const rule of sorted) {
    if (rule.match(state)) {
      return rule.getNudge(state)
    }
  }
  return DEFAULT_NUDGE
}

/**
 * Compact nudge for local/lean models (limited context).
 * Keeps nudge within ~280 chars.
 */
export function compactNudge(nudge: string): string {
  const t = nudge.trim()
  if (t.length <= 280) return t
  return 'Продолжай текущую задачу: вызови нужный tool или finish_task когда готово.'
}

/**
 * Gemma4-specific nudge remapping.
 * Some nudges have Gemma4-native equivalents.
 */
export function remapForGemma4(nudge: string, nativeTools: boolean): string {
  if (nudge === DEFAULT_NUDGE) return nudge
  // Keep it simple — Gemma4 models have enough context for the main nudge
  return nudge
}

/**
 * Create a recovery nudge for session interruption.
 */
export function recoveryNudge(isLocalLean: boolean): string {
  if (isLocalLean) {
    return 'Продолжай с того места: если правки внесены — finish_task; если нет — минимальный фикс и finish_task.'
  }
  return 'Сессия прервалась (обрыв стрима или лимит провайдера). Продолжи с того места: если правки уже внесены — run_command для проверки и finish_task; если нет — str_replace/write_file минимальный фикс, затем finish_task. Не начинай заново с list_files.'
}
