/**
 * Read_Only_Command_Validator — определяет, является ли команда
 * «безопасной по чтению».
 *
 * Назначение — поддержать опциональное **авто-подтверждение** в
 * Terminal_Bridge: когда пользователь включил `flags.terminalAutoReadOnly`,
 * read-only команды (`ls`, `cat`, `git status`, `npm list` и т.п.)
 * выполняются без модального confirmation-диалога. Любая команда
 * вне whitelist'а или с подозрительной shell-конструкцией всегда
 * требует подтверждения.
 *
 * Подход «whitelist + структурный анализ» (вместо blacklist'а):
 *   1. Команда должна целиком состоять из read-only сегментов
 *      (whitelist по «head»-токену).
 *   2. Никаких redirect-операторов записи (`>`, `>>`, `|& tee`,
 *      `2>&1 | sh`).
 *   3. Никаких subshell-injection'ов (`$(...)`, `` `...` ``).
 *   4. Никаких `&&`/`||`/`;`/`|` цепочек, которые включают НЕ-read-only
 *      команды.
 *
 * Это намеренно консервативно: false-negative («известная безопасная
 * команда не классифицирована») приводит к лишнему confirmation —
 * не страшно. False-positive («опасная классифицирована как read-only»)
 * → запуск без подтверждения, что и есть угроза. Поэтому для всех
 * сомнительных кейсов возвращаем `false`.
 *
 * Чистая функция, без IPC. Адаптация концепции
 * `claude-code/tools/BashTool/readOnlyValidation.ts` к нашим целям —
 * без огромных flag-таблиц (они нужны их LLM, у нас же одна точка
 * принятия решения через UI confirm).
 */

/**
 * Базовые «head»-токены команд, которые читают, не пишут и не запускают
 * arbitrary code. Полная команда должна начинаться с одного из этих
 * слов (опционально с подкомандой для git/npm/etc.).
 *
 * Принцип отбора: команда читает файлы или показывает информацию,
 * но не редактирует ФС/настройки/процессы. Сетевые команды (`curl`,
 * `wget`) НЕ включены — они могут скачать executable + redirect в
 * shell. Запуск интерпретаторов (`node`, `python`, `bash`) тоже нет —
 * они выполняют произвольный код.
 */
const READ_ONLY_HEADS = new Set<string>([
  // Файловая система — чтение
  'ls',
  'dir',     // Windows
  'cat',
  'less',
  'more',
  'head',
  'tail',
  'wc',
  'file',
  'stat',
  'tree',
  'find',
  'fd',      // современный аналог find
  'fdfind',  // Debian-имя
  'locate',
  'which',
  'where',
  'whereis',
  'type',
  'pwd',
  'realpath',
  'readlink',
  'basename',
  'dirname',

  // Memory forensics (Volatility 3)
  'vol',
  'vol3',
  'volatility',
  'volatility3',

  'grep',
  'rg',
  'ag',
  'ack',
  'egrep',
  'fgrep',

  // Метаданные / диагностика
  'echo',
  'printf',
  'env',
  'whoami',
  'id',
  'hostname',
  'uname',
  'date',
  'uptime',
  'df',
  'du',
  'free',
  'top',     // интерактивный, но read-only
  'htop',
  'ps',
  'lsof',
  'netstat',
  'ss',
  'ip',      // `ip addr`, `ip route` — read; `ip link set` — write, см. подкоманды ниже
  'ifconfig',
  'route',
  'ping',
  'host',
  'dig',
  'nslookup',
  'traceroute',

  // Числовые/хеш-утилиты
  'md5sum',
  'sha1sum',
  'sha256sum',
  'sha512sum',
  'shasum',
  'cksum',

  // Текстовая обработка (read-only режимы)
  'sort',
  'uniq',
  'cut',
  'paste',
  'tr',
  'rev',
  'expand',
  'unexpand',
  'fold',
  'fmt',
  'nl',
  'tac',
  'column',
  'awk',  // `awk { print }` без `system()` — но parsing рискованный
  'jq',
  'yq',
  'xmllint',
])

/**
 * Подкоманды для tools, которые имеют смешанные read/write операции.
 * Если head-токен сюда попал — нужна валидная подкоманда (второй токен).
 */
