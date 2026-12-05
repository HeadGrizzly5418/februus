/**
 * Memory_Age helpers — staleness/freshness для Memory_File.
 *
 * Порт из `claude-code/memdir/memoryAge.ts`. Назначение — давать LLM
 * читаемый «возраст» памяти в виде «3 дня назад» вместо ISO-таймстампа.
 * Модели плохо считают арифметику дат, но «47 дней назад» сразу
 * триггерит у них рассуждение о потенциальной устарелости.
 *
 * Чистый leaf-модуль: ни IPC, ни fs, никаких импортов из проекта.
 *
 * ## Почему это полезно нам
 *
 * Сейчас наш `[Память]` блок в системном промпте подаётся «как есть» —
 * без указания, какого числа эти заметки появились. Когда пользователь
 * правит код, а в `notes.md` лежит `note.bug-fix-2025-08`, модель может
 * процитировать устаревший факт как актуальный. Эти helpers позволяют
 * на уровне `memorySection` дописывать к подсекциям короткий маркер
 * «обновлено 47 дней назад» и общий caveat, чтобы модель сама решала,
 * верить памяти или перечитать код.
 *
 * Интеграция аддитивная — функции пока никем не вызываются. Включается
 * по флагу из store/Settings (`flags.memoryFreshness`), когда мы захотим
 * фактически вшить freshness в Memory_Section.
 */

const MS_PER_DAY = 86_400_000

/**
 * Дни с момента `mtimeMs` до сейчас. Floor-rounded — 0 для сегодня,
 * 1 для вчера, 2+ для старше. Отрицательный ввод (часы пользователя
 * убежали вперёд, clock skew между фс и временем) → 0.
 */
export function memoryAgeDays(mtimeMs: number, now: number = Date.now()): number {
  return Math.max(0, Math.floor((now - mtimeMs) / MS_PER_DAY))
}

/**
 * Человеко-читаемый возраст памяти на русском.
 *
 *   - 0 дней     → «сегодня»
 *   - 1 день     → «вчера»
 *   - 2..4 дня   → «N дня назад»
 *   - 5..20      → «N дней назад»
 *   - 21..       → правильное склонение по последней цифре
 *
 * Используем русские правила склонения: 1, 21, 31 — день; 2-4, 22-24 —
 * дня; 5-20, 25-30 — дней. Это не «localization», а ровно то, что
 * увидит модель в системном промпте.
 */
export function memoryAge(mtimeMs: number, now: number = Date.now()): string {
  const d = memoryAgeDays(mtimeMs, now)
  if (d === 0) return 'сегодня'
  if (d === 1) return 'вчера'
  return `${d} ${pluralizeRuDay(d)} назад`
}

/**
 * Plain-text caveat для записи старше 1 дня. Возвращает '' для свежей
 * записи (сегодня/вчера) — там предупреждение лишний шум.
 *
 * Обоснование (порт комментария из claude-code): пользователь
 * жалуется, что LLM цитирует устаревшие факты с file:line-ссылками
 * как авторитетные. Маркер «47 дней назад» со словесным caveat'ом
 * заметно снижает такие галлюцинации.
 */
export function memoryFreshnessText(
  mtimeMs: number,
  now: number = Date.now(),
): string {
  const d = memoryAgeDays(mtimeMs, now)
  if (d <= 1) return ''
  return (
    `Эта запись возрастом ${d} ${pluralizeRuDay(d)}. ` +
    `Память — это снимок прошлого, не живое состояние: ` +
    `утверждения о коде или ссылки file:line могут устареть. ` +
    `Перечитай актуальный файл, если собираешься опираться на эти данные.`
  )
}

/**
 * То же что `memoryFreshnessText`, но обёрнуто в `<system-reminder>` —
 * формат, который наши промпты используют для скрытых системных
 * напоминаний без видимости пользователю в чате.
 */
export function memoryFreshnessNote(
  mtimeMs: number,
  now: number = Date.now(),
): string {
  const text = memoryFreshnessText(mtimeMs, now)
  if (!text) return ''
  return `<system-reminder>${text}</system-reminder>\n`
}

/**
 * Возвращает правильное склонение слова «день» для числа `n` по
 * русской грамматике. Используется только в `memoryAge` /
 * `memoryFreshnessText`; не публикуется наружу — без необходимости.
 *
 *   1 день; 2-4 дня; 5-20 дней; 21 день; 22-24 дня; 25 дней; 31 день.
 */
function pluralizeRuDay(n: number): string {
  const abs = Math.abs(n) % 100
  const lastTwo = abs
  const last = abs % 10
  if (lastTwo >= 11 && lastTwo <= 14) return 'дней'
  if (last === 1) return 'день'
  if (last >= 2 && last <= 4) return 'дня'
  return 'дней'
}
