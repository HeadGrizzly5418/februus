/**
 * Chat → Build: двухфазный handoff (модель пишет план → по одному шагу).
 */
import { getActivePlanTask, specTasksRelPath } from './buildPlan'
import { resolveEffectiveBuildTask } from './buildIntent'
import { getTasksSummary } from './spec/specRunner'
import { buildSavePlanPrefillShort, pickChatPlanExcerpt } from './chatPlanToTasksMd'

export type ChatBuildHandoffPhase = 'save_plan' | 'run_step'

export interface ChatBuildHandoffResult {
  phase: ChatBuildHandoffPhase
  prefill: string
  displayLabel: string
  tasksPath?: string
  stepId?: number
  stepTitle?: string
}

export function looksLikeChatPlanSaveHandoff(userText: string): boolean {
  if (!userText?.trim()) return false
  const t = userText.trim()
  return (
    /(?:шаг\s*1\s*\/\s*2|фаза\s*1|только\s+(?:план|tasks\.md)|save\s+plan|plan\s+to\s+tasks\.md)/i.test(t) ||
    /составь план разработки и сохрани/i.test(t) ||
    /(?:составь|создай|напиши|спланируй)\s+(?:план|tasks\.md|чеклист)/i.test(t) ||
    /(?:план\s+разработк|распиши\s+план)/i.test(t)
  )
}

export function looksLikeChatPlanStepHandoff(userText: string): boolean {
  if (!userText?.trim()) return false
  const t = userText.trim()
  return (
    /(?:шаг\s*2\s*\/\s*2|только\s+задач[ау]|только\s+шаг|run\s+step|one\s+step\s+only)/i.test(t) ||
    /(?:выполни|сделай|реализуй)\s+(?:шаг|пункт|задачу)/i.test(t) ||
    /(?:приступаем|начинаем|погнали|go\s+ahead|start\s+execut)/i.test(t) ||
    /(?:шаг\s*\d+|step\s*\d+)/i.test(t) ||
    /(?:build|run)\s+(?:шаг|step|plan)/i.test(t)
  )
}

/** Любой handoff после Chat (старый или новый формат). */
export function looksLikeChatBuildHandoff(userText: string): boolean {
  if (!userText?.trim()) return false
  return (
    looksLikeChatPlanSaveHandoff(userText) ||
    looksLikeChatPlanStepHandoff(userText) ||
    /договорённое\s+из\s+чата/i.test(userText) ||
    /договорились\s+в\s+этом\s+чате/i.test(userText)
  )
}

