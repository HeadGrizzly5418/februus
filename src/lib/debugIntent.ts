/**
 * looksLikeDebugRequest — определяет, сообщает ли пользователь об ошибке
 * или просит починить что-то. Используется agent loop для активации
 * «режима отладки», в котором запрещён <finish> без хотя бы одного
 * <edit>/<create> и tasks.md перестаёт диктовать «всё готово».
 *
 * Должна быть консервативной (false negatives лучше false positives) —
 * иначе обычные просьбы попадут в strict-mode и agent будет дёргать
 * лишний <read>. Поэтому матчим только на ОЧЕВИДНЫЕ сигналы.
 *
 * Источник истины: README/UX — «Если пользователь пишет “там ошибка”,
 * agent должен СНАЧАЛА посмотреть код, потом фиксить, потом <finish>».
 */
export function looksLikeDebugRequest(userText: string): boolean {
  if (!userText) return false
  const s = userText.toLowerCase()
  // Русские триггеры. ВАЖНО: `\b` в JS regex работает только с ASCII-буквами
  // (A-Z, a-z, 0-9, _). Между пробелом и кириллицей граница не считается,
  // поэтому `\bошибк/` не матчит «там ошибка». Используем (?:^|\W) /
  // (?=\W|$) на руссаких паттернах.
  const ruPatterns: RegExp[] = [
    /(?:^|\W)ошибк/,        // ошибка, ошибки, ошибку
    /(?:^|\W)баг(?=\W|$)/,
    /(?:^|\W)не\s+работает(?=\W|$)/,
    /(?:^|\W)не\s+запускается(?=\W|$)/,
    /(?:^|\W)не\s+открывается(?=\W|$)/,
    /(?:^|\W)почини(?=\W|$)/,
    /(?:^|\W)исправь(?=\W|$)/,
    /(?:^|\W)поправь(?=\W|$)/,
    /(?:^|\W)сломалось(?=\W|$)/,
    /(?:^|\W)сломан/,
    /(?:^|\W)проблем/,      // проблема, проблемы, проблему
    /(?:^|\W)крашит/,       // крашится, крашит
    /(?:^|\W)падает(?=\W|$)/,
    /(?:^|\W)вылетает(?=\W|$)/,
    /(?:^|\W)вылез/,
    /(?:^|\W)не\s+пашет(?=\W|$)/,
    /(?:^|\W)выдаёт\s+(?:ошибку|warn)/,
    /(?:^|\W)выдает\s+(?:ошибку|warn)/,
  ]
  // Английские триггеры.
  const enPatterns: RegExp[] = [
    /\berror\b/,
    /\bbug\b/,
    /\bbroken\b/,
    /\bnot\s+working\b/,
    /\bdoesn[`'’]t\s+work\b/,
    /\bdon[`'’]t\s+work\b/,
    /\bcrash/,
    /\bfix\s+(this|it|the)\b/,
    /\btraceback\b/,
    /\bexception\b/,
    /\bundefined\s+is\s+not\b/,
    /\bcannot\s+read\s+propert/,
    /\bsyntax\s*error\b/,
    /\btypeerror\b/,
    /\breferenceerror\b/,
  ]
  // Сильные «universal» сигналы — стек-трейсы и шаблоны логов.
  const universalPatterns: RegExp[] = [
    /\s+at\s+[\w<>$.]+\s*\(/, // JS stack frame
    /file\s+["']?[^"']+["']?,?\s+line\s+\d+/i, // python traceback
    /^\s*\w+error:/im, // ValueError:, TypeError:
    /\bstatus\s*:?\s*5\d\d\b/, // status 500, status: 503
  ]
  return (
    ruPatterns.some((re) => re.test(s)) ||
    enPatterns.some((re) => re.test(s)) ||
    universalPatterns.some((re) => re.test(userText))
  )
}
