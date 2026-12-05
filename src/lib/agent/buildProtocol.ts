/**
 * Единый генератор протокола для локальных моделей.
 *
 * Заменяет 3 дублирующихся генератора:
 *   - buildGemma4AgentProtocol (text-token)
 *   - buildGemma4NativeAgentProtocol (native)
 *   - buildLocalAgentProtocol (plain-text)
 *
 * Разница только в формате tool call — процесс одинаковый.
 */

export type ToolCallFormat = 'text-token' | 'native' | 'plain-text'

export interface BuildProtocolInput {
  profile: 'create' | 'edit'
  taskSummary: string
  projectRoot: string | null
  phase: 'save_plan' | 'run_step' | 'full'
  toolFormat: ToolCallFormat
  tools: string[]
  verboseDescriptions?: boolean
}

/** Короткие описания (для Gemma4 — меньше токенов). */
const SHORT_DESC: Record<string, string> = {
  list_files: 'list_files(path="subdir") — показать файлы в папке.',
  read_file: 'read_file(path="project/file.ext") — прочитать файл целиком.',
  write_file: 'write_file(path="project/file.ext", content="текст") — создать или перезаписать. path и content ОБЯЗАТЕЛЬНЫ.',
  str_replace: 'str_replace(path="project/file.ext", old_string="было", new_string="стало") — замена части файла. path, old_string, new_string ОБЯЗАТЕЛЬНЫ.',
  run_command: 'run_command(command="npm install") — выполнить команду.',
  finish_task: 'finish_task(summary="Кратко: что сделано") — задача выполнена.',
}

/** Подробные описания (для остальных локальных моделей — понятнее). */
export const VERBOSE_DESC: Record<string, string> = {
  write_file: 'Создать или перезаписать файл. path — относительный путь (project/file.ext). content — ПОЛНЫЙ текст файла. ОБА параметра обязательны.',
  str_replace: 'Точечная правка файла. path, old_string (как в файле), new_string. Все три параметра обязательны. Сначала read_file если не уверен.',
  read_file: 'Прочитать файл перед правкой. path — относительный. path обязателен. Не используй на пустом проекте.',
  list_files: 'Список файлов в папке. Только если проект уже не пуст.',
  find_files: 'Поиск по имени (*.py). Только если проект не пуст.',
  run_command: 'Команда в терминале (npm install, npm test). cwd = корень проекта.',
  finish_task: 'Задача выполнена. summary — одно предложение. Только после write_file / run_command.',
}

function toolDescriptions(tools: string[], verbose: boolean): string {
  const dict = verbose ? VERBOSE_DESC : SHORT_DESC
  return tools.map((name) => `- ${name}: ${dict[name] ?? name}`).join('\n')
}

/** Форматирует пример tool call по формату. */
function formatExample(tool: string, args: Record<string, string>, format: ToolCallFormat): string {
  switch (format) {
    case 'text-token': {
      const kvs = Object.entries(args).map(([k, v]) => `${k}:<|"|>${v}<|"|>`).join(',')
      return `<|tool_call>call:${tool}{${kvs}}<|tool_call|>`
    }
    case 'native':
      return `${tool}(${Object.entries(args).map(([k, v]) => `${k}="${v}"`).join(', ')})`
    case 'plain-text':
      return `${tool}${Object.entries(args).map(([k, v]) => ` ${k}="${v}"`).join('')}`
  }
}

function examplesBlock(
  tools: string[],
  format: ToolCallFormat,
  phase: string,
): string {
  const lines: string[] = []
  if (tools.includes('write_file')) {
    lines.push(formatExample('write_file', { path: 'project/main.py', content: 'print("hello")' }, format))
  }
  if (tools.includes('str_replace')) {
    lines.push(formatExample('str_replace', { path: 'project/main.py', old_string: 'print("hello")', new_string: 'print("world")' }, format))
  }
  if (tools.includes('read_file')) {
    lines.push(formatExample('read_file', { path: 'project/main.py' }, format))
  }
  if (tools.includes('run_command')) {
    lines.push(formatExample('run_command', { command: 'npm run build' }, format))
  }
  if (tools.includes('finish_task')) {
    lines.push(formatExample('finish_task', { summary: 'Добавлена команда /hello' }, format))
  }
  if (phase === 'save_plan') {
    lines.push(formatExample('write_file', { path: '.februus/specs/my-issue/tasks.md', content: '# Tasks — ...\n## Backend\n- [ ] 1. Create src/api.rs\n- [ ] 2. Add tests' }, format))
    lines.push(formatExample('finish_task', { summary: 'План сохранён' }, format))
  }
  return lines.join('\n')
}

