/**
 * Spinner hints — Februus: emoji + минимум текста (как LiveAgentTurn).
 */
import type { AgentMode } from '../types'
import { useStore } from '../store'

const MODE_ICON: Record<AgentMode, string> = {
  chat: '💬',
  build: '🔨',
  plan: '📋',
  pentest: '🛡️',
}

const TOOL_ICON: Record<string, string> = {
  list_files: '📂',
  find_files: '📁',
  read_file: '📄',
  search_workspace: '🔍',
  find_symbol: '🔗',
  write_file: '✏️',
  str_replace: '✏️',
  delete_path: '🗑️',
  run_command: '⌨️',
  open_url: '🌐',
  finish_task: '✓',
  spawn_subagent: '🔀',
  memory_save: '💾',
  memory_recall: '💾',
}

/** Default spinner when no detail yet. */
export const AGENT_IDLE_HINT = ''

/** Без emoji-иконки в UI — только Loader2 + короткий текст при необходимости. */
export function formatRoundHint(mode: AgentMode, round: number, maxRounds: number): string {
  if (mode === 'build' || mode === 'pentest') {
    return `Раунд ${round}/${maxRounds}…`
  }
  if (mode === 'plan') return `Раунд ${round}…`
  return AGENT_IDLE_HINT
}

/** ⚙️ step 15 — global agent step (OpenCode-style one step per round). */
export function formatStepHint(stepInRound: number, globalStep?: number): string {
  const n = globalStep ?? stepInRound
  return `⚙️ ${n}`
}

/** 📄 5 — icon = action, number = global step */
export function formatToolHint(toolName: string, globalStep?: number): string {
  const icon = TOOL_ICON[toolName] ?? '🔧'
  if (globalStep != null) return `${icon} ${globalStep}`
  return icon
}

/** Hidden nudge when agent loops on tasks.md instead of code. */
export const BUILD_EXECUTE_CODE_NUDGE =
  'План tasks.md уже есть. НЕ read_file/write_file tasks.md снова. ' +
  'Следующий tool — write_file/str_replace для ИСХОДНИКОВ текущей задачи (не tasks.md). ' +
  'Чекбокс [x] — только после реальных файлов: str_replace task_id=<N> new="[x]" (без read_file).'

export const GEMMA4_BUILD_EXECUTE_CODE_NUDGE =
  'ПЛАН УЖЕ ЕСТЬ. НЕ пиши tasks.md снова. Напиши ИСХОДНИКИ проекта: ' +
  'write_file для новых файлов, str_replace для правок. ' +
  'После всех файлов шага: finish_task.'

/** Hidden nudge (model only). */
export const BUILD_CONTINUE_NUDGE =
  'Продолжай. Следующий tool — write_file/str_replace исходников. path ОБЯЗАТЕЛЕН для всех file-tools. Не отправляй пустые ответы. finish_task когда всё готово.'

/** Модель вернула пустой ответ (без текста, без tool call). */
export const EMPTY_ROUND_NUDGE =
  'Твой ответ был пуст. Не отправляй пустые ответы. Если задача выполнена — finish_task(summary). Иначе — tool call. path и content ОБЯЗАТЕЛЬНЫ для write_file.'

export const PENTEST_EXECUTE_NUDGE =
  'Скажи пользователю какие инструменты ✘ не установлены и команды Install из плана. ' +
  'Затем write_file reports/<target>.md и finish_task. Не повторяй curl.'

export const PENTEST_LIST_LOOP_NUDGE =
  'Workspace Lab — не цель атаки. STOP list_files/read_file обхода папки. ' +
  'run_command: curl.exe -sI TARGET ; nslookup domain. Затем write_file reports/<target>.md и finish_task.'

export const PENTEST_GO_INSTALL_NUDGE =
  'go install не сработал — Go не в PATH. Следующий run_command: winget install GoLang.Go -e --accept-package-agreements. ' +
  'Затем обнови PATH: $env:Path = [Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [Environment]::GetEnvironmentVariable("Path","User") + ";" + $env:USERPROFILE + "\\go\\bin". ' +
  'Проверь: go version. Потом снова go install. Не повторяй go install без Go.'

export const BUILD_ERROR_RECOVERY_NUDGE =
  'Прошлый шаг дал ошибку. Если ошибка от finish_task — проверь, все ли исходники созданы. ' +
  'Если build прошёл успешно (exit 0) и код есть — вызови finish_task снова. ' +
  'Если реальная ошибка — read_file → str_replace/write_file → run_command снова.'

