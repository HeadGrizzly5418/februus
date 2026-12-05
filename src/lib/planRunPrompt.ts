/**
 * Plan Run — короткий user message, как в IDE-агентах (Cursor, Continue).
 *
 * Полный план уже попадает в system context (tasks.md snippet).
 * Здесь только направление: «продолжи шаг N» — без доменных шаблонов.
 */
import type { SpecTask } from './spec/specRunner'

export interface PlanRunPromptInput {
  specId: string
  task: SpecTask
}

export function buildPlanRunUserPrompt(input: PlanRunPromptInput): string {
  const { specId, task } = input
  const lines: string[] = [
    `Выполни шаг #${task.id} из плана \`${specId}\`: «${task.title}».`,
  ]

  if (task.description?.trim()) {
    lines.push('', task.description.trim())
  }
  if (task.files?.length) {
    lines.push('', `Файлы из плана: ${task.files.map((f) => `\`${f}\``).join(', ')}.`)
  }

  lines.push(
    '',
    'План (tasks.md) уже в контексте — не read_file и не переписывай tasks.md.',
    'Сначала: write_file — создай/обнови файлы этого шага (исходники).',
    'Не str_replace tasks.md до появления файлов на диске.',
    `После исходников — один раз: str_replace task_id=${task.id} new="[x]" (только чекбокс "[x]", не всю строку задачи).`,
    'Затем finish_task. Следующий шаг — пользователь нажмёт Run в Plan.',
  )

  return lines.join('\n')
}

export function buildPlanRunAllUserPrompt(input: {
  specId: string
  tasks: SpecTask[]
}): string {
  const { specId, tasks } = input
  const tasksRel = `.februus/specs/${specId}/tasks.md`
  const list = tasks
    .map((t) => `- #${t.id} ${t.title}${t.status === 'in_progress' ? ' [~]' : ''}`)
    .join('\n')

  return [
    `Выполни все оставшиеся шаги плана \`${specId}\` по порядку. ОДИН ШАГ ЗА СЕССИЮ.`,
    '',
    list,
    '',
    `План (${tasksRel}) уже в контексте — не read_file и не переписывай tasks.md.`,
    '',
    'Порядок для ТЕКУЩЕГО шага (ближайший [ ] или [~]):',
    '1. write_file — создай/обнови исходники ЭТОГО шага (не пиши код в чат).',
    '2. str_replace path="' + tasksRel + '" task_id=<N> new="[x]" — только чекбокс.',
    '3. finish_task — кратко: какие файлы созданы.',
    '',
    'ЗАПРЕЩЕНО: выполнять другие шаги, list_files в пустом проекте, писать код текстом.',
    'Если проект пуст (только .februus) — сразу write_file, НЕ list_files.',
  ].join('\n')
}
