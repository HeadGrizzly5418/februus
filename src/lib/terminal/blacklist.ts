/**
 * Blacklist patterns для Terminal_Bridge.
 *
 * Requirements 2.9
 *
 * Блокирует опасные команды: удаление системных директорий, форматирование,
 * изменение прав root, сетевые атаки и т.п.
 */

/**
 * Список паттернов команд, которые всегда блокируются.
 * Каждый паттерн проверяется против полной строки команды (case-insensitive).
 */
export const DEFAULT_BLACKLIST: RegExp[] = [
  // Удаление системных директорий
  /rm\s+-rf?\s+\/(?:\s|$)/i,
  /rm\s+-rf?\s+~(?:\s|$)/i,
  /rm\s+--no-preserve-root/i,
  /rmdir\s+\/s\s+\/q\s+[a-z]:\\/i,

  // Форматирование дисков
  /mkfs\b/i,
  /format\s+[a-z]:/i,
  /dd\s+.*of=\/dev\/(sd|hd|nvme|vd)/i,

  // Опасные операции с правами
  /chmod\s+-R\s+777\s+\//i,
  /chown\s+-R\s+.*\s+\//i,

  // Shutdown / reboot
  /\b(shutdown|reboot|halt|poweroff)\b/i,

  // Fork bomb
  /:\(\)\s*\{.*:\|:&\s*\}/,

  // Запись в /dev/sda и подобные
  />\s*\/dev\/(sd|hd|nvme|vd|zero|null\b.*>)/i,

  // curl/wget с pipe в sh/bash (code execution from network)
  /(?:curl|wget)\s+.*\|\s*(?:ba)?sh/i,
  /(?:curl|wget)\s+.*\|\s*sudo/i,

  // Изменение /etc/passwd, /etc/shadow
  /(?:echo|printf|tee)\s+.*>+\s*\/etc\/(passwd|shadow|sudoers)/i,

  // sudo rm -rf /
  /sudo\s+rm\s+-rf?\s+\//i,
]

/**
 * Проверяет, соответствует ли команда хотя бы одному паттерну из blacklist.
 *
 * @param cmd  Полная строка команды.
 * @returns    `true` если команда заблокирована.
 */
export function matchesBlacklist(cmd: string, blacklist: RegExp[] = DEFAULT_BLACKLIST): boolean {
  return blacklist.some((pattern) => pattern.test(cmd))
}
