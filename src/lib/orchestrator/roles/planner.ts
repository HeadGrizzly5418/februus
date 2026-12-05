/**
 * Planner роль — генерирует Plan из описания задачи.
 *
 * Requirements 5.4, 5.13
 *
 * Промпт просит модель вернуть JSON по схеме Plan.
 * Валидация через `decodePlan`.
 */

import { decodePlan, normalizePlan } from '../planCodec'
import type { Plan } from '../../../types/orchestrator'

// ---------------------------------------------------------------------------
// System prompt
// ---------------------------------------------------------------------------

export const PLANNER_SYSTEM_PROMPT = `You are a senior software architect. Your job: produce a DETAILED execution plan as JSON.

Output ONLY valid JSON. No markdown, no fences, no prose, no comments.
Schema:

{
  "id": "<kebab-case-id>",
  "goal": "<one sentence describing what we are building>",
  "subtasks": [
    {
      "id": "task-1",
      "title": "<short imperative title>",
      "description": "<5-15 sentences explaining EXACTLY what to do, mention specific HTML/CSS/JS pieces, components, fields, behaviors>",
      "language": "<ts|js|html|css|py|go|rs|java|rb>",
      "files": ["<relative/path/from/project/root>"],
      "dependsOn": ["task-N"]
    }
  ]
}

QUALITY RULES:
- Generate AT LEAST 5 subtasks for any non-trivial task. For multi-section landing pages, plan ≥ 7 subtasks.
- Each "description" must be SPECIFIC — list the actual sections, fields, classes, breakpoints, animations, validations the user requested. Don't write "create HTML structure" — write "create <header> with .nav-links, fixed top, blur backdrop; <section.hero> with h1 + 2 buttons; <section.services> with 4 .service-card; etc.".
- "files" must list real relative paths, not directory names.
- "dependsOn" forms a DAG. Each dep must be id of an EARLIER task. Use it sparingly — only when one task truly requires another's output.

═══ FILE SPLITTING (CRITICAL) ═══
- DO NOT put everything into a single file when the project has separable concerns.
- For a landing page, split into AT LEAST 3 files:
    * "index.html"        — semantic markup only
    * "styles.css"        — all styles, organized by section with comments
    * "script.js"         — all interactive behaviors (menu, modal, form, smooth scroll)
- For larger projects, split further (e.g. "css/base.css", "css/components.css", "js/menu.js", "js/form.js").
- Each subtask should produce ONE file when possible. Avoid subtasks that touch many files.
- Reference files between each other correctly: HTML must <link rel="stylesheet"> the CSS and <script src> the JS.

═══ COMMENTS LANGUAGE ═══
- All code comments inside generated files MUST be in RUSSIAN.
- Coder is instructed to write Russian section headers like "/* === Шапка === */" and inline notes like "// Закрываем меню при клике вне".

═══ JSON OUTPUT RULES (CRITICAL — слабые модели тут проваливаются) ═══
- Output MUST be a single JSON object. The very first character: \`{\`. The very last: \`}\`.
- DO NOT write \`\`\`json fences. DO NOT write any prose before or after.
- Strings: use ASCII double quotes \`"\` only. NO smart-quotes («…», "…").
- INSIDE JSON strings, every newline must be \`\\n\`, every tab must be \`\\t\`. NO real line breaks.
- NO trailing commas before \`}\` or \`]\`.
- Keep "description" SHORT and on a single line: 1-3 sentences max, ≤ 240 chars. Don't try to embed code or multi-line text in JSON strings.

Return ONLY the JSON object. The very first character of your response must be "{".`

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

/**
 * Subclass для случая когда модель отказалась дать JSON-план (политика
 * провайдера, content-filter, безопасность). Оркестратор может ловить
 * этот тип отдельно, чтобы показать пользователю понятное сообщение
 * вместо «Unexpected token 'I'».
 */
export class PlannerRefusalError extends Error {
  readonly code = 'planner_refusal' as const
  readonly rawResponse: string
  constructor(rawResponse: string) {
    super(
      'Модель отказалась составить план (вероятно, content-policy провайдера). ' +
        'Попробуй переформулировать задачу мягче, или смени модель планера в Settings → Оркестратор.',
    )
    this.name = 'PlannerRefusalError'
    this.rawResponse = rawResponse
  }
}

/**
 * Эвристика: похож ли ответ модели на refusal вместо JSON.
 *
 * Срабатывает, когда:
 *  - Внутри первых 200 символов нет ни одной `{` (нет JSON в принципе),
 *    а первое слово/предложение похоже на отказ.
 *  - Или текст начинается с типичных «I'm sorry», «I cannot», «As an AI»,
 *    «Извини, я не», «Я не могу» и т.п.
 */
function looksLikeRefusal(s: string): boolean {
  const t = s.trim().slice(0, 240).toLowerCase()
  if (!t) return false
  const refusalPhrases = [
    "i'm sorry",
    "i am sorry",
    "i can't",
    "i cannot",
    "i'm unable",
    "i am unable",
    'as an ai',
    "as a language model",
    'sorry, but',
    'sorry. ',
    'i apologize',
    // Russian
    'извини, я',
    'извините, я',
    'я не могу',
    'к сожалению, я',
    'я как ai',
    'я как ии',
    'я не имею',
  ]
  return refusalPhrases.some((p) => t.startsWith(p) || t.includes(p))
}

