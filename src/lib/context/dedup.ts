/**
 * Context_Dedup — дедупликация секций системного промпта.
 *
 * Удаляет дубликаты между memory, skills, rules и instructions.
 * Использует нормализацию текста для сравнения (lowercase + whitespace).
 */

/**
 * Нормализует текст для сравнения: lowercase, убирает лишние пробелы
 * и переносы строк.
 */
function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/\n\s*\n/g, '\n')
    .trim()
}

/**
 * Извлекает отдельные блоки (разделённые пустыми строками) из секции.
 */
function extractBlocks(section: string): string[] {
  return section
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter((b) => b.length > 0)
}

/**
 * Извлекает содержимое блока без префикса (Rule from:, ## name.md и т.д.)
 * для более точного сравнения.
 */
function stripBlockPrefix(block: string): string {
  return block
    .replace(/^Rule from:.*\n/i, '')
    .replace(/^##\s+\S+\.md\n/i, '')
    .trim()
}

/**
 * Проверяет, содержится ли содержимое `needle` в `haystack` (нормализованные).
 * Сравнивает содержимое блоков после удаления префиксов.
 */
function isSubsetOf(needle: string, haystack: string): boolean {
  const n = normalize(stripBlockPrefix(needle))
  const h = normalize(stripBlockPrefix(haystack))
  if (n.length < 20) return false // слишком короткие блоки не дедуплицируем
  return h.includes(n) || n.includes(h)
}

export interface DedupInput {
  memorySection?: string
  skillSection?: string
  rulesSection?: string
  instructionsSection?: string
}

export interface DedupResult {
  memorySection: string
  skillSection: string
  rulesSection: string
  instructionsSection: string
  removedBlocks: number
}

/**
 * Дедуплицирует секции системного промпта.
 *
 * Приоритет (чем выше — тем важнее, дубликаты удаляются из менее важных):
 * 1. instructions (AGENTS.md) — высший приоритет
 * 2. memory (4-layer recall) — высокий приоритет
 * 3. skills (matched by relevance) — средний приоритет
 * 4. rules (always-follow) — низкий приоритет
 *
 * Алгоритм: для каждого блока low-priority секции проверяем, есть ли
 * похожий блок в high-priority секции. Если есть — удаляем.
 */
export function deduplicateContextSections(input: DedupInput): DedupResult {
  let {
    memorySection = '',
    skillSection = '',
    rulesSection = '',
    instructionsSection = '',
  } = input

  let removedBlocks = 0

  const instructionBlocks = extractBlocks(instructionsSection)
  const memoryBlocks = extractBlocks(memorySection)
  const skillBlocks = extractBlocks(skillSection)
  const rulesBlocks = extractBlocks(rulesSection)

  // Дедупликация rules против memory + skills + instructions
  const keptRules: string[] = []
  for (const rule of rulesBlocks) {
    const isDuplicate =
      instructionBlocks.some((b) => isSubsetOf(rule, b)) ||
      memoryBlocks.some((b) => isSubsetOf(rule, b)) ||
      skillBlocks.some((b) => isSubsetOf(rule, b))
    if (!isDuplicate) {
      keptRules.push(rule)
    } else {
      removedBlocks++
    }
  }

  // Дедупликация skills против memory + instructions
  const keptSkills: string[] = []
  for (const skill of skillBlocks) {
    const isDuplicate =
      instructionBlocks.some((b) => isSubsetOf(skill, b)) ||
      memoryBlocks.some((b) => isSubsetOf(skill, b))
    if (!isDuplicate) {
      keptSkills.push(skill)
    } else {
      removedBlocks++
    }
  }

  return {
    memorySection,
    skillSection: keptSkills.join('\n\n'),
    rulesSection: keptRules.join('\n\n'),
    instructionsSection,
    removedBlocks,
  }
}
