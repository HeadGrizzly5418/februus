/**
 * Mention_Scanner — детектит активный `@`-mention в текстарии.
 *
 * Контракт:
 *   - вход: полный текст инпута + позиция каретки (selectionStart);
 *   - выход: либо `null` (нет активного mention под кареткой),
 *            либо `{ start, query, end }` где `start` — индекс символа
 *            `@`, `end` — позиция каретки, `query` — то, что между ними.
 *
 * Правила:
 *   - mention начинается с `@`, окружённого пробелом/началом строки слева;
 *   - токен — любая последовательность не-whitespace, не больше 60 символов;
 *   - mention считается «активным», пока пользователь печатает токен и
 *     каретка стоит внутри/в конце токена;
 *   - после whitespace — mention считается «закрытым» и пикер
 *     закрывается (даже если каретка дальше).
 */

export interface MentionMatch {
  start: number
  end: number
  query: string
}

const MAX_QUERY = 60

export function detectMention(text: string, caret: number): MentionMatch | null {
  if (caret <= 0 || caret > text.length) return null

  // Шаг назад от каретки до `@`. По пути проверяем что не встретился
  // whitespace/перевод строки — это ограничивает токен.
  let i = caret
  while (i > 0) {
    const ch = text[i - 1]!
    if (ch === '@') {
      const start = i - 1
      // `@` должен начинаться либо с начала строки, либо с whitespace.
      const left = start - 1
      if (left >= 0) {
        const prev = text[left]!
        if (prev !== ' ' && prev !== '\t' && prev !== '\n') return null
      }
      const query = text.slice(start + 1, caret)
      if (query.length > MAX_QUERY) return null
      // Любой whitespace в query ломает mention.
      if (/[\s]/.test(query)) return null
      return { start, end: caret, query }
    }
    if (ch === ' ' || ch === '\t' || ch === '\n') return null
    i -= 1
  }
  return null
}

/**
 * Заменить активный mention на готовый токен (например `@src/app.ts `).
 * Возвращает новый текст и новую позицию каретки.
 */
export function replaceMention(
  text: string,
  match: MentionMatch,
  replacement: string,
): { text: string; caret: number } {
  const before = text.slice(0, match.start)
  const after = text.slice(match.end)
  const head = `${before}${replacement}`
  return { text: `${head}${after}`, caret: head.length }
}
