/**
 * Read-only «изучи проект» — как IDE: читать, понять, отчёт на диск.
 * Исходники не трогаем — потом Build не путается и не перезаписывает.
 */
import { isReadOnlyStudyRequest } from '../buildIntent'

/** Единый файл отчёта — агент и следующие сессии читают его из контекста. */
export const PROJECT_STUDY_REL = '.februus/project-study.md'

export const STUDY_TOOL_ALLOWLIST = new Set([
  'list_files',
  'find_files',
  'read_file',
  'search_workspace',
  'find_symbol',
  'graph_query',
  'write_file',
  'str_replace',
  'finish_task',
])

export function isProjectStudyPath(path: string): boolean {
  const p = path.replace(/\\/g, '/').replace(/^\.\//, '').trim().toLowerCase()
  return p === PROJECT_STUDY_REL || p.endsWith('/project-study.md')
}

/** Блок write/str_replace/delete исходников в режиме изучения. */
export function studyMutatingToolBlockReason(
  path: string,
  userTask?: string | null,
): string | null {
  if (!userTask?.trim() || !isReadOnlyStudyRequest(userTask)) return null
  if (isProjectStudyPath(path)) return null
  return (
    `Режим изучения: исходники только read_file/search/graph_query. ` +
    `Не write_file/str_replace «${path}». Отчёт — только \`${PROJECT_STUDY_REL}\`.`
  )
}

export async function ensureGraphForStudy(projectRoot: string): Promise<void> {
  const api = window.februus?.understand
  if (!api || !projectRoot) return
  try {
    const status = await api.status(projectRoot)
    if (status?.ok && status.hasGraph) return
    await api.scan(projectRoot)
  } catch {
    /* graph optional */
  }
}

export async function loadExistingProjectStudySnippet(projectRoot: string): Promise<string> {
  if (!projectRoot || !window.februus?.readFile) return ''
  const abs = `${projectRoot.replace(/[\\/]+$/, '')}\\${PROJECT_STUDY_REL.replace(/\//g, '\\')}`
  try {
    const res = await window.februus.readFile(abs)
    if (!res.ok || !res.content?.trim()) return ''
    const body = res.content.trim().slice(0, 6000)
    return [
      '',
      '[PROJECT STUDY — уже на диске; дополни/обнови при необходимости]',
      body,
    ].join('\n')
  } catch {
    return ''
  }
}

export function buildStudySnippet(userText: string): string {
  const q = userText.split('\n\n[Контекст проекта]')[0]?.trim().slice(0, 240) ?? ''
  return [
    '# РЕЖИМ ИЗУЧЕНИЯ ПРОЕКТА (read-only)',
    '',
    'Задача: понять существующий код/структуру и зафиксировать отчёт — без правок исходников.',
    '',
    'Разрешено:',
    '- list_files / find_files / read_file / search_workspace / graph_query',
    `- write_file или str_replace ТОЛЬКО \`${PROJECT_STUDY_REL}\` (отчёт)`,
    '',
    'Запрещено:',
    '- write_file / str_replace / delete_path для src/, landing/, package.json и любых исходников',
    '- run_command (если не попросили явно запустить тест)',
    '- tasks.md, plan.md — не трогать',
    '',
    'Порядок:',
    '1. graph_query overview → find_files/read_file по нужным путям',
    '2. write_file `' + PROJECT_STUDY_REL + '` — структура, entry points, стек, ключевые модули, «куда править что»',
    '3. finish_task — одно предложение «отчёт сохранён»',
    '',
    `Запрос: «${q}».`,
  ].join('\n')
}
