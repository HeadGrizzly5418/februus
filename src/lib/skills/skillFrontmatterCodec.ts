/**
 * Skill_Frontmatter_Codec — leaf-модуль кодирования Skill-файла.
 *
 * Реализует требования REQ 7.1–7.6 раздела «Skill_Frontmatter_Codec»
 * из design.md: чистая пара функций `serializeSkill` / `parseSkill` с
 * roundtrip-свойством для произвольного валидного `SkillFrontmatter` и
 * любого `body: string`.
 *
 * Контракт:
 *  - `serializeSkill(meta, body)` генерирует строку формата
 *    `---\n<yaml>\n---\n\n<body>` с фиксированным порядком полей
 *    (`name`, `category`, `tags`, `description`, `when`); поля `tags` и
 *    `when` — inline (flow) arrays (REQ 7.4).
 *  - `parseSkill(text)` извлекает frontmatter, парсит YAML через
 *    `js-yaml`, валидирует наличие всех 5 полей (REQ 7.5). При ошибках
 *    бросает {@link SkillParseError} с правильным `code` и (если
 *    применимо) `field`.
 *  - Body сохраняется verbatim — ни один whitespace не обрезается
 *    кроме одного `\n\n`, который принадлежит формату (между закрывающим
 *    `---` и началом body).
 *  - Обе функции — pure: не мутируют входы и не используют module-level
 *    state (REQ 7.6).
 *
 * Документированный контракт codec-а: элементы массивов `tags` и `when`
 * не должны содержать незакрытых квадратных скобок — это ломает inline
 * YAML и не покрывается roundtrip-property (см. design.md § P3).
 *
 * Leaf-модуль: единственный внешний импорт — `js-yaml` (REQ 21.1).
 */

import yaml from 'js-yaml'

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

/**
 * Frontmatter одного skill-файла. Поля упорядочены в том же порядке,
 * в котором {@link serializeSkill} их выводит (REQ 7.4).
 */
export interface SkillFrontmatter {
  name: string
  category: string
  tags: string[]
  description: string
  when: string[]
}

/**
 * In-memory представление одного распарсенного skill-файла.
 */
export interface Skill {
  meta: SkillFrontmatter
  body: string
  /** Полный путь файла для логов и UI (resolved skill file). */
  path?: string
}

/** Класс ошибок, бросаемых {@link parseSkill}. */
export type SkillParseErrorCode =
  | 'no_frontmatter'
  | 'missing_field'
  | 'invalid_yaml'