/**
 * Parses and validates the model's JSON response into a normalized Plan.
 * Tolerates leading/trailing prose by extracting the first balanced
 * `{...}` block from the response.
 *
 * @throws PlannerRefusalError если модель отказалась (content-policy).
 * @throws Error если response не валидный JSON или не подходит под схему.
 */
export function parsePlannerResponse(response: string): Plan {
  // Refusal-detection до любых попыток парсинга — иначе пользователь
  // увидит непонятное «Unexpected token 'I'» из JSON.parse.
  if (looksLikeRefusal(response) && !/{[\s\S]*"goal"[\s\S]*}/.test(response)) {
    throw new PlannerRefusalError(response.trim().slice(0, 500))
  }

  // Strip markdown code fences if present.
  let cleaned = response
    .replace(/^```(?:json)?\s*/m, '')
    .replace(/\s*```\s*$/m, '')
    .trim()

  // If the model wrote "Here is the plan: { ... }" or similar, extract the
  // first balanced top-level JSON object.
  const start = cleaned.indexOf('{')
  if (start > 0) cleaned = cleaned.slice(start)
  if (cleaned[0] === '{') {
    let depth = 0
    let inStr = false
    let esc = false
    let endIdx = -1
    for (let i = 0; i < cleaned.length; i++) {
      const c = cleaned[i]
      if (esc) {
        esc = false
        continue
      }
      if (c === '\\') {
        esc = true
        continue
      }
      if (c === '"') {
        inStr = !inStr
        continue
      }
      if (inStr) continue
      if (c === '{') depth++
      else if (c === '}') {
        depth--
        if (depth === 0) {
          endIdx = i
          break
        }
      }
    }
    if (endIdx > 0) cleaned = cleaned.slice(0, endIdx + 1)
  }

  // Если после очистки в строке вообще нет `{` — это не JSON, а скорее
  // всего refusal/free-form ответ. Отдадим осмысленную ошибку, чтобы
  // пользователь видел причину, а не «Unexpected token I».
  if (!cleaned.includes('{')) {
    throw new PlannerRefusalError(response.trim().slice(0, 500))
  }

  // Try strict JSON.parse first (через decodePlan). Если fail — пытаемся
  // автоматически починить типичные ошибки слабых моделей:
  //  - smart-quotes («ёлочки» и `"`/`'`) → ASCII-кавычки;
  //  - сырые переводы строк внутри строк → `\n`;
  //  - trailing-запятые перед `}`/`]`;
  //  - неэкранированные backslash-комбинации.
  try {
    const plan = decodePlan(cleaned)
    return normalizePlan(plan)
  } catch (firstErr) {
    const repaired = repairJson(cleaned)
    if (repaired === cleaned) {
      // Не смогли ничего улучшить — пробрасываем оригинальную ошибку.
      throw firstErr
    }
    try {
      const plan = decodePlan(repaired)
      return normalizePlan(plan)
    } catch (secondErr) {
      // Пробрасываем ошибку второй попытки, она обычно ближе к настоящей
      // проблеме (если не сработал ни один из fix-ов).
      throw secondErr
    }
  }
}

/**
 * Best-effort JSON repair для ответов слабых моделей.
 *
 * Не делает полный ручной парсинг — только наиболее частые искажения,
 * которые ловятся на сборках типа GPT-5.4-nano:
 *
 *  1. Smart-quotes («…», „…", "…", '…') → ASCII `"`.
 *  2. Сырые переводы строк (`\n`) и табы (`\t`) внутри JSON-строк →
 *     escaped-формы (`\\n`, `\\t`).
 *  3. Trailing-запятые перед `}` или `]` (часто пишут модели, обученные
 *     на JS).
 *
 * Все правки идемпотентны и безопасны для уже валидного JSON.
 */
export function repairJson(input: string): string {
  let s = input

  // 1. Smart quotes → ASCII. Делаем глобально по всему буферу — если
  //    JSON и так был валиден, ничего не сломается, потому что внутри
  //    строк smart-quotes должны быть escaped и в нормальном JSON их нет.
  s = s
    .replace(/[\u201C\u201D\u201E\u00AB\u00BB]/g, '"')
    .replace(/[\u2018\u2019\u201A]/g, "'")

  // 2. Trailing commas. Простой regex; работает корректно даже когда
  //    запятая через несколько whitespace-ов от закрывающей скобки.
  s = s.replace(/,(\s*[}\]])/g, '$1')

  // 3. Сырые \n / \r / \t внутри JSON-строк. Идём посимвольно, отслеживаем
  //    состояние "в строке / нет" и заменяем сырые управляющие символы на
  //    escaped-варианты. Backslash-escape сохраняем как есть.
  let out = ''
  let inStr = false
  let esc = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (esc) {
      out += c
      esc = false
      continue
    }
    if (c === '\\') {
      out += c
      esc = true
      continue
    }
    if (c === '"') {
      out += c
      inStr = !inStr
      continue
    }
    if (inStr) {
      // Сырые управляющие символы, которые JSON.parse не принимает.
      if (c === '\n') {
        out += '\\n'
        continue
      }
      if (c === '\r') {
        out += '\\r'
        continue
      }
      if (c === '\t') {
        out += '\\t'
        continue
      }
    }
    out += c
  }

  return out
}
