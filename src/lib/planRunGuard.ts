/**
 * Plan Run (один шаг из Plan-панели): tasks.md только read-only в контексте;
 * на диске — только str_replace чекбокса по task_id.
 */
import { isTasksMdPath } from './buildPlan'
import {
  looksLikeSinglePlanRunStep,
  parsePlanRunStepId,
  parsePlanRunStepTitle,
} from './buildIntent'
import { checkboxChar, getTaskCheckboxStatus } from './tasksMdReplace'

export function isCheckboxMarkOnly(s: string): boolean {
  const t = s.trim()
  return /^\[[ x~!]\]$/i.test(t) || /^\[[ x~!]\]\s*$/i.test(t)
}

/** Путь из заголовка шага: «landing/index.html — разметка». */
export function parsePlanRunArtifactPath(title: string | null | undefined): string | null {
  if (!title?.trim()) return null
  const head = title.trim().split(/\s*[—–-]\s+/)[0]?.trim() ?? ''
  if (/^[\w./-]+\.[a-z0-9]{1,8}$/i.test(head)) return head.replace(/\\/g, '/')
  const m = /([\w./-]+\.(?:html|css|js|ts|tsx|jsx|py|json|md|bat|sh))/i.exec(title)
  return m ? m[1].replace(/\\/g, '/') : null
}

export function planRunHasStepArtifact(changedFiles?: ReadonlySet<string> | null): boolean {
  if (!changedFiles?.size) return false
  for (const p of changedFiles) {
    if (!isTasksMdPath(p)) return true
  }
  return false
}

/** Gemma часто шлёт целую строку задачи вместо new="[x]" — нормализуем. */
export function normalizePlanRunCheckboxNew(
  newStr: string,
  userTask?: string | null,
): string {
  const t = newStr.trim()
  if (isCheckboxMarkOnly(t)) return t
  const line = /^\s*-\s*\[([ x~!])\]/i.exec(t)
  if (line) return `[${line[1]}]`
  const mark = /\[[ x~!]\]/i.exec(t)
  if (mark) return mark[0].replace(/\s/g, '')
  if (userTask && /new="\[x\]"|new=\[x\]/i.test(userTask)) return '[x]'
  return newStr
}

export function planRunTasksMdBeforeArtifactBlockReason(
  path: string,
  userTask: string | null | undefined,
  hasArtifact: boolean,
): string | null {
  if (!isTasksMdPath(path)) return null
  if (!userTask || !looksLikeSinglePlanRunStep(userTask)) return null
  if (hasArtifact) return null
  const artifact = parsePlanRunArtifactPath(parsePlanRunStepTitle(userTask))
  return (
    `[str_replace ${path}] ЗАБЛОКИРОВАН: сначала создай исходник шага. ` +
    `НЕ трогай tasks.md до write_file. ` +
    (artifact
      ? `Следующий tool: write_file("${artifact}", content=…).`
      : 'Следующий tool: write_file по задаче шага.')
  )
}

export function buildPlanRunWriteFirstNudge(userTask: string): string | null {
  if (!looksLikeSinglePlanRunStep(userTask)) return null
  const artifact = parsePlanRunArtifactPath(parsePlanRunStepTitle(userTask))
  const stepId = parsePlanRunStepId(userTask)
  const lines = [
    '[PLAN RUN — сначала исходники]',
    'tasks.md трогать рано. НЕ str_replace/read_file tasks.md.',
  ]
  if (artifact) {
    lines.push(`Следующий tool: write_file("${artifact}", content=…).`)
  } else {
    lines.push('Следующий tool: write_file — файл по заголовку шага.')
  }
  if (stepId != null) {
    lines.push(
      `После файла на диске — один раз: str_replace task_id=${stepId} new="[x]" (только "[x]", не всю строку).`,
      'Затем finish_task.',
    )
  }
  return lines.join(' ')
}

export function planRunTasksMdReadBlockReason(
  path: string,
  userTask: string | null | undefined,
): string | null {
  if (!isTasksMdPath(path)) return null
  if (!userTask || !looksLikeSinglePlanRunStep(userTask)) return null
  const stepId = parsePlanRunStepId(userTask)
  return (
    `[read ${path}] ЗАБЛОКИРОВАН: план уже в system prompt (блок [CURRENT PLAN]). ` +
    `Не читай tasks.md. ` +
    (stepId != null
      ? `Следующий шаг после исходников: str_replace task_id=${stepId} new="[x]" — один раз, затем finish_task.`
      : 'Работай с исходниками проекта.')
  )
}

export function planRunTasksMdWriteBlockReason(
  path: string,
  userTask: string | null | undefined,
): string | null {
  if (!isTasksMdPath(path)) return null
  if (!userTask || !looksLikeSinglePlanRunStep(userTask)) return null
  return (
    `[write_file ${path}] ЗАБЛОКИРОВАН в Plan Run. ` +
    `Не переписывай план. Только str_replace task_id=<N> new="[x]" после создания исходников.`
  )
}