export class SkillParseError extends Error {
  readonly code: SkillParseErrorCode
  readonly field?: keyof SkillFrontmatter
  constructor(
    code: SkillParseErrorCode,
    message: string,
    field?: keyof SkillFrontmatter,
  ) {
    super(message)
    this.name = 'SkillParseError'
    this.code = code
    this.field = field
  }
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/** Обязательные ключи frontmatter в порядке вывода (REQ 7.4). */
const REQUIRED_FIELDS: readonly (keyof SkillFrontmatter)[] = [
  'name',
  'category',
  'tags',
  'description',
  'when',
] as const

/**
 * Экранирует элемент inline-массива (`tags`, `when`).
 *
 * Стратегия — два уровня:
 *  1. **Cheap heuristic** (fast-path): если строка содержит
 *     YAML-flow-significant chars, переводы строк, ведущий/висящий
 *     whitespace или начинается со специальных YAML-индикаторов —
 *     сразу JSON-quote.
 *  2. **Roundtrip-страховка** (REQ 7.3): для строк, прошедших heuristic,
 *     дополнительно прогоняется `yaml.load("[" + plainForm + "]")[0]` и
 *     результат сверяется с исходником через `===`. Это ловит
 *     YAML-неоднозначные plain scalars (числа `0`, `3.14`, `0x10`,
 *     `1e5`; булевы `true`/`yes`/`on`; `null`/`~`/пустая строка), у
 *     которых js-yaml меняет тип. При расхождении — JSON-quote.
 *
 * `JSON.stringify` даёт корректный YAML double-quoted scalar
 * (escape-последовательности совместимы).
 */
function escapeArrayItem(s: string): string {
  if (s.length === 0) return '""'
  if (/[#:,\[\]\{\}'"]/.test(s)) return JSON.stringify(s)
  if (/[\n\r\t]/.test(s)) return JSON.stringify(s)
  if (/^\s|\s$/.test(s)) return JSON.stringify(s)
  if (/^[-?@`%&*!|>]/.test(s)) return JSON.stringify(s)
  // Roundtrip-страховка: убедиться, что js-yaml вернёт ровно тот же
  // string, а не number/boolean/null. В flow-context (внутри `[ ... ]`)
  // YAML парсит элементы иначе, чем block-scalars, поэтому проверяем
  // именно через `[<item>]`.
  try {
    const roundtripped = yaml.load(`[${s}]`)
    if (
      Array.isArray(roundtripped) &&
      roundtripped.length === 1 &&
      roundtripped[0] === s
    ) {
      return s
    }
  } catch {
    // если js-yaml не смог распарсить — fallthrough к JSON-quote.
  }
  return JSON.stringify(s)
}

/**
 * Экранирует block-scalar (`name`, `category`, `description`).
 *
 * Стратегия аналогична {@link escapeArrayItem}: cheap heuristic +
 * roundtrip-страховка через `yaml.load(plainForm) === s`. В block-context
 * (после `name:` / `category:` / `description:`) проверка делается на
 * самом scalar-е без обёрток. Это закрывает классы:
 *  - YAML-неоднозначные plain scalars (числа, булевы, null, пустая
 *    строка), которые js-yaml типизирует не как string;
 *  - leading dash (`- ` — sequence marker в block-context) уже отсечён
 *    регексом выше, но roundtrip-проверка остаётся second line of defence.
 */
function escapeScalar(s: string): string {
  if (s.length === 0) return '""'
  if (/[#:&*!|>'"%@`]/.test(s)) return JSON.stringify(s)
  if (/[\n\r\t]/.test(s)) return JSON.stringify(s)
  if (/^[\s-]|\s$/.test(s)) return JSON.stringify(s)
  // Roundtrip-страховка: убедиться, что parser вернёт string. Любая
  // ambiguity (`0`, `true`, `null`, `1.5`) → js-yaml сменит тип →
  // JSON-quote.
  try {
    if (yaml.load(s) === s) return s
  } catch {
    // unparseable plain scalar → quote
  }
  return JSON.stringify(s)
}

/**
 * Строит YAML с фиксированным порядком полей и inline-массивами для
 * `tags`/`when`. Не использует `yaml.dump`, чтобы гарантировать формат.
 */
function buildYaml(meta: SkillFrontmatter): string {
  return [
    `name: ${escapeScalar(meta.name)}`,
    `category: ${escapeScalar(meta.category)}`,
    `tags: [${meta.tags.map(escapeArrayItem).join(', ')}]`,
    `description: ${escapeScalar(meta.description)}`,
    `when: [${meta.when.map(escapeArrayItem).join(', ')}]`,
  ].join('\n')
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Сериализует skill-файл в формат `---\n<yaml>\n---\n\n<body>` (REQ 7.1).
 *
 * Чистая функция: не мутирует ни `meta`, ни `body`.
 */
export function serializeSkill(meta: SkillFrontmatter, body: string): string {
  return `---\n${buildYaml(meta)}\n---\n\n${body}`
}

/**
 * Парсит skill-файл из строки, восстанавливая `{ meta, body }` (REQ 7.2).
 *
 * Алгоритм:
 *  1. Текст должен начинаться с `---\n` или `---\r\n`. Иначе —
 *     {@link SkillParseError} `no_frontmatter`.
 *  2. Найти закрывающий `---` на отдельной строке. Иначе —
 *     {@link SkillParseError} `no_frontmatter`.
 *  3. Распарсить YAML между делимитерами. Ошибка YAML →
 *     {@link SkillParseError} `invalid_yaml`.
 *  4. Проверить наличие и типы всех 5 обязательных полей (REQ 7.5).
 *     Любая проблема → {@link SkillParseError} `missing_field` с
 *     указанием `field`.
 *  5. Body — всё после `---\n\n` (или `---\n`), сохраняется verbatim.
 *
 * Чистая функция: не мутирует входной текст и module-state (REQ 7.6).
 */
export function parseSkill(text: string): {
  meta: SkillFrontmatter
  body: string
} {
  // (1) Leading delimiter.
  let rest: string
  if (text.startsWith('---\n')) {
    rest = text.slice(4)
  } else if (text.startsWith('---\r\n')) {
    rest = text.slice(5)
  } else {
    throw new SkillParseError(
      'no_frontmatter',
      'expected leading "---" frontmatter delimiter',
    )
  }

  // (2) Closing delimiter: `\n---\n`, `\n---\r\n`, or `\n---` at EOF.
  // group 1 — leading separator (`\n` or empty if `---` at start of `rest`),
  // group 2 — trailing line ending (`\n`, `\r\n`, or '' at EOF).
  const closeMatch = rest.match(/(^|\n)---(\r?\n|$)/)
  if (!closeMatch || closeMatch.index === undefined) {
    throw new SkillParseError(
      'no_frontmatter',
      'closing "---" delimiter not found',
    )
  }

  const matchStart = closeMatch.index
  const lead = closeMatch[1] // '\n' or ''
  const trail = closeMatch[2] // '\n', '\r\n', or ''

  let yamlStr: string
  let afterIdx: number
  if (lead === '\n') {
    yamlStr = rest.slice(0, matchStart)
    afterIdx = matchStart + 1 /* \n */ + 3 /* --- */ + trail.length
  } else {
    // `---` находится в самом начале `rest` → YAML пуст.
    yamlStr = ''
    afterIdx = 3 /* --- */ + trail.length
  }

  // (5) Body. Формат serialize: `---\n\n<body>`. После закрывающего
  // `---\n` ожидается ещё один `\n` (пустая строка-разделитель).
  // Снимаем ровно один `\n` (или `\r\n`), если он есть; всё остальное
  // — часть body verbatim.
  let bodyPart = rest.slice(afterIdx)
  if (bodyPart.startsWith('\n')) {
    bodyPart = bodyPart.slice(1)
  } else if (bodyPart.startsWith('\r\n')) {
    bodyPart = bodyPart.slice(2)
  }

  // (3) YAML parse.
  let parsed: unknown
  try {
    parsed = yaml.load(yamlStr)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    throw new SkillParseError('invalid_yaml', msg)
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new SkillParseError(
      'invalid_yaml',
      'frontmatter must be a YAML mapping',
    )
  }

  const obj = parsed as Record<string, unknown>

  // (4) Field presence + type validation.
  for (const field of REQUIRED_FIELDS) {
    if (!(field in obj)) {
      throw new SkillParseError(
        'missing_field',
        `missing required field: ${field}`,
        field,
      )
    }
  }

  if (typeof obj.name !== 'string' || obj.name.length === 0) {
    throw new SkillParseError(
      'missing_field',
      'field "name" must be a non-empty string',
      'name',
    )
  }
  if (typeof obj.category !== 'string' || obj.category.length === 0) {
    throw new SkillParseError(
      'missing_field',
      'field "category" must be a non-empty string',
      'category',
    )
  }
  if (typeof obj.description !== 'string') {
    throw new SkillParseError(
      'missing_field',
      'field "description" must be a string',
      'description',
    )
  }
  if (
    !Array.isArray(obj.tags) ||
    !obj.tags.every((t) => typeof t === 'string')
  ) {
    throw new SkillParseError(
      'missing_field',
      'field "tags" must be an array of strings',
      'tags',
    )
  }
  if (
    !Array.isArray(obj.when) ||
    !obj.when.every((t) => typeof t === 'string')
  ) {
    throw new SkillParseError(
      'missing_field',
      'field "when" must be an array of strings',
      'when',
    )
  }

  const meta: SkillFrontmatter = {
    name: obj.name,
    category: obj.category,
    tags: obj.tags as string[],
    description: obj.description,
    when: obj.when as string[],
  }

  return { meta, body: bodyPart }
}
