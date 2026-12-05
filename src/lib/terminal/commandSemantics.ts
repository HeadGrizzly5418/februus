/**
 * Command_Semantics — интерпретация exit-кодов разных утилит.
 *
 * Порт `claude-code/tools/BashTool/commandSemantics.ts`. Многие команды
 * используют ненулевой exit-код для сигнала «не нашёл», а не «ошибка»:
 *
 *   - `grep` / `rg`: 0 = нашёл, 1 = не нашёл, 2+ = реальная ошибка
 *   - `find`:        0 = ок, 1 = часть директорий недоступны, 2+ = ошибка
 *   - `diff`:        0 = одинаковые, 1 = различаются, 2+ = ошибка
 *   - `test` / `[`:  0 = true, 1 = false, 2+ = ошибка
 *
 * Без этой логики наш `term:status` помечает все эти кейсы как `error`,
 * и LLM начинает «лечить» отсутствие совпадений как сбой — лишние шаги
 * и токены. С этой логикой в transcript идёт `[grep "TODO"]
 * Совпадений не найдено.` вместо красного «exit code 1».
 *
 * Чистая функция; никакого state.
 */

export type CommandSemantic = (exitCode: number) => CommandSemanticResult

export interface CommandSemanticResult {
  /** True — для transcript/UI это «ошибка» (красный статус). */
  isError: boolean
  /** Опциональное сообщение для UI/observation. На русском. */
  message?: string
}

/** Дефолтная семантика: всё кроме 0 — ошибка. */
const DEFAULT_SEMANTIC: CommandSemantic = (exitCode) => ({
  isError: exitCode !== 0,
  message:
    exitCode !== 0 ? `Команда завершилась с кодом ${exitCode}` : undefined,
})

/** Pentest/recon: exit 1 часто = «не найдено», не сбой. */
const reconSemantic: CommandSemantic = (exit) => ({
  isError: exit >= 2,
  message:
    exit === 1
      ? 'Нет совпадений / не установлено / цель недоступна (для разведки это нормально)'
      : undefined,
})

const RECON_COMMANDS = [
  'curl',
  'curl.exe',
  'nslookup',
  'where',
  'where.exe',
  'whois',
  'findstr',
  'nmap',
  'openssl',
  'openssl.exe',
  'Select-String',
  'Get-Content',
  'Test-NetConnection',
] as const

/**
 * Карта `командное имя → семантика`. Имя извлекается через
 * {@link heuristicallyExtractBaseCommand} — простой парсер, без
 * полноценной shell-семантики. Для security-критичных решений на
 * этот результат полагаться нельзя; здесь он используется только
 * для интерпретации УЖЕ выполненной команды.
 */
const COMMAND_SEMANTICS: ReadonlyMap<string, CommandSemantic> = new Map([
  // grep: 0 = match, 1 = no match, 2+ = error
  [
    'grep',
    (exit) => ({
      isError: exit >= 2,
      message: exit === 1 ? 'Совпадений не найдено' : undefined,
    }),
  ],
  // ripgrep — та же семантика что у grep
  [
    'rg',
    (exit) => ({
      isError: exit >= 2,
      message: exit === 1 ? 'Совпадений не найдено' : undefined,
    }),
  ],
  // find: 1 = некоторые директории недоступны (типично permissions),
  // 2+ = реальная ошибка
  [
    'find',
    (exit) => ({
      isError: exit >= 2,
      message:
        exit === 1
          ? 'Часть директорий недоступны (но поиск завершён)'
          : undefined,
    }),
  ],
  // diff: 0 = идентичны, 1 = различаются, 2+ = ошибка
  [
    'diff',
    (exit) => ({
      isError: exit >= 2,
      message: exit === 1 ? 'Файлы различаются' : undefined,
    }),
  ],
  // test / [: 0 = true, 1 = false, 2+ = ошибка
  [
    'test',
    (exit) => ({
      isError: exit >= 2,
      message: exit === 1 ? 'Условие false' : undefined,
    }),
  ],
  [
    '[',
    (exit) => ({
      isError: exit >= 2,
      message: exit === 1 ? 'Условие false' : undefined,
    }),
  ],
  ...RECON_COMMANDS.map((name) => [name, reconSemantic] as const),
])

/**
 * Извлекает имя последней команды из произвольной строки. Heuristic —
 * берём последний сегмент после `;`/`&&`/`||`/`|`, потом первое слово.
 * НЕ для security-решений. Полное shell-парсирование избыточно.
 */
function heuristicallyExtractBaseCommand(command: string): string {
  // Простой split по shell-разделителям. Кавычки и subshells игнорируем
  // — для интерпретации exit-кода это ок: даже если parser промахнётся,
  // мы просто упадём в DEFAULT_SEMANTIC.
  const segments = command.split(/[;&|]+/)
  const last = segments[segments.length - 1]?.trim() ?? command
  const word = last.split(/\s+/)[0] ?? ''
  return word
}

/**
 * Главная exported-функция — для внешнего вызова из `term:status` /
 * UI после завершения команды.
 *
 * @param command  Полная строка команды (как её передал пользователь / LLM).
 * @param exitCode Код возврата процесса.
 */
export function interpretCommandResult(
  command: string,
  exitCode: number,
): CommandSemanticResult {
  const base = heuristicallyExtractBaseCommand(command)
  const semantic = COMMAND_SEMANTICS.get(base) ?? DEFAULT_SEMANTIC
  return semantic(exitCode)
}
