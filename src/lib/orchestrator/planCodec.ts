/**
 * Plan_Codec — JSON кодек для Plan.
 *
 * Requirements 5.13
 *
 * Канонизация:
 *  - `subtasks` сортируются по `id` ASC.
 *  - Внутри каждого subtask: `files` и `dependsOn` сортируются ASC.
 *  - Фиксированный порядок полей: id, goal, subtasks.
 *  - Внутри subtask: id, title, description, language, files, dependsOn.
 *
 * Round-trip: `decodePlan(encodePlan(normalizePlan(p))) ≡ normalizePlan(p)`.
 */

import type { Plan, Subtask } from '../../types/orchestrator'

// ---------------------------------------------------------------------------
// Нормализация
// ---------------------------------------------------------------------------

/**
 * Приводит план к канонической форме.
 */
export function normalizePlan(p: Plan): Plan {
  return {
    id: p.id,
    goal: p.goal,
    subtasks: [...p.subtasks]
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map(normalizeSubtask),
  }
}

function normalizeSubtask(s: Subtask): Subtask {
  return {
    id: s.id,
    title: s.title,
    description: s.description,
    language: s.language,
    files: [...s.files].sort(),
    dependsOn: [...s.dependsOn].sort(),
  }
}

// ---------------------------------------------------------------------------
// Encoder / Decoder
// ---------------------------------------------------------------------------

/**
 * Сериализует план в JSON-строку (каноническая форма).
 */
export function encodePlan(p: Plan): string {
  return JSON.stringify(normalizePlan(p))
}

/**
 * Десериализует JSON-строку в Plan.
 * @throws SyntaxError если JSON невалиден.
 * @throws Error если структура не соответствует схеме.
 */
export function decodePlan(s: string): Plan {
  const parsed = JSON.parse(s) as unknown
  return validatePlan(parsed)
}

// ---------------------------------------------------------------------------
// Валидация
// ---------------------------------------------------------------------------

function validatePlan(v: unknown): Plan {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) {
    throw new Error('Plan must be an object')
  }
  const obj = v as Record<string, unknown>
  if (typeof obj.id !== 'string') throw new Error('Plan.id must be string')
  if (typeof obj.goal !== 'string') throw new Error('Plan.goal must be string')
  if (!Array.isArray(obj.subtasks)) throw new Error('Plan.subtasks must be array')
  return {
    id: obj.id,
    goal: obj.goal,
    subtasks: (obj.subtasks as unknown[]).map(validateSubtask),
  }
}

function validateSubtask(v: unknown): Subtask {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) {
    throw new Error('Subtask must be an object')
  }
  const obj = v as Record<string, unknown>
  if (typeof obj.id !== 'string') throw new Error('Subtask.id must be string')
  if (typeof obj.title !== 'string') throw new Error('Subtask.title must be string')
  if (typeof obj.description !== 'string') throw new Error('Subtask.description must be string')
  if (typeof obj.language !== 'string') throw new Error('Subtask.language must be string')
  if (!Array.isArray(obj.files)) throw new Error('Subtask.files must be array')
  if (!Array.isArray(obj.dependsOn)) throw new Error('Subtask.dependsOn must be array')
  return {
    id: obj.id,
    title: obj.title,
    description: obj.description,
    language: obj.language,
    files: (obj.files as unknown[]).map((f) => {
      if (typeof f !== 'string') throw new Error('Subtask.files items must be strings')
      return f
    }),
    dependsOn: (obj.dependsOn as unknown[]).map((d) => {
      if (typeof d !== 'string') throw new Error('Subtask.dependsOn items must be strings')
      return d
    }),
  }
}