export function planRunCheckboxBlockReason(
  content: string,
  userTask: string | null | undefined,
  taskId: number | undefined,
  newStr: string,
): string | null {
  if (!userTask || !looksLikeSinglePlanRunStep(userTask)) return null
  if (taskId == null) return null

  const stepId = parsePlanRunStepId(userTask)
  if (stepId != null && Math.abs(taskId - stepId) > 1e-9) return null

  const next = checkboxChar(newStr)
  const status = getTaskCheckboxStatus(content, taskId)
  if (status == null) return null

  if (status === 'done' && next !== 'x') {
    return (
      `[str_replace tasks.md] ЗАПРЕЩЕНО: шаг #${taskId} уже [x]. ` +
      `Не откатывай на [~]/[ ]. Вызови finish_task.`
    )
  }

  if (status === 'done' && next === 'x') {
    return (
      `[str_replace tasks.md] Шаг #${taskId} УЖЕ [x] — изменений нет. ` +
      `Не повторяй str_replace. Следующий tool: finish_task с резюме.`
    )
  }

  // Plan Run: только финальная отметка [x], без лишнего [~]
  if (next === '~' || next === ' ') {
    const onlyX = /new="\[x\]"|new=\[x\]/i.test(userTask) || /new="\[x\]"/i.test(userTask)
    if (onlyX || stepId != null) {
      return (
        `[str_replace tasks.md] Plan Run: шаг #${taskId} — сразу new="[x]" после исходников. ` +
        `Не ставь [~] и не read_file tasks.md.`
      )
    }
  }

  return null
}

export function planRunTasksMdStrReplaceBlockReason(
  path: string,
  userTask: string | null | undefined,
  taskId: number | undefined,
  newStr: string,
  existingContent?: string | null,
  hasArtifact = true,
): string | null {
  if (!isTasksMdPath(path)) return null
  if (!userTask || !looksLikeSinglePlanRunStep(userTask)) return null

  const beforeArtifact = planRunTasksMdBeforeArtifactBlockReason(path, userTask, hasArtifact)
  if (beforeArtifact) return beforeArtifact

  const normalizedNew = normalizePlanRunCheckboxNew(newStr, userTask)

  if (existingContent?.trim() && taskId != null) {
    const noop = planRunCheckboxBlockReason(existingContent, userTask, taskId, normalizedNew)
    if (noop) return noop
  }

  const stepId = parsePlanRunStepId(userTask)
  const title = parsePlanRunStepTitle(userTask)

  if (taskId == null) {
    return (
      `[str_replace ${path}] Plan Run: укажи task_id` +
      (stepId != null ? `=${stepId}` : '') +
      ` и new="[x]" (или [~]). Не редактируй текст плана — только чекбокс.`
    )
  }

  if (
    normalizedNew.split('\n').length > 2 ||
    (normalizedNew.length > 12 && !isCheckboxMarkOnly(normalizedNew))
  ) {
    return (
      `[str_replace ${path}] Plan Run: new= только чекбокс ([ ] / [~] / [x]). ` +
      `Не меняй заголовки, пункты и форматирование плана. ` +
      `Пример: task_id=${taskId} new="[x]" — не всю строку «- [ ] ${taskId}. …».`
    )
  }

  if (stepId != null && Math.abs(taskId - stepId) > 1e-9) {
    return (
      `[str_replace ${path}] Plan Run: task_id=${taskId}, нужен task_id=${stepId}` +
      (title ? ` («${title.slice(0, 60)}»)` : '') +
      `.`
    )
  }

  return null
}

export function buildPlanRunCompletionNudge(
  userTask: string,
  createdPaths: string[],
  checkboxDone: boolean,
): string | null {
  if (!looksLikeSinglePlanRunStep(userTask) || createdPaths.length === 0) return null
  const stepId = parsePlanRunStepId(userTask)
  const lines = [
    '[PLAN RUN — прогресс сессии]',
    `Исходники уже созданы/изменены (${createdPaths.length}):`,
    ...createdPaths.slice(0, 8).map((p) => `- ${p}`),
    ...(createdPaths.length > 8 ? [`- …ещё ${createdPaths.length - 8}`] : []),
  ]
  if (checkboxDone) {
    lines.push(
      '',
      'Чекбокс в tasks.md уже обновлён. Вызови finish_task с кратким резюме.',
      'НЕ read_file и НЕ str_replace tasks.md.',
    )
  } else if (stepId != null) {
    lines.push(
      '',
      `Шаг #${stepId} по сути выполнен — осталось ОДИН раз:`,
      `str_replace task_id=${stepId} new="[x]" (path tasks.md).`,
      'Затем finish_task. НЕ read_file tasks.md. НЕ правь текст плана.',
    )
  }
  return lines.join('\n')
}

/** Force-finish: модель перезаписывает тот же файл — остановить цикл. */
export function buildPlanRunForceFinishNudge(
  userTask: string,
  createdPaths: string[],
): string {
  const stepId = parsePlanRunStepId(userTask)
  const pathHint = createdPaths[0] ?? 'файл'
  return (
    `[PLAN RUN — СТОП ЦИКЛ] Файл "${pathHint}" уже на диске. ` +
    'НЕ пиши его снова. ' +
    (stepId != null
      ? `str_replace task_id=${stepId} new="[x]" (path tasks.md). Затем finish_task.`
      : 'Вызови finish_task.') +
    ' Если не сработает str_replace — просто finish_task.'
  )
}