export const REPEATED_READ_NUDGE =
  'Ты уже несколько раз read_file один и тот же файл. Следующий шаг — str_replace/write_file или run_command (проверка), не повторный read_file. Затем finish_task.'

export const REPEATED_LIST_NUDGE =
  'Ты уже много раз list_files без правок. Хватит обхода — read_file нужного файла, str_replace/write_file, run_command для проверки, finish_task.'

export const LAUNCH_SCRIPT_VERIFY_NUDGE =
  'start.bat уже создан. Следующий шаг — run_command (smoke-check: `if exist start.bat echo OK`, python/node --version). ' +
  'Не перезаписывай bat. После exit 0 — finish_task.'

export const LAUNCH_SCRIPT_FINISH_NUDGE =
  'start.bat создан и проверка run_command прошла (exit 0). НЕ write_file start.bat снова. ' +
  'Следующий tool — finish_task с кратким summary.'

export const LAUNCH_SCRIPT_PIPE_FALLBACK_NUDGE =
  'Ошибка elevated-терминала (pipe). run_command снова — обычная консоль, без admin: `if exist start.bat echo OK`. ' +
  'Затем finish_task если проверка прошла.'

export const TOOL_MARKUP_NUDGE =
  'Не пиши код текстом. Вызови write_file(path, content) — path ОБЯЗАТЕЛЕН, content = полный код файла. read_file(path) для чтения.'

/** Модель выдала длинный текст вместо tool call и упёрлась в maxTokens. */
export const BUILD_LENGTH_NUDGE =
  'Ответ обрезан. Не пиши код в сообщении. Следующий шаг: write_file(path, content). path ОБЯЗАТЕЛЕН, content = полный код.'

/** Gemma 4 — control-token tool calls (не JSON, не XML). */
export const GEMMA4_TOOL_NUDGE =
  'Формат Gemma 4: <|tool_call>call:write_file{path:<|"|>project/file.ext<|"|>,content:<|"|>ПОЛНЫЙ КОД ФАЙЛА<|"|>}<|tool_call|> — path и content ОБЯЗАТЕЛЬНЫ. Никогда не вызывай без path.'

export const GEMMA4_LENGTH_NUDGE =
  'Лимит вывода. Не пиши код в чате. Следующий tool call: write_file(path, content).'

export const GEMMA4_EMPTY_PROJECT_NUDGE =
  'Проект пуст. Сразу write_file(path="src/main.py", content=полный код). path и content ОБЯЗАТЕЛЬНЫ.'

export const GEMMA4_NATIVE_TOOL_NUDGE =
  'Вызови write_file через tool call. write_file(path="src/file.py", content=полный код). path ОБЯЗАТЕЛЕН. Не вызывай write_file без path.'

export const GEMMA4_NATIVE_LENGTH_NUDGE =
  'Лимит вывода. Вызови write_file(path, content) — path ОБЯЗАТЕЛЕН.'

export const GEMMA4_NATIVE_EMPTY_NUDGE =
  'Проект пуст. Сразу write_file(path="src/main.py", content=полный код). Без list_files. path ОБЯЗАТЕЛЕН.'

export const GEMMA4_NATIVE_REPEAT_NUDGE =
  'Файл уже создан, не пиши его снова. Если шаг требует несколько файлов — создай следующий новый файл. ' +
  'Если все файлы шага готовы — finish_task.'

export const GEMMA4_NATIVE_FINISH_NUDGE =
  'Шаг завершён. Вызови finish_task — без текста, без write_file, сразу finish_task().'

export const GEMMA4_FINISH_NUDGE =
  'Шаг завершён. <|tool_call|>call:finish_task{status:<|"|>success<|"|>,summary:<|"|>Шаг выполнен<|"|>}<|tool_call|>'

export const GEMMA4_REPEAT_NUDGE =
  'Файл уже существует. НЕ пиши его снова. Если нужно — создай ДРУГОЙ файл (следующий по плану). ' +
  'Если все файлы шага готовы: <|tool_call>call:finish_task{status:<|"|>success<|"|>,summary:<|"|>Шаг выполнен<|"|>}<|tool_call|>'

export const EMPTY_PROJECT_WRITE_NUDGE =
  'Проект пуст (только служебная папка .februus) — list_files/find_files ничего не дадут. ' +
  'НЕ вызывай list_files. Сразу write_file(path, content) — создай первый файл по задаче.' +
  'Не пиши код в чат — только write_file.'

