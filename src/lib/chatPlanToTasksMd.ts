/**
 * Утилиты для извлечения шагов из markdown-плана в Chat.
 * tasks.md на диск пишет модель (write_file) — не авто-шаблон.
 */
import { specTasksRelPath } from './buildPlan'
import { scheduleProjectTreeRefresh } from './projectTreeRefresh'

export interface ExtractedPlanTask {
  title: string
  section?: string
}

/** Вытаскивает шаги из markdown-плана ассистента (### / #### заголовки). */
export function extractTasksFromChatPlan(chatText: string): ExtractedPlanTask[] {
  const tasks: ExtractedPlanTask[] = []
  const seen = new Set<string>()
  let section = ''

  for (const raw of chatText.split('\n')) {
    const line = raw.trim()
    const h2 = /^##\s+(?!#)(.+)$/.exec(line)
    if (h2) {
      const s = h2[1].replace(/^\d+\.\s*/, '').trim()
      if (s.length > 2 && s.length < 100) section = s
      continue
    }

    const h34 = /^#{3,4}\s+(?:(?:\d+\.\s*)|(?:этап\s+\d+:\s*))?(.+)$/i.exec(line)
    if (!h34) continue

    let title = h34[1].trim()
    title = title.replace(/\*\*/g, '').replace(/[:：]\s*$/, '').trim()
    if (title.length < 4 || title.length > 140) continue
    if (/^\|/.test(title) || /^:-/.test(title)) continue
    if (/^(компонент|framework|styling|animations|forms|backend)/i.test(title) && title.length < 25) {
      continue
    }

    const key = title.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    tasks.push({ title, section: section || undefined })
  }

  return tasks
}

export function inferPlanGoal(recentContext: string): string {
  const blocks = recentContext.split(/\n\n+/).map((b) => b.trim()).filter(Boolean)
  const userGoal = blocks.find(
    (b) =>
      b.length > 15 &&
      b.length < 500 &&
      !b.startsWith('#') &&
      !b.startsWith('|') &&
      /(?:создай|сделай|план|лендинг|landing|build|create)/i.test(b),
  )
  return (userGoal ?? blocks[0] ?? 'plan').slice(0, 120)
}

export function buildTasksMdFromExtracted(goal: string, tasks: ExtractedPlanTask[]): string {
  const header = `# Tasks — ${goal.slice(0, 80).replace(/\n/g, ' ')}`
  const lines: string[] = [header, '']

  const use =
    tasks.length > 0
      ? tasks.slice(0, 16)
      : [
          { title: 'Структура и контент (Hero, features, beta CTA)' },
          { title: 'landing/index.html — разметка' },
          { title: 'Стили (CSS / Tailwind)' },
          { title: 'Форма заявки beta + валидация' },
          { title: 'Проверка в браузере (run_command или open_url)' },
        ]

  let lastSection = ''
  let id = 1
  for (const t of use) {
    if (t.section && t.section !== lastSection) {
      lines.push(`## ${t.section}`, '')
      lastSection = t.section
    }
    lines.push(`- [ ] ${id}. ${t.title}`, '')
    id++
  }

  lines.push(
    '',
    '_Сгенерировано Februus из плана в Chat. Редактируйте в Plan-панели или вручную._',
  )
  return lines.join('\n')
}

export async function persistChatPlanFromContext(
  projectRoot: string,
  recentContext: string,
): Promise<{ ok: boolean; relPath?: string; content?: string; error?: string }> {
  if (!projectRoot?.trim()) {
    return { ok: false, error: 'Откройте папку проекта в проводнике.' }
  }

  const goal = inferPlanGoal(recentContext)
  const assistantPart =
    recentContext
      .split(/\n\n+/)
      .filter((b) => /#{2,4}\s/.test(b) || b.length > 400)
      .sort((a, b) => b.length - a.length)[0] ?? recentContext

  const extracted = extractTasksFromChatPlan(assistantPart)
  const relPath = specTasksRelPath(goal)
  const content = buildTasksMdFromExtracted(goal, extracted)
  const abs = `${projectRoot.replace(/[\\/]+$/, '')}\\${relPath.replace(/\//g, '\\')}`

  try {
    const w = await window.februus.writeFile(abs, content)
    if (!w.ok) return { ok: false, error: w.error ?? 'write failed' }
    scheduleProjectTreeRefresh()
    return { ok: true, relPath, content }
  } catch (e: unknown) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

/** Выдержка из чата для фазы «сохранить план» (assistant + user). */
export function pickChatPlanExcerpt(recentContext: string): string {
  if (!recentContext?.trim()) return ''
  const blocks = recentContext.split(/\n\n+/).map((b) => b.trim()).filter(Boolean)
  const assistantPlan = blocks
    .filter((b) => /#{2,4}\s/.test(b) || (b.length > 180 && b.length < 8000))
    .sort((a, b) => b.length - a.length)[0]
  const userGoal = blocks.find(
    (b) =>
      b.length > 12 &&
      b.length < 600 &&
      /(?:создай|сделай|план|лендинг|landing|build|create|реализ)/i.test(b),
  )
  return [userGoal, assistantPlan].filter(Boolean).join('\n\n')
}

/** Prefill для Chat → Build: модель пишет tasks.md по договорённостям из чата. */
export function buildSavePlanPrefillShort(tasksRelPath: string, recentContext = ''): string {
  const excerpt = pickChatPlanExcerpt(recentContext)
  const goal = inferPlanGoal(recentContext || 'plan')
  const lines = [
    'Составь план разработки и сохрани на диск (фаза 1 — только tasks.md).',
    '',
    `write_file → \`${tasksRelPath}\``,
    'Формат:',
    `# Tasks — ${goal.slice(0, 80)}`,
    '## <секция>',
    '- [ ] 1. <шаг с конкретными путями файлов>',
    '',
    '5–10 шагов по договорённостям из чата. Без исходников и run_command.',
    'После write_file → finish_task («План готов. Нажми → Build для шага 1»).',
  ]
  if (excerpt) {
    lines.push('', '[Контекст из чата — преврати в чеклист tasks.md]', excerpt.slice(0, 3500))
  }
  return lines.join('\n')
}
