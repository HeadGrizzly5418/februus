/**
 * Контентные шаги плана (аналитика, UX, SEO) — без исходников.
 * Gemma 4 часто пишет длинный markdown в чат → length без finish_task.
 * Этот путь сохраняет артеfact на диск и отмечает [x] без LLM.
 */
import {
  looksLikeSinglePlanRunStep,
  parsePlanRunStepId,
  parsePlanRunStepTitle,
} from './buildIntent'
import { replaceTasksMdCheckboxResult } from './tasksMdReplace'
import { scheduleProjectTreeRefresh } from './projectTreeRefresh'

const NON_CODE_TITLE =
  /(?:аудитор|утп|аналитик|контент|стратег|wireframe|прототип|ui\/ux|структур[аы]\s+блок|структура\s+и\s+контент|structure\s+and\s+content|выбор\s+стек|backend\s+заявок|supabase|firebase|seo\b|дизайн\s+и\s+прототип)/i

const CODE_TITLE =
  /(?:index\.html|landing\/|\.html|\.css|tailwind|разметк|^hero\s+section|hero\s+—|cta\s+форм|next\.js|framer|компонент|npm run|браузер)/i

export function parsePlanRunSpecId(userText: string): string | null {
  const fromBacktick = /из плана [`'"]([^`'"\\]+)[`'"]/i.exec(userText)
  if (fromBacktick?.[1]) return fromBacktick[1].trim()
  const fromPath = /\.februus\/specs\/([^/\s`']+)/i.exec(userText)
  return fromPath?.[1]?.trim() ?? null
}

export function isNonCodePlanStepTitle(title: string): boolean {
  const t = title.trim()
  if (!t) return false
  if (/структура\s+и\s+контент|structure\s+and\s+content/i.test(t)) return true
  if (CODE_TITLE.test(t)) return false
  return NON_CODE_TITLE.test(t)
}

export function planStepArtifactPath(specId: string, stepId: number): string {
  const safe = specId.replace(/[^\w\u0400-\u04FF-]+/g, '-').replace(/-+/g, '-')
  return `.februus/specs/${safe}/artifacts/step-${stepId}.md`
}

export function buildNonCodeStepMarkdown(stepId: number, stepTitle: string): string {
  const lines = [`# Шаг ${stepId}: ${stepTitle}`, '']

  if (/аудитор|утп/i.test(stepTitle)) {
    lines.push(
      '## Целевая аудитория',
      '- Разработчики (Junior → Senior)',
      '- Команды безопасности (Pentest Lab)',
      '- Энтузиасты локальных LLM (Ollama)',
      '',
      '## УТП Februus',
      '- Свобода выбора моделей и провайдеров',
      '- Full-stack агентский цикл (ReAct, Plan-and-Execute, memory + skills)',
      '- Защищённый терминал, Pentest Lab, граф Understand-Anything',
      '- Закрытая beta: заявка → email → активация на одном ПК',
      '',
    )
  } else if (/структур|hero|features|cta|блок/i.test(stepTitle)) {
    lines.push(
      '## Блоки лендинга',
      '1. **Hero** — заголовок Februus, подзаголовок, CTA «Beta»',
      '2. **Проблема** — одна модель, нет памяти, нет pentest',
      '3. **Features** — Plan / Build / Pentest Lab / Understand-Anything',
      '4. **Архитектура** — Electron + React + agent loop',
      '5. **Beta flow** — заявка → email → активация на одном ПК',
      '6. **Footer** — docs, контакты',
      '',
    )
  } else if (/стек|next|tailwind|supabase|firebase/i.test(stepTitle)) {
    lines.push(
      '## Стек лендинга',
      '| Слой | Технология |',
      '|------|------------|',
      '| Framework | Next.js (App Router) |',
      '| Styling | Tailwind CSS |',
      '| Animations | Framer Motion |',
      '| Forms | React Hook Form + Zod |',
      '| Backend beta | Supabase или Firebase |',
      '',
    )
  } else {
    lines.push('## Заметки', '', '- (заполните или отредактируйте в Plan/Chat)', '')
  }

  lines.push(
    '_Сохранено Februus автоматически (контентный шаг). Для правок — отредактируйте файл или Chat._',
  )
  return lines.join('\n')
}

export function looksLikeProsePlanDump(text: string): boolean {
  if (/<\|tool_call>/i.test(text)) return false
  const t = text.trim()
  if (t.length < 100) return false
  if (/<!DOCTYPE\s+html|<html[\s>]/i.test(t)) return false
  return /^#{1,4}\s/m.test(t) || /^[-*]\s/m.test(t) || /^\d+\.\s/m.test(t)
}

export function extractPlanMarkdownBootstrap(
  text: string,
  stepId?: number | null,
): { path: string; content: string } | null {
  if (!looksLikeProsePlanDump(text)) return null
  let body = text.trim()
  const fence = text.match(/```(?:markdown|md)?\s*\n([\s\S]*?)```/i)
  if (fence?.[1]) body = fence[1].trim()
  if (body.length < 80) return null
  const id = stepId ?? 1
  return { path: `docs/plan-step-${id}.md`, content: body }
}

/** Gemma пишет «создам структуру лендинга…» prose — сохраняем в outline. */
export function extractLandingOutlineBootstrap(
  text: string,
): { path: string; content: string } | null {
  if (text.length < 80 || /<\|tool_call>/i.test(text)) return null
  if (/<!DOCTYPE\s+html|<html[\s>]/i.test(text)) return null
  if (!/(?:лендинг|landing|структур|hero|cta|februus)/i.test(text)) return null

  let body = text.trim()
  const fence = text.match(/```(?:markdown|md)?\s*\n([\s\S]*?)```/i)
  if (fence?.[1]) body = fence[1].trim()
  if (body.length < 60) return null

  const content = body.startsWith('#')
    ? body
    : `# Структура лендинга Februus\n\n${body}`
  return { path: 'landing/content-outline.md', content: content.slice(0, 16000) }
}

export async function persistNonCodePlanStep(input: {
  projectRoot: string
  userText: string
}): Promise<{
  ok: boolean
  docPath?: string
  tasksPath?: string
  error?: string
}> {
  if (!looksLikeSinglePlanRunStep(input.userText)) {
    return { ok: false, error: 'not a plan run' }
  }

  const stepId = parsePlanRunStepId(input.userText)
  const title = parsePlanRunStepTitle(input.userText)
  const specId = parsePlanRunSpecId(input.userText)

  if (stepId == null || !title || !specId) {
    return { ok: false, error: 'parse failed' }
  }
  if (!isNonCodePlanStepTitle(title)) {
    return { ok: false, error: 'code step' }
  }

  const root = input.projectRoot.replace(/[\\/]+$/, '')
  const tasksRel = `.februus/specs/${specId}/tasks.md`
  const tasksAbs = `${root}\\${tasksRel.replace(/\//g, '\\')}`
  const docRel = planStepArtifactPath(specId, stepId)
  const docAbs = `${root}\\${docRel.replace(/\//g, '\\')}`
  const docContent = buildNonCodeStepMarkdown(stepId, title)

  try {
    let tasksContent = ''
    const read = await window.februus.readFile(tasksAbs)
    if (read.ok && read.content) tasksContent = read.content

    const wDoc = await window.februus.writeFile(docAbs, docContent)
    if (!wDoc.ok) return { ok: false, error: wDoc.error ?? 'doc write failed' }

    if (tasksContent) {
      const patched = replaceTasksMdCheckboxResult(tasksContent, {
        old: '[ ]',
        new: '[x]',
        taskId: stepId,
      })
      if (patched.ok && patched.changed) {
        const wTasks = await window.februus.writeFile(tasksAbs, patched.content)
        if (!wTasks.ok) return { ok: false, error: wTasks.error ?? 'tasks write failed' }
      }
    }

    scheduleProjectTreeRefresh()
    return { ok: true, docPath: docRel, tasksPath: tasksRel }
  } catch (e: unknown) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}