/** OpenCode-style: 3+ одинаковых tool call подряд — модель зациклилась. */
export const DOOM_LOOP_NUDGE =
  'Ты вызвал один и тот же инструмент с одними и теми же аргументами 3 раза подряд. ' +
  'Остановись. Если данные не изменились — возможно задача уже выполнена. ' +
  'Вызови finish_task, если шаг готов, или сделай что-то другое (создай файл, запусти команду, прочитай другой файл).'

/** После ошибки str_replace в tasks.md — подсказка с task_id (без read_file в Plan Run). */
export function buildTasksMdCheckboxNudge(userTask: string): string {
  const stepId = /шаг\s*#?\s*(\d+(?:\.\d+)?)/i.exec(userTask)?.[1]
  if (stepId) {
    return (
      `str_replace в tasks.md не сработал. НЕ read_file. Используй: ` +
      `str_replace path=".februus/specs/.../tasks.md" task_id=${stepId} new="[x]" ` +
      `(текущий [ ]/[~] в файле не важен). Затем finish_task.`
    )
  }
  return (
    'str_replace в tasks.md не нашёл old_string. НЕ read_file если план в контексте. ' +
    'str_replace task_id=<номер шага> new="[x]" — затем finish_task.'
  )
}

export function februusRuntimePrompt(maxRounds: number): string {
  return [
    '=== FEBRUUS AGENT RUNTIME ===',
    'Native tool calls only (no XML).',
    `One tool step per loop, up to ${maxRounds} loops (OpenCode-style).`,
    'finish_task when done. Tools over prose. User language (RU if user writes RU).',
  ].join('\n')
}

export function formatAgentError(message: string): string {
  const line = message.split('\n')[0]?.trim() || message
  return `⚠️ ${line}`
}

export function formatSessionIncomplete(finishReason: string): string {
  const reason = finishReason && finishReason !== 'unknown' ? ` (${finishReason})` : ''
  const streamHint =
    finishReason === 'tool-calls'
      ? '\n\nЧастая причина: обрыв SSE-стрима у провайдера (BodyStreamBuffer aborted). Februus попробует продолжить автоматически; если нет — напишите «продолжай» или смените модель на deepseek-v4-flash-free / gpt-4o.'
      : finishReason === 'length'
        ? '\n\nМодель написала слишком длинный текст вместо вызова tools (write_file). Для Ollama надёжнее qwen2.5-coder:7b. Februus попробует продолжить с подсказкой.'
        : ''
  return (
    `⚠️ Сессия остановилась без finish_task${reason}.${streamHint}\n` +
    'Если правки уже сделаны — проверьте проект и напишите «готово». Иначе повторите запрос или смените модель в Build.'
  )
}

/** Краткий итог из последних tool-сообщений, когда модель не написала текст. */
export function synthesizeSessionToolSummary(conversationId: string): string | null {
  const conv = useStore.getState().findConversationById(conversationId)
  if (!conv) return null
  const lines: string[] = []
  for (const m of conv.messages.slice(-30)) {
    if (m.role !== 'tool' || !m.content?.trim()) continue
    const step = m.step
    if (step?.kind === 'create' && 'path' in step && step.path) {
      lines.push(`✓ ${step.path} — создан`)
    } else if (step?.kind === 'edit' && 'path' in step && step.path) {
      lines.push(`✓ ${step.path} — обновлён`)
    } else if (
      (step?.kind === 'terminal' && step.status === 'done') ||
      ((step?.kind === 'terminal' || m.toolName === 'run_command') &&
        /→ exit 0|✓/i.test(m.content))
    ) {
      const head = m.content.split('\n').find((l) => l.trim())?.slice(0, 100)
      if (head) lines.push(head)
    }
  }
  if (lines.length === 0) return null
  return `Сделано в этой сессии:\n${lines.slice(-6).join('\n')}`
}

/** Split hint for UI: icon span + short label (Loader2 stays separate). */
export function parseAgentHint(hint: string): { icon: string; text: string } {
  const trimmed = hint.trim()
  const space = trimmed.indexOf(' ')
  if (space <= 0) {
    return { icon: trimmed, text: '' }
  }
  return {
    icon: trimmed.slice(0, space),
    text: trimmed.slice(space + 1).trim(),
  }
}