function normalizeTasksRel(projectRoot: string, matched: string): string {
  const norm = matched.replace(/\\/g, '/')
  const root = projectRoot.replace(/\\/g, '/').replace(/\/+$/, '')
  if (norm.toLowerCase().startsWith(`${root.toLowerCase()}/`)) {
    return norm.slice(root.length + 1)
  }
  const idx = norm.toLowerCase().indexOf('.februus/')
  if (idx >= 0) return norm.slice(idx)
  return norm.replace(/^\.?\//, '')
}

export async function findProjectTasksMd(
  projectRoot: string | null,
): Promise<{ relPath: string; content: string } | null> {
  if (!projectRoot?.trim()) return null
  try {
    const list = await window.februus.listFiles(projectRoot)
    const matched = list.find((p) => /(?:^|[\\/])tasks\.md$/i.test(p))
    if (!matched) return null
    const abs = matched.includes(':') || matched.startsWith('/')
      ? matched
      : `${projectRoot.replace(/[\\/]+$/, '')}\\${matched.replace(/\//g, '\\')}`
    const res = await window.februus.readFile(abs)
    if (!res.ok || !res.content?.trim()) return null
    return {
      relPath: normalizeTasksRel(projectRoot, matched),
      content: res.content,
    }
  } catch {
    return null
  }
}

export function buildSavePlanPrefill(goalContext: string, tasksRelPath: string): string {
  return buildSavePlanPrefillShort(tasksRelPath, goalContext)
}

export function buildRunStepPrefill(
  tasksRelPath: string,
  stepId: number,
  stepTitle: string,
  summary: string,
): string {
  return [
    `Шаг 2/2 — только задача #${stepId} из tasks.md (один шаг за сессию).`,
    '',
    `План: \`${tasksRelPath}\` (${summary})`,
    `Текущий шаг: #${stepId} «${stepTitle}»`,
    '',
    'Порядок:',
    '1. write_file / str_replace — файлы ТОЛЬКО для этого шага',
    `2. str_replace task_id=${stepId} new="[x]" в tasks.md (если шаг выполнен)`,
    '3. finish_task — краткое резюме',
    '',
    'ЗАПРЕЩЕНО: выполнять другие шаги, read_file tasks.md (план уже в контексте).',
    'Между шагами можно обсудить правки в Chat, затем снова → Build.',
  ].join('\n')
}

export function buildAllStepsDonePrefill(tasksRelPath: string): string {
  return [
    `Все шаги в \`${tasksRelPath}\` выполнены.`,
    'Проверь проект (run_command при необходимости) и finish_task,',
    'или обсуди правки в Chat.',
  ].join('\n')
}

/**
 * Определяет фазу и текст для кнопки «→ Build» после Chat.
 * Если tasks.md ещё нет — фаза save_plan: модель пишет план через write_file.
 */
export async function resolveChatBuildHandoff(input: {
  projectRoot: string | null
  recentContext: string
}): Promise<ChatBuildHandoffResult> {
  const goalContext = input.recentContext.trim()
  const onDisk = await findProjectTasksMd(input.projectRoot)

  if (!onDisk) {
    const tasksRel = specTasksRelPath(goalContext || 'plan')
    return {
      phase: 'save_plan',
      prefill: buildSavePlanPrefill(goalContext, tasksRel),
      displayLabel: 'План → tasks.md',
      tasksPath: tasksRel,
    }
  }

  const active = getActivePlanTask(onDisk.content)
  const summary = getTasksSummary(onDisk.content)

  if (!active) {
    return {
      phase: 'run_step',
      prefill: buildAllStepsDonePrefill(onDisk.relPath),
      displayLabel: 'Проверить',
      tasksPath: onDisk.relPath,
    }
  }

  return {
    phase: 'run_step',
    prefill: buildRunStepPrefill(onDisk.relPath, active.id, active.title, `${summary.done}/${summary.total}`),
    displayLabel: `Шаг ${active.id}`,
    tasksPath: onDisk.relPath,
    stepId: active.id,
    stepTitle: active.title,
  }
}

/** Системный snippet для runAiSession при handoff. */
export function buildChatHandoffWorkflowSnippet(
  userText: string,
  projectRoot: string | null,
  tasksPath?: string,
  tasksContent?: string,
): string | null {
  if (!looksLikeChatBuildHandoff(userText)) return null

  if (looksLikeChatPlanSaveHandoff(userText) || (!tasksContent && !looksLikeChatPlanStepHandoff(userText))) {
    const tasksRel = tasksPath ?? specTasksRelPath(userText)
    const rootHint = projectRoot
      ? 'Корень проекта открыт.'
      : 'Открой папку проекта в проводнике.'
    return [
      '',
      '[CHAT → BUILD — ФАЗА 1: ПЛАН НА ДИСК (модель)]',
      'Составь план разработки: write_file tasks.md + finish_task. Без исходников и run_command.',
      `Путь: \`${tasksRel}\``,
      'Чеклист - [ ] 1. … — из [Контекст из чата] и истории сообщений выше.',
      'Конкретные пути файлов в шагах (src/main.py, package.json, …).',
      rootHint,
      'После finish_task пользователь нажмёт → Build снова для шага 1.',
    ].join('\n')
  }

  if (looksLikeChatPlanStepHandoff(userText) && tasksContent && tasksPath) {
    const step = getActivePlanTask(tasksContent)
    if (!step) {
      return [
        '',
        '[CHAT → BUILD — ПЛАН ВЫПОЛНЕН]',
        'Все шаги [x]. finish_task или run_command для проверки.',
      ].join('\n')
    }
    return [
      '',
      `[CHAT → BUILD — ФАЗА 2: ШАГ #${step.id} ONLY]`,
      `Задача: «${step.title}»`,
      'Один шаг за сессию → finish_task. Не начинай следующий шаг.',
      'tasks.md уже в контексте — не read_file/write_file целиком.',
    ].join('\n')
  }

  return null
}

export function resolveChatHandoffBuildTask(userText: string, recentContext: string): string {
  if (looksLikeChatPlanStepHandoff(userText)) {
    return userText
  }
  if (looksLikeChatPlanSaveHandoff(userText)) {
    const excerpt = pickChatPlanExcerpt(recentContext)
    if (!excerpt) return userText
    return `${userText.trim()}\n\n[Контекст из чата для плана]\n${excerpt.slice(0, 4000)}`
  }
  return resolveEffectiveBuildTask(userText, recentContext)
}
