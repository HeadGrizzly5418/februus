/**
 * Memory_Section_Assembler — leaf-модуль сборки секции `[Память]` для
 * системного промпта.
 *
 * Содержит {@link MEMORY_FILE_ORDER} (REQ 3.1: user → project → notes) и
 * чистую функцию {@link assembleMemorySection}, которая берёт три contents
 * и собирает блок:
 *
 * ```text
 * [Память]
 *
 * ## user.md
 * <user content>
 *
 * ## project.md
 * <project content>
 *
 * ## notes.md
 * <notes content>
 * ```
 *
 * Если все три contents пусты — возвращает пустую строку (REQ 3.2).
 *
 * Leaf-модуль: никаких импортов из проекта (REQ 21.1).
 */

/** Идентификатор одного из трёх Memory_File. */
export type MemoryFile = 'user' | 'project' | 'notes'

/**
 * Порядок секций внутри блока `[Память]` (REQ 3.1). Тип `readonly` —
 * чтобы случайные мутации в потребителях ловились компилятором.
 */
export const MEMORY_FILE_ORDER: readonly MemoryFile[] = [
  'user',
  'project',
  'notes',
]

/** Содержимое трёх Memory_File: текст каждого `*.md` как есть. */
export interface MemoryFiles {
  user: string
  project: string
  notes: string
}

/**
 * Собирает блок `[Память]` из трёх contents.
 *
 *  - Подсекции идут в порядке {@link MEMORY_FILE_ORDER} (REQ 3.1).
 *  - Если все три contents пусты — возвращает пустую строку (REQ 3.2).
 *    Пустыми считаем строки, у которых `.trim() === ''` — пробелы и
 *    переводы строк не должны рендерить лишний `[Память]`.
 *  - Контенты сохраняются verbatim; обрамляющий `\n\n` добавляется только
 *    как разделитель между подсекциями.
 *
 * Чистая функция: не мутирует `files` и не трогает module-level state.
 */
export function assembleMemorySection(files: MemoryFiles): string {
  const sections: string[] = []
  for (const name of MEMORY_FILE_ORDER) {
    const content = files[name]
    if (content.trim() === '') continue
    sections.push(`## ${name}.md\n${content}`)
  }
  if (sections.length === 0) return ''
  return `[Память]\n\n${sections.join('\n\n')}`
}
