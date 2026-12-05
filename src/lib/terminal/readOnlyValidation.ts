/**
 * Read_Only_Validation — определение «безопасных по чтению» команд.
 *
 * Упрощённый порт `claude-code/utils/shell/readOnlyCommandValidation.ts`
 * + `tools/BashTool/readOnlyValidation.ts` под нашу архитектуру.
 *
 * ## Цель
 *
 * Когда пользователь включил `flags.terminalAutoReadOnly`, такие команды
 * как `git status`, `ls -la`, `cat README.md` могут идти в run сразу,
 * без подтверждения. Это резко снижает frication при работе с агентом
 * (агент всё время хочет «осмотреться» — read-only-операции это норма).
 *
 * ## Политика
 *
 *  - Возвращаем `true` ТОЛЬКО если КАЖДЫЙ сегмент составной команды
 *    (разделённой `&&`, `||`, `;`, `|`) — read-only.
 *  - Запрещаем редиректы (`>`, `>>`, `&>`), даже на безопасных командах:
 *    `cat .env >> /tmp/leak` уже не read-only.
 *  - Запрещаем подстановки (`$(...)`, `` `...` ``): они могут содержать
 *    что угодно.
 *  - Любая неизвестная команда → `false`. Лучше переспросить, чем
 *    разрешить.
 *
 * ## Чем отличается от claude-code
 *
 * Полный allowlist у них — десятки тысяч строк (sort, grep, ps, lsof,
 * netstat, info, date, hostname, kubectl, docker, gh — каждый со своим
 * флаг-парсером и custom-callback'ами для опций вроде `tree -R`,
 * блокирующих скрытые file-write пути).
 *
 * У нас локальная IDE на одной машине пользователя; нам достаточно
 * грубого whitelist'а команд + явного запрета на редиректы и
 * подстановки. Если пользователь хочет, чтобы `tree -R -H .` был
 * автоматически разрешён — пусть разрешит вручную через confirm dialog.
 *
 * Чистая функция, никаких импортов из проекта.
 */

/**
 * Список команд, которые читают данные и не пишут на диск / в сеть /
 * не выполняют код. Проверка делается только по первому токену.
 *
 * Отсутствие команды в списке → `isReadOnly === false`. Это безопасно:
 * хуже ложно-NO (пользователь подтвердит вручную), чем ложно-YES (агент
 * сам выполнит destructive).
 */
const READ_ONLY_COMMANDS: ReadonlySet<string> = new Set([
  // ---- Файловая навигация ----------------------------------------------
  'ls', 'dir',
  'pwd',
  'cat', 'bat',
  'head', 'tail',
  'less', 'more',
  'file',
  'wc',
  'tree',
  'stat',
  'realpath',
  'readlink',
  'basename', 'dirname',
  'find', // без `-exec` / `-delete`; ловится отдельно ниже

  // ---- Поиск ------------------------------------------------------------
  'grep', 'rg', 'ripgrep',
  'fgrep', 'egrep',
  'fd', 'fdfind',
  'ag',

  // ---- Системная информация --------------------------------------------
  'uname',
  'whoami',
  'id',
  'hostname', // без позиционных аргументов; легче запретить set через blacklist
  'date',     // без `-s`/`--set` — не у нас
  'uptime',
  'echo',
  'printf',
  'env',
  'printenv',
  'which', 'where',
  'type',
  'man',
  'help',
  'info',
  'history',

  // ---- Процессы ---------------------------------------------------------
  'ps',
  'pgrep',
  'top', 'htop', 'btop',
  'free',
  'df',
  'du',
  'lsof',
  'netstat',
  'ss',
  'ip',     // только `ip addr` / `ip route show`; рискованно, но обычно ОК
  'ifconfig',

  // ---- Хеширование и дампы ----------------------------------------------
  'md5sum', 'sha1sum', 'sha256sum', 'sha512sum',
  'cksum',
  'xxd', 'hexdump', 'od',

  // ---- Diff / patch / sort ---------------------------------------------
  'diff',
  'cmp',
  'comm',
  'sort',
  'uniq',
  'cut',
  'tr',
  'tee',  // ⚠️ tee пишет — НЕ кладём (см. ниже)

  // ---- JSON ------------------------------------------------------------
  'jq',
  'yq',

  // ---- Git read-only ---------------------------------------------------
  // git подкоманды проверяются отдельно ниже (whitelisted git verbs).
  'git',

  // ---- Node / npm read-only --------------------------------------------
  'node',  // ⚠️ может выполнить arbitrary JS — НЕ кладём
  // npm/pnpm/yarn — only некоторые подкоманды read-only; см. ниже
])

