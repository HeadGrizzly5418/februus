/**
 * Comment_Label — извлечение «комментария-аннотации» из первой строки
 * bash/sh-команды.
 *
 * Порт `claude-code/tools/BashTool/commentLabel.ts`. Назначение —
 * извлечь намерение модели в человекочитаемом виде, чтобы UI мог
 * показать: «Запустить `npm run lint`?» с подзаголовком «Проверка
 * кода перед коммитом», а не сухую команду.
 *
 * Контракт:
 *  - Если первая строка начинается с `#` (комментарий sh) и НЕ с
 *    `#!` (шебанг), возвращаем текст без префикса `#`.
 *  - Иначе `undefined`.
 *
 * Чистая функция: не мутирует, не дёргает IPC, ничего не импортирует
 * из проекта. Подходит и для main, и для renderer.
 */
export function extractCommandCommentLabel(
  command: string,
): string | undefined {
  const nl = command.indexOf('\n')
  const firstLine = (nl === -1 ? command : command.slice(0, nl)).trim()
  if (!firstLine.startsWith('#') || firstLine.startsWith('#!')) {
    return undefined
  }
  // Убираем все ведущие `#` и пробелы. `# foo` → `foo`, `## foo` → `foo`.
  const stripped = firstLine.replace(/^#+\s*/, '')
  return stripped.length > 0 ? stripped : undefined
}
