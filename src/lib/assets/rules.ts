/**
 * Rules_Loader — загрузка проектных правил из `.februus/rules/`.
 *
 * Адаптация модели `instructions` из opencode (`src/session/instruction.ts`):
 * правила — это plain-markdown файлы (без frontmatter), которые целиком
 * инжектятся в системный промпт агента. В отличие от skills (которые
 * матчатся по релевантности) правила применяются ВСЕГДА — это
 * always-follow guidelines.
 *
 * Источник: `<projectRoot>/.februus/rules/**\/*.md`, куда они копируются
 * bootstrap-ом из `src/templates/rules/` при первом открытии проекта.
 *
 * Формат инжекта (как у opencode `instruction.system()`):
 *   "Rule from: <rel>\n<content>"
 *
 * Бюджет: правил может быть много (100+ файлов на все языки), поэтому
 * загружаем только те, что лежат в `common/` + категории, релевантные
 * стеку проекта (определяется через detectStacks). Это держит инжект
 * компактным и релевантным.
 */

import { bootstrapAssets, listAssets, readAsset } from './assets'
import { detectStacks, type Stack } from '../skills/projectStack'

/** Маппинг detected-стека → имя rule-категории (поддиректория rules/). */
const STACK_TO_RULES_DIR: Partial<Record<Stack, string[]>> = {
  typescript: ['typescript', 'web'],
  react: ['react', 'typescript', 'web'],
  vue: ['web'],
  svelte: ['web'],
  angular: ['angular', 'typescript', 'web'],
  next: ['react', 'typescript', 'web'],
  node: ['typescript'],
  python: ['python'],
  django: ['python'],
  fastapi: ['python'],
  flask: ['python'],
  go: ['golang'],
  rust: ['rust'],
  java: ['java'],
  kotlin: ['kotlin'],
}

/**
 * Решить, какие rule-категории грузить для данного набора стеков.
 * `common/` грузится всегда. Если стеков нет — только common.
 */
export function selectRuleDirs(stacks: Set<Stack>): Set<string> {
  const dirs = new Set<string>(['common'])
  for (const stack of stacks) {
    const mapped = STACK_TO_RULES_DIR[stack]
    if (mapped) for (const d of mapped) dirs.add(d)
  }
  return dirs
}

/**
 * Проверяет, являются ли два правила дубликатами по нормализованному
 * содержимому. Нормализация: lowercase + убирает лишние пробелы/переносы.
 */
export function isSameRuleContent(a: string, b: string): boolean {
  const normalize = (s: string) =>
    s
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .replace(/\n\s*\n/g, '\n')
      .trim()
  return normalize(a) === normalize(b)
}

/**
 * Загрузить релевантные правила проекта и собрать в единый блок для
 * инжекта в системный промпт. Возвращает `''` если правил нет или
 * проект не открыт.
 *
 * Дедупликация: если common/ правило и per-stack правило имеют
 * идентичное содержимое — оставляем только одно (из common/).
 *
 * Best-effort: bootstrap + read ошибки логируются через console.warn,
 * не валят загрузку остальных файлов.
 */
export async function loadRules(projectRoot: string | null): Promise<string> {
  if (!projectRoot) return ''

  try {
    await bootstrapAssets(projectRoot, 'rules')
  } catch (err) {
    console.warn(`[rules] bootstrap failed: ${err instanceof Error ? err.message : String(err)}`)
  }

  let refs: { rel: string; path: string }[]
  try {
    refs = await listAssets(projectRoot, 'rules')
  } catch (err) {
    console.warn(`[rules] list failed: ${err instanceof Error ? err.message : String(err)}`)
    return ''
  }
  if (refs.length === 0) return ''

  // Detect стеки проекта чтобы загрузить только релевантные правила.
  let stacks: Set<Stack> = new Set()
  try {
    const w = window as unknown as { februus?: { listFiles?: (r: string) => Promise<string[]> } }
    const listFiles = w.februus?.listFiles
    if (typeof listFiles === 'function') {
      const all = await listFiles(projectRoot)
      stacks = detectStacks(all)
    }
  } catch {
    /* ignore — stack detection best-effort */
  }

  const wantedDirs = selectRuleDirs(stacks)

  // Фильтруем refs: первый сегмент rel-пути = категория. Берём только
  // нужные категории. Файлы без поддиректории (rel без '/') считаем
  // top-level и всегда включаем (RULES.md и т.п.).
  const selected = refs.filter((r) => {
    const seg = r.rel.split('/')
    if (seg.length === 1) return true
    return wantedDirs.has(seg[0])
  })

  const parts: string[] = []
  const seenContents: string[] = []

  for (const ref of selected) {
    try {
      const content = await readAsset(projectRoot, 'rules', ref.rel)
      if (content.trim().length > 0) {
        // Дедупликация: пропускаем дубликаты по содержимому
        const isDuplicate = seenContents.some((seen) =>
          isSameRuleContent(seen, content.trim()),
        )
        if (!isDuplicate) {
          seenContents.push(content.trim())
          parts.push(`Rule from: ${ref.rel}\n${content.trim()}`)
        }
      }
    } catch (err) {
      console.warn(`[rules] read failed: ${ref.rel}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  if (parts.length === 0) return ''
  return parts.join('\n\n')
}
