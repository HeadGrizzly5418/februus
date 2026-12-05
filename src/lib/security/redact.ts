/**
 * Redact-фильтр для Audit_Log и других мест, где могут случайно
 * просочиться секреты (API-ключи, токены и т. п.).
 *
 * Чистая функция без IO: одинаково работает в main и renderer
 * (см. design.md §9.2, Requirements 9.2). В Audit_Log writer'е
 * (см. задачу 2.8) используется со списком ключей из secrets-store.
 *
 * Контракт (см. spec task 2.4 / Property 34):
 *   - Pure function. Без IO, без глобального состояния.
 *   - Вход: `s` и `knownKeys` — литеральные значения секретов (НЕ имена
 *     полей). При пустом `knownKeys` или `s` функция возвращает `s` как
 *     есть.
 *   - Пустые строки в `knownKeys` пропускаются (они не совпадают ни с
 *     чем — иначе мы бы вставили `[redacted]` между каждым символом).
 *   - Замена non-overlapping (greedy left-to-right scan): на каждой
 *     позиции `i` выбирается ключ, начинающийся с `s[i..]`. При
 *     наличии нескольких совпадений побеждает самый длинный
 *     (longest-match-wins) — так подстрока более длинного секрета не
 *     «съедает» его раньше. Поэтому ключи отсортированы по убыванию
 *     длины перед сканом.
 *   - Каждое успешное совпадение заменяется на литерал `"[redacted]"`,
 *     курсор сдвигается на длину совпадения.
 *   - Совпадения сравниваются как обычные подстроки (без regex), что
 *     избавляет от необходимости экранировать regex-специальные
 *     символы в ключах: `.`, `*`, `+`, `(`, `)`, `[`, `]`, `\` и т. п.
 *     рассматриваются как обычные символы.
 */

const REDACTED_MARKER = '[redacted]'

export function redactSecrets(s: string, knownKeys: readonly string[]): string {
  if (s.length === 0) return s
  if (knownKeys.length === 0) return s

  // 1. Отфильтровать пустые/не-строковые ключи и дедуплицировать. Set
  //    сохраняет порядок вставки, но он нам не важен — дальше ключи
  //    всё равно сортируются по длине.
  const unique = new Set<string>()
  for (const k of knownKeys) {
    if (typeof k !== 'string') continue
    if (k.length === 0) continue
    unique.add(k)
  }
  if (unique.size === 0) return s

  // 2. Отсортировать по длине DESCENDING. Это гарантирует, что более
  //    длинный секрет «выигрывает» у своего префикса/подстроки на
  //    одной позиции (например, при keys = ['secretFOO', 'secret'] мы
  //    редактируем `secretFOO` целиком, а не оставляем хвост `FOO`).
  const keys = Array.from(unique).sort((a, b) => b.length - a.length)

  // 3. Greedy left-to-right scan. На каждой позиции `i` ищем первый
  //    (а значит, самый длинный) совпадающий ключ. Если нашли — эмитим
  //    маркер и сдвигаемся на длину ключа; иначе — копируем один
  //    символ исходной строки. Это даёт non-overlapping замену по
  //    построению: после редакта позиция переходит за конец
  //    совпадения.
  //
  //    Идемпотентность (Property 34c): чтобы повторный вызов не
  //    «съедал» куски ранее вставленного `[redacted]` (например, если
  //    один из ключей сам короткий: `key="t"`, после первого прохода
  //    в выводе появляется буква `t` внутри `[redacted]`), мы при
  //    встрече подстроки, начинающейся с `[redacted]`, копируем её
  //    как есть и пропускаем за конец маркера.
  const n = s.length
  let out = ''
  let i = 0
  while (i < n) {
    // Skip over already-emitted [redacted] marker to keep redact idempotent.
    if (s.startsWith(REDACTED_MARKER, i)) {
      out += REDACTED_MARKER
      i += REDACTED_MARKER.length
      continue
    }
    let matchedLen = 0
    for (const key of keys) {
      const kl = key.length
      if (kl > n - i) continue
      if (s.startsWith(key, i)) {
        matchedLen = kl
        break
      }
    }
    if (matchedLen > 0) {
      out += REDACTED_MARKER
      i += matchedLen
    } else {
      out += s[i]
      i += 1
    }
  }
  return out
}