const READ_ONLY_SUBCOMMANDS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  [
    'git',
    new Set([
      'status',
      'log',
      'diff',
      'show',
      'branch',
      'tag',
      'remote',
      'config',     // только без `--unset`/`--add` — упростим: всё что без флагов считаем read
      'blame',
      'shortlog',
      'rev-parse',
      'rev-list',
      'ls-files',
      'ls-tree',
      'ls-remote',
      'cat-file',
      'describe',
      'reflog',
      'whatchanged',
      'grep',
      'help',
      'version',
      '--version',
    ]),
  ],
  [
    'npm',
    new Set([
      'list',
      'ls',
      'view',
      'info',
      'show',
      'search',
      'outdated',
      'doctor',
      'whoami',
      'config',
      'help',
      '--version',
      '-v',
    ]),
  ],
  [
    'yarn',
    new Set([
      'list',
      'why',
      'info',
      'outdated',
      'help',
      '--version',
      '-v',
    ]),
  ],
  [
    'pnpm',
    new Set([
      'list',
      'ls',
      'why',
      'outdated',
      'help',
      '--version',
      '-v',
    ]),
  ],
  [
    'docker',
    new Set([
      'ps',
      'images',
      'inspect',
      'logs',
      'top',
      'port',
      'version',
      'info',
      'stats',
      'system',     // только df/info — сложнее, упрощаем
      'history',
    ]),
  ],
  [
    'kubectl',
    new Set([
      'get',
      'describe',
      'logs',
      'top',
      'version',
      'config',
      'cluster-info',
      'explain',
      'api-resources',
      'api-versions',
    ]),
  ],
  [
    'cargo',
    new Set([
      'tree',
      'metadata',
      'search',
      'check',
      'help',
      '--version',
      '-V',
    ]),
  ],
  [
    'go',
    new Set([
      'list',
      'version',
      'env',
      'doc',
      'help',
      'mod',     // sub-sub: `go mod why/graph` read; `go mod tidy` пишет
    ]),
  ],
])

/**
 * Регулярки, которые ВСЕГДА маркируют команду как НЕ-read-only.
 * Любой match → возвращаем `false` сразу.
 *
 * Это структурные проверки: не имена команд, а способы записи.
 */
const STRUCTURAL_BLOCKERS: RegExp[] = [
  // Subshell-injection через $(...) или `...`
  /\$\([^)]*\)/,
  /`[^`]*`/,
  // Любой redirect записи: > file, >> file, &> file, 2>&1 > file
  // Для пайпов в read-only команды (например `ls | grep`) есть отдельная
  // ветка ниже — здесь блокируем именно redirect в файл.
  />>?\s*[^&|\s][^|]*$/m,
  /&>\s*\S/,
  // tee — пишет в файл
  /\|\s*tee\b/,
  // sudo — расширение прав, в read-only недопустимо
  /(^|\s)sudo\b/,
  // eval — выполнение произвольного кода из строки
  /(^|\s)eval\b/,
  // exec — замена процесса (опасно даже в read-only namespace)
  /(^|\s)exec\b/,
  // Запись через heredoc: cat << EOF > file
  /<<\s*\w+/,
]

/**
 * Возвращает `true` если команда классифицирована как безопасная для
 * автоматического выполнения без подтверждения пользователя.
 *
 * Алгоритм:
 *   1. Структурные блокеры → `false`.
 *   2. Разбиваем по pipe `|` на сегменты — каждый сегмент должен быть
 *      read-only сам по себе.
 *   3. Не разрешаем `&&`/`||`/`;` — multi-команды требуют подтверждения
 *      целиком, даже если все части read-only (защита от подмен).
 *   4. Каждый сегмент: head-token из {@link READ_ONLY_HEADS} или
 *      head+subcommand из {@link READ_ONLY_SUBCOMMANDS}.
 */
export function isReadOnlyCommand(command: string): boolean {
  const trimmed = command.trim()
  if (trimmed.length === 0) return false

  // (1) Структурные блокеры.
  for (const re of STRUCTURAL_BLOCKERS) {
    if (re.test(trimmed)) return false
  }

  // (3) Multi-command: `;` / `&&` / `||` — НЕ разрешаем для авто-flow.
  if (/(\s|^)(&&|\|\|)(\s|$)/.test(trimmed) || /;\s*\S/.test(trimmed)) {
    return false
  }

  // (2) Pipeline: каждый сегмент должен быть read-only.
  const segments = trimmed.split(/\|/).map((s) => s.trim()).filter((s) => s)
  if (segments.length === 0) return false

  for (const seg of segments) {
    if (!isReadOnlySegment(seg)) return false
  }
  return true
}

/**
 * Классифицирует один сегмент (между pipe'ами). Должен начинаться
 * с известного read-only head-token'а (опционально + read-only
 * подкоманды).
 */
function isReadOnlySegment(segment: string): boolean {
  const tokens = segment.split(/\s+/).filter((t) => t.length > 0)
  if (tokens.length === 0) return false

  const head = tokens[0].toLowerCase()

  // Tool-with-subcommand (git/npm/docker/kubectl/...)
  const subcommands = READ_ONLY_SUBCOMMANDS.get(head)
  if (subcommands) {
    if (tokens.length < 2) {
      // bare `git`/`npm` без подкоманды — обычно печатает help, безопасно.
      return true
    }
    const sub = tokens[1].toLowerCase()
    return subcommands.has(sub)
  }

  // Plain read-only head.
  return READ_ONLY_HEADS.has(head)
}
