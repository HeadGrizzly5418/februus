/**
 * Command_Injector — перенос ECC-команды из user message в system prompt.
 *
 * Проблема: при `/plan args` шаблон подставляется в user message, что
 * конфликтует с tool-hints в system prompt. Решение: шаблон команды
 * инжектируется как отдельная секция `[ACTIVE COMMAND]` в system prompt,
 * а в user message остаётся только краткое описание задачи.
 */

export interface ActiveCommand {
  /** Имя команды (после `/`), напр. `plan`, `code-review`. */
  name: string
  /** Подставленное в шаблон тело (аргументы уже подставлены). */
  template: string
}

/**
 * Собирает секцию `[ACTIVE COMMAND]` для system prompt.
 *
 * Возвращает `''` если `activeCommand === null`.
 */
export function buildCommandSection(activeCommand: ActiveCommand | null): string {
  if (!activeCommand) return ''
  const { name, template } = activeCommand
  if (!template.trim()) return ''

  return (
    `[ACTIVE COMMAND: /${name}]\n` +
    `Выполни эту команду. Вот полное описание задачи:\n\n` +
    `${template.trim()}\n\n` +
    // Шаблоны команд написаны на английском. Без явного указания слабые/локальные
    // модели начинают отвечать по-английски. Язык ответа всегда = язык
    // пользователя (см. его сообщение), даже если инструкция выше на английском.
    `[ЯЗЫК ОТВЕТА] Инструкции команды выше — на английском, но это лишь описание задачи. ` +
    `Отвечай на языке пользователя (как в его последнем сообщении). ` +
    `Reply in the user's language, not necessarily English.`
  )
}