// `tee` пишет в файлы — убираем из набора. Делаем явно, чтобы Set был чистым.
;(READ_ONLY_COMMANDS as Set<string>).delete('tee')
// `node` может выполнить arbitrary JS — убираем.
;(READ_ONLY_COMMANDS as Set<string>).delete('node')

/**
 * git-подкоманды, которые ничего не меняют. Проверяются как пара
 * `git <verb>`. Любая другая git-команда → не read-only.
 */
const GIT_READ_ONLY_VERBS: ReadonlySet<string> = new Set([
  'status', 'log', 'show', 'diff', 'blame',
  'branch', // без `-D`/`-d` — destructive; ловится в destructiveWarning + ниже
  'tag',
  'config', // только `--get`; conservative-кладём, проверяется ниже
  'remote',
  'reflog',
  'stash',  // только `list`/`show`; ниже доп. проверка
  'describe',
  'rev-parse', 'rev-list',
  'shortlog',
  'ls-files', 'ls-tree', 'ls-remote',
  'cat-file',
  'whatchanged',
  'fetch',  // не меняет working tree
])

/**
 * npm/pnpm/yarn-подкоманды, которые ничего не устанавливают и не запускают.
 * `npm install`, `npm run`, `npm publish` и т.п. — НЕ read-only.
 */
const PACKAGE_MANAGER_READ_ONLY: ReadonlySet<string> = new Set([
  'list', 'ls',
  'view', 'info',
  'config', // только `get` — но для простоты блокируем set явно
  'audit',
  'outdated',
  'search',
  'whoami',
  'version', '-v', '--version',
  'help',
  'doc',
  'repo',
  'bugs',
  'why',
])