function phaseBlock(phase: string, profile: string): string {
  if (phase === 'save_plan') {
    return [
      '=== ФАЗА: ТОЛЬКО ПЛАН ===',
      'Задача: изучи задачу, составь чеклист в `.februus/specs/<id>/tasks.md`, заверши.',
      '',
      'ПОРЯДОК РАБОТЫ:',
      '1. Если в папке есть файлы — прочитай package.json / requirements.txt / Cargo.toml, определи стек.',
      '2. Составь чеклист 3–8 шагов с путями файлов.',
      '3. write_file для tasks.md, затем finish_task.',
      '',
      'ЗАПРЕЩЕНО:',
      '- Создавать любые исходники (код, файлы проекта)',
      '- Запускать run_command',
      '- Перезаписывать tasks.md повторно',
    ].join('\n')
  }
  if (phase === 'run_step') {
    return [
      '=== ФАЗА: ОДИН ШАГ ===',
      'Выполни ТОЛЬКО текущий шаг из плана. Все файлы шага — потом finish_task.',
      '',
      'ПОРЯДОК РАБОТЫ:',
      '1. Изучи: read_file, list_files — пойми что уже есть.',
      '2. Создай/правь: write_file для новых файлов, str_replace для правок.',
      '3. Проверь: run_command если нужно (сборка, тесты).',
      '4. Отметь шаг: str_replace task_id=N new="[x]" — только если выполнен весь шаг.',
      '5. Заверши: finish_task summary="Кратко: что сделано"',
      '',
      'ЗАПРЕЩЕНО:',
      '- Начинать следующий шаг в этой же сессии',
      '- Перезаписывать tasks.md целиком (только чекбокс)',
      '- Пересоздавать существующие файлы',
      '- finish_task до создания всех файлов шага',
    ].join('\n')
  }
  return ''
}

/**
 * Единый генератор протокола для локальных агентов.
 * Стек-нейтрально: все примеры абстрактные, без привязки к HTML/JS/Python.
 */
export function buildProtocol(input: BuildProtocolInput): string {
  const { profile, taskSummary, projectRoot, phase, toolFormat, tools, verboseDescriptions } = input
  const root = projectRoot?.trim() || '(корень проекта)'
  const task = taskSummary.trim().slice(0, phase === 'run_step' ? 1200 : 2000)
  const createOnly = profile === 'create'
  const verbose = verboseDescriptions ?? false
  const isGemma4 = toolFormat === 'text-token' || toolFormat === 'native'

  const wrapTag = toolFormat === 'text-token'

  const header = [
    '=== АГЕНТ (Build) ===',
    `Корень проекта: ${root}`,
    '',
  ]

  const rules = [
    '=== ПРАВИЛА ===',
    '1. ОДИН tool call за раунд. Текст — макс 2 строки, потом сразу tool call.',
    '2. write_file: path и content ОБЯЗАТЕЛЬНЫ. str_replace: path, old_string, new_string ОБЯЗАТЕЛЬНЫ.',
    '3. НИКОГДА не выводи код в чате — только через write_file.',
    '4. Не отправляй пустые ответы. Если задача выполнена — finish_task.',
    '',
  ]

  const taskSection = [
    '=== ЗАДАЧА ===',
    task || '(см. сообщение пользователя выше)',
    '',
  ]

  const toolsSection = [
    '=== ДОСТУПНЫЕ ИНСТРУМЕНТЫ ===',
    toolDescriptions(tools, verbose),
    '',
  ]

  const formatSection = [
    '=== ФОРМАТ TOOL CALL ===',
    toolFormat === 'text-token'
      ? 'Формат: <|tool_call>call:ИМЯ{арг1:<|"|>значение1<|"|>,арг2:<|"|>значение2<|"|>}<|tool_call|>'
      : 'Вызывай инструменты через API. Примеры правильных вызовов:',
    '',
    'Примеры:',
    examplesBlock(tools, toolFormat, phase),
    '',
  ]

  const phaseBody = phaseBlock(phase, profile)

  const createBlock = createOnly && phase === 'full' ? [
    '=== ПУСТОЙ ПРОЕКТ ===',
    'Сразу создавай файлы write_file, не трать время на list_files.',
    '',
  ].join('\n') : []

  const prohibitions = [
    phase === 'save_plan' ? '' : '- НЕ перезаписывай tasks.md — только чекбокс str_replace.',
    phase === 'save_plan' ? '' : '- НЕ создавай файл, который уже существует (сначала read_file).',
    '- НЕ пиши код в чат — только через write_file.',
    '- НЕ вызывай write_file/str_replace/read_file без path.',
    isGemma4 ? '- НЕ используй OpenAI JSON формат tool calls.' : '',
    '- НЕ объясняй "I will" — сразу вызывай инструмент.',
    '- НЕ отправляй пустые ответы.',
  ].filter(Boolean)

  let body = [
    ...header,
    ...rules,
    ...(phaseBody ? [phaseBody, ''] : []),
    ...taskSection,
    ...toolsSection,
    ...formatSection,
    ...(createBlock ? [createBlock] : []),
    prohibitions.length > 0 ? '=== ЗАПРЕТЫ ===\n' + prohibitions.join('\n') : '',
    '',
    '=== ЯЗЫК ===',
    'Отвечай на том же языке, что и пользователь.',
  ].filter((s) => s != null && s !== '').join('\n')

  if (wrapTag) {
    body = [
      '<|turn|>system',
      '<|think|>Ты — агент-разработчик в Februus IDE. Создавай и редактируй файлы на диске. Никогда не выводи код в чат — только tool calls.<turn|>',
      '',
      body,
    ].join('\n')
  }

  return body
}
