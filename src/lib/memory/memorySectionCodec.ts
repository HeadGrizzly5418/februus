/**
 * Memory_Section_Codec — leaf-модуль кодирования Memory_File.
 *
 * Реализует требования Req 1.1–1.7 раздела «Memory_Section_Codec» из
 * design.md: чистая пара функций `serializeMemory` / `parseMemory` с
 * roundtrip-свойством для произвольного `MemoryEntries`, чьи ключи
 * валидны (см. {@link MEMORY_KEY_REGEX}) и чьи значения не содержат
 * подстроку `\n## ` (зарезервированный делимитер секций).
 *
 * Контракт:
 *  - `serializeMemory(entries)` для каждой записи генерирует секцию
 *    `## <key>\n\n<content>\n\n`. Порядок секций — порядок итерации
 *    Map (insertion order).
 *  - `parseMemory(text)` ищет level-2 markdown headings вида `## <key>`
 *    в начале строки. Невалидные ключи пропускает молча (REQ 1.4),
 *    при дубликатах оставляет последнюю секцию (REQ 1.5), сохраняет
 *    содержимое verbatim (REQ 1.6).
 *  - Обе функции — pure: не мутируют входы и не используют module-level
 *    state (REQ 1.7).
 *
 * Leaf-модуль: никаких импортов из проекта (REQ 21.1).
 */

/** Memory_Key — регулярное выражение из § Glossary requirements.md. */
export const MEMORY_KEY_REGEX: RegExp =
  /^[a-z][a-z0-9_]*(\.[a-z0-9_]+){0,3}$/

/**
 * Brand-тип для строкового идентификатора записи Memory_File.
 * Получить значение этого типа можно только через {@link asMemoryKey}
 * (бросает при невалидном входе) или {@link isMemoryKey} (type guard).
 */
export type MemoryKey = string & { readonly __brand: 'MemoryKey' }

/** Записи одного Memory_File: ключ → markdown-содержимое секции. */
export type MemoryEntries = Map<MemoryKey, string>

/** Type guard: проверяет соответствие строки регулярке Memory_Key. */
export function isMemoryKey(s: string): s is MemoryKey {
  return MEMORY_KEY_REGEX.test(s)
}

/**
 * Возвращает {@link MemoryKey} или бросает `Error`, если строка не
 * матчит {@link MEMORY_KEY_REGEX}.
 */
export function asMemoryKey(s: string): MemoryKey {
  if (!isMemoryKey(s)) {
    throw new Error(`Invalid Memory_Key: ${JSON.stringify(s)}`)
  }
  return s
}

/**
 * Сериализует {@link MemoryEntries} в markdown-документ. Каждая запись
 * становится секцией `## <key>\n\n<content>\n\n`. Порядок секций —
 * insertion order Map (итерация Map стабильна по спецификации ES).
 *
 * Чистая функция: не мутирует `entries`.
 */
export function serializeMemory(entries: MemoryEntries): string {
  let out = ''
  for (const [key, content] of entries) {
    out += `## ${key}\n\n${content}\n\n`
  }
  return out
}

/**
 * Парсит markdown-документ, восстанавливая {@link MemoryEntries}.
 *
 *  - Распознаёт только level-2 headings (`## <key>` в начале строки).
 *    `### …`, `# …`, inline `## …` внутри текста — игнорируются.
 *  - Если ключ не соответствует {@link MEMORY_KEY_REGEX}, секция
 *    пропускается молча (REQ 1.4).
 *  - При дубликатах ключей оставляется последняя секция (REQ 1.5):
 *    Map.set с тем же ключом обновляет значение, не меняя позицию
 *    в порядке итерации.
 *  - Содержимое сохраняется verbatim, включая внутренние пустые
 *    строки и trailing whitespace, если оно не пересекается с
 *    делимитером `\n\n## ` (REQ 1.6).
 *
 * Чистая функция: не мутирует входную строку и module-level state.
 */
export function parseMemory(text: string): MemoryEntries {
  const result: MemoryEntries = new Map()

  // String.split с capturing group вставляет захваченные ключи между
  // частями. Для текста "## a\n\nX\n\n## b\n\nY\n\n" получаем массив
  // ["", "a", "\n\nX\n\n", "b", "\n\nY\n\n"].
  // parts[0] — текст до первой секции (выбрасывается).
  const parts = text.split(/^## (.+)$/m)

  for (let i = 1; i + 1 < parts.length; i += 2) {
    const rawKey = parts[i]
    const rawBody = parts[i + 1]

    if (!isMemoryKey(rawKey)) continue

    let body = rawBody
    // Format prepends `\n\n` после `## <key>`: один `\n` завершает
    // строку с заголовком, второй `\n` — пустая строка перед content.
    if (body.startsWith('\n\n')) body = body.slice(2)
    // Format appends `\n\n` после content (отделяет следующую секцию
    // или закрывает документ). Строго один `\n\n` принадлежит формату;
    // дополнительные newlines внутри `body` — часть value (REQ 1.6).
    if (body.endsWith('\n\n')) body = body.slice(0, -2)

    result.set(rawKey, body)
  }

  return result
}
