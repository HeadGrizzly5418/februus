/**
 * projectStack — детектор технологий проекта по характерным файлам.
 *
 * Возвращает `Set<Stack>` — все обнаруженные стеки (для monorepo
 * получаем `react + python` если оба присутствуют). Используется
 * семантическим матчером, чтобы понизить score для skills, которые
 * не относятся к стеку текущего проекта.
 *
 * Чистая функция: получает массив файлов проекта, ничего не
 * читает с диска. Caller (`semanticMatcher`) выкачивает список через
 * `window.februus.listFiles`.
 */

export type Stack =
  | 'react'
  | 'vue'
  | 'svelte'
  | 'angular'
  | 'next'
  | 'vite'
  | 'node'
  | 'typescript'
  | 'python'
  | 'django'
  | 'fastapi'
  | 'flask'
  | 'go'
  | 'rust'
  | 'java'
  | 'kotlin'
  | 'electron'
  | 'tailwind'
  | 'docker'

interface StackRule {
  stack: Stack
  /** path-pattern (case-insensitive substring или regex). */
  test: (path: string) => boolean
}

const RULES: StackRule[] = [
  // JavaScript/TypeScript ecosystem
  { stack: 'typescript', test: (p) => /\.(tsx?|mts|cts)$/i.test(p) },
  { stack: 'node',       test: (p) => /(?:^|[\\/])package\.json$/i.test(p) },
  { stack: 'react',      test: (p) => /\.(jsx|tsx)$/i.test(p) },
  { stack: 'vue',        test: (p) => /\.vue$/i.test(p) },
  { stack: 'svelte',     test: (p) => /\.svelte$/i.test(p) },
  { stack: 'angular',    test: (p) => /(?:^|[\\/])angular\.json$/i.test(p) },
  { stack: 'next',       test: (p) => /(?:^|[\\/])next\.config\.(js|mjs|ts)$/i.test(p) },
  { stack: 'vite',       test: (p) => /(?:^|[\\/])vite\.config\.(js|mjs|ts)$/i.test(p) },
  { stack: 'electron',   test: (p) => /(?:^|[\\/])electron-builder\.yml$/i.test(p) ||
                                       /(?:^|[\\/])electron[\\/]/i.test(p) },
  { stack: 'tailwind',   test: (p) => /(?:^|[\\/])tailwind\.config\.(js|cjs|mjs|ts)$/i.test(p) },

  // Python
  { stack: 'python',     test: (p) => /\.py$/i.test(p) ||
                                       /(?:^|[\\/])(?:pyproject\.toml|requirements\.txt|setup\.py|Pipfile)$/i.test(p) },
  { stack: 'django',     test: (p) => /(?:^|[\\/])manage\.py$/i.test(p) ||
                                       /(?:^|[\\/])django[\\/]/i.test(p) },
  { stack: 'fastapi',    test: (p) => /(?:^|[\\/])fastapi[\\/]/i.test(p) },
  { stack: 'flask',      test: (p) => /(?:^|[\\/])(?:app|application)\.py$/i.test(p) },

  // Go / Rust / JVM
  { stack: 'go',         test: (p) => /\.go$/i.test(p) ||
                                       /(?:^|[\\/])go\.mod$/i.test(p) },
  { stack: 'rust',       test: (p) => /\.rs$/i.test(p) ||
                                       /(?:^|[\\/])Cargo\.toml$/i.test(p) },
  { stack: 'java',       test: (p) => /\.java$/i.test(p) ||
                                       /(?:^|[\\/])pom\.xml$/i.test(p) },
  { stack: 'kotlin',     test: (p) => /\.kt$/i.test(p) },

  // Container / orchestration
  { stack: 'docker',     test: (p) => /(?:^|[\\/])(?:Dockerfile|docker-compose\.ya?ml)$/i.test(p) },
]

/** Игнорируемые папки — не учитываем чужой код в node_modules и т.п. */
const SKIP_RE = /(?:^|[\\/])(?:node_modules|\.git|dist|dist-electron|build|out|coverage|\.cache|\.next|target|__pycache__|\.venv|\.kiro|\.februus)(?:[\\/]|$)/i

/**
 * Анализирует список файлов проекта и возвращает множество
 * обнаруженных стеков. Никогда не бросает; пустой ввод → пустой Set.
 *
 * Алгоритм: одна итерация по файлам. Для каждого — все rules, которые
 * матчат, добавляются в Set. Это O(N × R) ≈ O(N × 18) — для проектов
 * до 10k файлов работает мгновенно.
 */
export function detectStacks(filePaths: string[]): Set<Stack> {
  const out = new Set<Stack>()
  if (!Array.isArray(filePaths) || filePaths.length === 0) return out
  for (const p of filePaths) {
    if (!p || typeof p !== 'string') continue
    if (SKIP_RE.test(p)) continue
    for (const rule of RULES) {
      if (out.has(rule.stack)) continue // already detected
      if (rule.test(p)) out.add(rule.stack)
    }
    // Early termination: если нашли все возможные — выходим.
    if (out.size >= RULES.length) break
  }
  return out
}

/**
 * Совпадает ли тег skill-а с одним из обнаруженных стеков. Поддерживает
 * простые синонимы: `js`/`javascript` ≈ `node`, `nodejs` ≈ `node`,
 * `py` ≈ `python`, `golang` ≈ `go` и т.п.
 *
 * Используется в семантическом матчере для расчёта stack-bonus.
 */
export function tagMatchesStack(tag: string, stacks: Set<Stack>): boolean {
  const t = tag.toLowerCase().trim()
  if (!t) return false

  // Прямое совпадение.
  if (stacks.has(t as Stack)) return true

  // Синонимы.
  const SYNONYMS: Record<string, Stack[]> = {
    js: ['node'],
    javascript: ['node'],
    nodejs: ['node'],
    ts: ['typescript', 'node'],
    py: ['python'],
    golang: ['go'],
    'tailwindcss': ['tailwind'],
    'tw': ['tailwind'],
  }
  const aliases = SYNONYMS[t]
  if (aliases) {
    for (const a of aliases) if (stacks.has(a)) return true
  }
  return false
}
