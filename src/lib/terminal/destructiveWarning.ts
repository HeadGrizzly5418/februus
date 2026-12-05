/**
 * Destructive_Warning — детектор «потенциально разрушительных» команд.
 *
 * Порт `claude-code/tools/BashTool/destructiveCommandWarning.ts`. Эта
 * функция ИНФОРМАЦИОННАЯ — она НЕ блокирует выполнение, а только
 * подсказывает UI текст предупреждения для confirmation-dialog'а.
 *
 * Не путать с {@link matchesBlacklist}: blacklist жёстко блокирует;
 * этот модуль маркирует «осторожнее, это пишет/удаляет данные».
 *
 * Чистая функция, никакого IPC. Покрытие: git-разрушители (reset --hard,
 * push --force, branch -D, clean -f без -n, checkout/restore .),
 * `rm -rf/-f/-r`, SQL DROP/TRUNCATE/DELETE FROM, kubectl delete,
 * terraform destroy.
 */

interface DestructivePattern {
  /** Регулярка по тексту команды. */
  pattern: RegExp
  /** Текст предупреждения для пользователя (русский). */
  warning: string
}

const DESTRUCTIVE_PATTERNS: DestructivePattern[] = [
  // ---- Git: потеря данных / необратимое переписывание истории ---------------
  {
    pattern: /\bgit\s+reset\s+--hard\b/,
    warning: 'Может потерять незакоммиченные изменения',
  },
  {
    pattern:
      /\bgit\s+push\b[^;&|\n]*[ \t](--force|--force-with-lease|-f)\b/,
    warning: 'Может перезаписать удалённую историю (force push)',
  },
  {
    // git clean -f / -df / -fd, но НЕ когда есть -n / --dry-run
    pattern:
      /\bgit\s+clean\b(?![^;&|\n]*(?:-[a-zA-Z]*n|--dry-run))[^;&|\n]*-[a-zA-Z]*f/,
    warning: 'Может насовсем удалить untracked-файлы',
  },
  {
    pattern: /\bgit\s+checkout\s+(--\s+)?\.[ \t]*($|[;&|\n])/,
    warning: 'Может откатить все правки в working tree',
  },
  {
    pattern: /\bgit\s+restore\s+(--\s+)?\.[ \t]*($|[;&|\n])/,
    warning: 'Может откатить все правки в working tree',
  },
  {
    pattern: /\bgit\s+stash[ \t]+(drop|clear)\b/,
    warning: 'Может насовсем удалить stash-записи',
  },
  {
    pattern:
      /\bgit\s+branch\s+(-D[ \t]|--delete\s+--force|--force\s+--delete)\b/,
    warning: 'Может принудительно удалить ветку (включая несмёрженные)',
  },

  // ---- Git: пропуск safety-хуков -------------------------------------------
  {
    pattern: /\bgit\s+(commit|push|merge)\b[^;&|\n]*--no-verify\b/,
    warning: 'Пропускает pre-commit/pre-push hooks',
  },
  {
    pattern: /\bgit\s+commit\b[^;&|\n]*--amend\b/,
    warning: 'Перезаписывает последний коммит',
  },

  // ---- Удаление файлов (опасные пути уже ловятся blacklist'ом) -------------
  {
    pattern:
      /(^|[;&|\n]\s*)rm\s+-[a-zA-Z]*[rR][a-zA-Z]*f|(^|[;&|\n]\s*)rm\s+-[a-zA-Z]*f[a-zA-Z]*[rR]/,
    warning: 'Рекурсивное принудительное удаление (rm -rf)',
  },
  {
    pattern: /(^|[;&|\n]\s*)rm\s+-[a-zA-Z]*[rR]/,
    warning: 'Рекурсивное удаление файлов',
  },
  {
    pattern: /(^|[;&|\n]\s*)rm\s+-[a-zA-Z]*f/,
    warning: 'Принудительное удаление файлов',
  },

  // ---- Базы данных --------------------------------------------------------
  {
    pattern: /\b(DROP|TRUNCATE)\s+(TABLE|DATABASE|SCHEMA)\b/i,
    warning: 'Может удалить таблицу/БД (DROP/TRUNCATE)',
  },
  {
    // DELETE FROM <table>; — без WHERE-условия
    pattern: /\bDELETE\s+FROM\s+\w+[ \t]*(;|"|'|\n|$)/i,
    warning: 'DELETE FROM без WHERE — удалит все строки',
  },

  // ---- Инфраструктура ------------------------------------------------------
  {
    pattern: /\bkubectl\s+delete\b/,
    warning: 'Удаление Kubernetes-ресурсов',
  },
  {
    pattern: /\bterraform\s+destroy\b/,
    warning: 'Удаление Terraform-инфраструктуры',
  },
]

/**
 * Проверить, попадает ли команда под один из destructive-шаблонов.
 *
 * @returns Текст предупреждения (на русском) для UI, либо `null` если
 *          ничего опасного не обнаружено.
 */
export function getDestructiveWarning(command: string): string | null {
  for (const { pattern, warning } of DESTRUCTIVE_PATTERNS) {
    if (pattern.test(command)) return warning
  }
  return null
}

/**
 * Список (не множественный матч): возвращает все matched-предупреждения
 * для команды. UI может показать список, если их несколько.
 */
export function getAllDestructiveWarnings(command: string): string[] {
  const out: string[] = []
  for (const { pattern, warning } of DESTRUCTIVE_PATTERNS) {
    if (pattern.test(command) && !out.includes(warning)) {
      out.push(warning)
    }
  }
  return out
}
