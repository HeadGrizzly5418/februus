/**
 * Permission gate — единый checkpoint перед выполнением любого tool.
 *
 * Заменяет разрозненные guards из buildPlan.ts / planRunGuard.ts / studyMode.ts
 * единым набором правил на режим (build/plan/pentest/study).
 *
 * Каждое правило: { tool, pattern, action: 'allow' | 'deny', reason? }
 * — первое подходящее правило побеждает.
 */

export type PermissionGateAction = 'allow' | 'deny'

export interface PermissionGateRule {
  /** Имя инструмента: write_file, str_replace, run_command, * */
  tool: string
  /** Паттерн пути: *.md, .februus/** , * */
  path: string
  /** Разрешить или запретить */
  action: PermissionGateAction
  /** Причина запрета (для deny) */
  reason?: string
  /** Только для определённого режима */
  mode?: 'build' | 'plan' | 'pentest'
}

export interface PermissionGateInput {
  toolName: string
  path: string
  mode: string
  phase: string
}

export function checkPermission(
  input: PermissionGateInput,
  extraRules: PermissionGateRule[] = [],
): { allowed: boolean; reason?: string } {
  const { toolName, path, mode, phase } = input

  const rules: PermissionGateRule[] = [
    // Plan run: только чекбокс tasks.md, никаких записей исходников
    { tool: 'write_file', path: '.februus/**', action: 'allow', mode: 'plan' },
    { tool: 'write_file', path: '*', action: 'deny', mode: 'plan', reason: 'Plan mode: только анализ, без записи файлов.' },
    { tool: 'run_command', path: '*', action: 'deny', mode: 'plan', reason: 'Plan mode: без выполнения команд.' },
    { tool: 'str_replace', path: '**/tasks.md', action: 'allow', mode: 'plan' },
    { tool: 'str_replace', path: '*', action: 'deny', mode: 'plan', reason: 'Plan mode: только чекбокс tasks.md.' },

    // Build: защита от перезаписи tasks.md (разрешён только чекбокс)
    { tool: 'write_file', path: '**/tasks.md', action: 'deny', mode: 'build', reason: 'План уже на диске. Только чекбокс через str_replace, не write_file.' },
    { tool: 'str_replace', path: '**/tasks.md', action: 'allow', mode: 'build' },

    // Build save_plan: только tasks.md
    { tool: 'write_file', path: '**/tasks.md', action: 'allow' },

    // Study mode: read-only
    { tool: 'write_file', path: '*', action: 'deny', reason: 'Study mode: только чтение, без записи.' },
    { tool: 'str_replace', path: '*', action: 'deny', reason: 'Study mode: только чтение, без правок.' },
    { tool: 'run_command', path: '*', action: 'deny', reason: 'Study mode: без выполнения команд.' },

    // По умолчанию — всё разрешено
    { tool: '*', path: '*', action: 'allow' },
  ]

  const allRules = [...extraRules, ...rules]

  for (const rule of allRules) {
    if (rule.mode && rule.mode !== mode) continue
    if (!pathMatches(rule.path, path)) continue
    if (rule.tool !== '*' && rule.tool !== toolName) continue
    if (rule.action === 'deny') {
      return { allowed: false, reason: rule.reason }
    }
    if (rule.action === 'allow') {
      return { allowed: true }
    }
  }

  return { allowed: true }
}

function pathMatches(pattern: string, value: string): boolean {
  if (pattern === '*') return true
  const normValue = value.replace(/\\/g, '/')
  const normPattern = pattern.replace(/\\/g, '/')
  if (normPattern === normValue) return true
  const regexStr = '^' + normPattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '___DOUBLESTAR___')
    .replace(/\*/g, '[^/]*')
    .replace(/___DOUBLESTAR___/g, '.*')
    .replace(/\?/g, '.') + '$'
  try {
    return new RegExp(regexStr, 'i').test(normValue)
  } catch {
    return false
  }
}