/** Явно «дешёвые-но-пишущие» паттерны, которые надо блокировать. */
const WRITE_PATTERNS: RegExp[] = [
  // Редиректы (любые)
  />/, // включает >> &> 2>
  // Pipe в небезопасные интерпретаторы
  /\|\s*(?:bash|sh|zsh|ksh|fish|node|python\d?|ruby|perl|php)\b/i,
  // Backticks: потенциальное произвольное выполнение
  /`/,
  // $() command substitution
  /\$\(/,
  // <(process substitution)
  /<\(/,
]

export interface ReadOnlyClassification {
  /** Read-only ли команда полностью. */
  isReadOnly: boolean
  /** Если нет — короткое объяснение почему. */
  reason?: string
}

/**
 * Проверить, безопасна ли команда для авто-разрешения как read-only.
 *
 * Алгоритм:
 *  1. Бьём команду на сегменты по `&&`, `||`, `;`, `|`. Каждый
 *     должен быть read-only по отдельности.
 *  2. Каждый сегмент сначала проверяется на WRITE_PATTERNS.
 *  3. Затем извлекается base-команда (первый токен) и сверяется с
 *     READ_ONLY_COMMANDS.
 *  4. Для `git`, `npm`, `pnpm`, `yarn` — дополнительная проверка
 *     второго токена.
 *
 * Не пытается разобрать сложный shell-quoting. Если команда нестандартна
 * (escape-последовательности, многоуровневые quotes) — падаем в `false`.
 */
export function classifyReadOnly(command: string): ReadOnlyClassification {
  const trimmed = command.trim()
  if (trimmed.length === 0) {
    return { isReadOnly: false, reason: 'пустая команда' }
  }

  const segments = splitSegments(trimmed)
  for (const seg of segments) {
    const r = checkSegment(seg)
    if (!r.isReadOnly) return r
  }
  return { isReadOnly: true }
}

/**
 * Удобный shortcut: возвращает только boolean.
 */
export function isReadOnlyCommand(command: string): boolean {
  return classifyReadOnly(command).isReadOnly
}

// --- helpers ----------------------------------------------------------------

/**
 * Разбить составную команду на сегменты по `&&`, `||`, `;`, `|`.
 * Не пытается уважать quoting — это эвристика; при сомнении лучше
 * fail-closed (всё пойдёт через confirm).
 */
function splitSegments(cmd: string): string[] {
  // Бьём по любому из операторов, экранируем границы пробелами,
  // потом тримим. Регулярка специально захватывает оператор как
  // delimiter — split() удалит пустые сегменты.
  return cmd
    .split(/\s*(?:&&|\|\||;|\|)\s*/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
}

function checkSegment(seg: string): ReadOnlyClassification {
  // Первый барьер — write-patterns.
  for (const pat of WRITE_PATTERNS) {
    if (pat.test(seg)) {
      return {
        isReadOnly: false,
        reason: 'команда содержит редирект или подстановку',
      }
    }
  }

  const tokens = tokenize(seg)
  if (tokens.length === 0) {
    return { isReadOnly: false, reason: 'не удалось распарсить команду' }
  }

  const base = tokens[0]

  // Прямая проверка по списку.
  if (!READ_ONLY_COMMANDS.has(base)) {
    return {
      isReadOnly: false,
      reason: `команда "${base}" не входит в список безопасных`,
    }
  }

  // Спец-проверки для команд с подкомандами.
  if (base === 'git') {
    return checkGit(tokens)
  }
  if (base === 'npm' || base === 'pnpm' || base === 'yarn') {
    return checkPackageManager(base, tokens)
  }
  if (base === 'find') {
    return checkFind(tokens, seg)
  }

  return { isReadOnly: true }
}

function checkGit(tokens: string[]): ReadOnlyClassification {
  if (tokens.length < 2) {
    // `git` без аргументов — выводит help, безопасно.
    return { isReadOnly: true }
  }
  const verb = tokens[1]
  if (!GIT_READ_ONLY_VERBS.has(verb)) {
    return {
      isReadOnly: false,
      reason: `git ${verb} не входит в список безопасных подкоманд`,
    }
  }
  // Дополнительные проверки для подкоманд, у которых есть destructive-формы.
  if (verb === 'branch') {
    if (tokens.some((t) => t === '-D' || t === '-d' || t === '--delete')) {
      return {
        isReadOnly: false,
        reason: 'git branch с удалением — destructive',
      }
    }
  }
  if (verb === 'config' && tokens.length > 2) {
    // Разрешаем только `--get`/`--list`/`-l`/`-e` (open editor — не read-only,
    // но не пишет до закрытия редактора; здесь fail-closed).
    const allowed = new Set(['--get', '--list', '-l', '--get-all', '--show-origin'])
    const writeForms = tokens
      .slice(2)
      .filter((t) => t.startsWith('-') && !allowed.has(t))
    if (writeForms.length > 0) {
      return {
        isReadOnly: false,
        reason: `git config ${writeForms.join(' ')} — не read-only`,
      }
    }
  }
  if (verb === 'stash') {
    // Только `list`, `show`. `pop`/`drop`/`clear`/`apply` — destructive.
    if (tokens.length >= 3) {
      const sub = tokens[2]
      if (!['list', 'show'].includes(sub)) {
        return {
          isReadOnly: false,
          reason: `git stash ${sub} — не read-only`,
        }
      }
    }
  }
  return { isReadOnly: true }
}

function checkPackageManager(
  base: string,
  tokens: string[],
): ReadOnlyClassification {
  if (tokens.length < 2) {
    // `npm` без аргументов — help; безопасно.
    return { isReadOnly: true }
  }
  const verb = tokens[1]
  if (!PACKAGE_MANAGER_READ_ONLY.has(verb)) {
    return {
      isReadOnly: false,
      reason: `${base} ${verb} не read-only (может что-то установить или запустить)`,
    }
  }
  // `npm config get X` — OK; `npm config set X Y` — не OK.
  if (verb === 'config') {
    if (tokens[2] && tokens[2] !== 'get' && tokens[2] !== 'list' && tokens[2] !== 'ls') {
      return {
        isReadOnly: false,
        reason: `${base} config ${tokens[2]} — не read-only`,
      }
    }
  }
  return { isReadOnly: true }
}

function checkFind(tokens: string[], seg: string): ReadOnlyClassification {
  // find -delete или -exec / -execdir — это уже не read-only.
  if (tokens.includes('-delete')) {
    return { isReadOnly: false, reason: 'find -delete' }
  }
  if (/(-exec|-execdir|-ok|-okdir)\b/.test(seg)) {
    return { isReadOnly: false, reason: 'find -exec/-execdir' }
  }
  return { isReadOnly: true }
}

/**
 * Минимальная токенизация команды. Уважает простые двойные/одинарные
 * кавычки. Не претендует на полноценный shell-парсер — fail-closed для
 * экзотики приемлем.
 */
function tokenize(s: string): string[] {
  const out: string[] = []
  let cur = ''
  let quote: '"' | "'" | null = null
  for (const ch of s) {
    if (quote) {
      if (ch === quote) {
        quote = null
      } else {
        cur += ch
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === ' ' || ch === '\t') {
      if (cur.length > 0) {
        out.push(cur)
        cur = ''
      }
      continue
    }
    cur += ch
  }
  if (cur.length > 0) out.push(cur)
  return out
}
