/**
 * Subsystem coordinator — единая политика: что включено, кто исполняет запрос,
 * что инжектится в промпт. Без конфликтов между оркестратором, agent loop,
 * ECC (commands/rules/skills), memory.
 */
import type { AgentMode } from '../../types'
import type { OrchestratorSettings, SubsystemFlags } from '../../types/settings'
import type { ActiveCommand } from '../assets/commandInjector'

/** Как обрабатывается сообщение пользователя. */
export type AgentSendPath = 'agent_loop' | 'orchestrator'

export interface SubsystemRuntimeState {
  agentMode: AgentMode
  flags: SubsystemFlags
  orchestrator: OrchestratorSettings
  /** Сколько провайдеров настроено (для multi-model оркестратора). */
  providerCount: number
}

/**
 * Маршрутизация запроса (без side-effects):
 *
 * | Режим  | Оркестратор OFF     | Оркестратор ON + multi-model |
 * |--------|---------------------|------------------------------|
 * | Build  | agent_loop          | agent_loop (оркестратор игнор) |
 * | Plan   | agent_loop          | orchestrator pipeline        |
 *
 * Build и Plan по умолчанию через runAgentLoop (Februus agent).
 * Оркестратор только для Plan mode и только когда явно включён.
 */
export function resolveAgentSendPath(state: SubsystemRuntimeState): AgentSendPath {
  // Chat — text only via agent loop with empty tools (no orchestrator).
  if (state.agentMode === 'chat') return 'agent_loop'
  if (state.agentMode === 'build') return 'agent_loop'
  // Pentest — agent loop с полным набором инструментов (как Build).
  if (state.agentMode === 'pentest') return 'agent_loop'
  if (
    state.flags.orchestrator &&
    !state.orchestrator.singleModel &&
    state.providerCount > 1
  ) {
    return 'orchestrator'
  }
  return 'agent_loop'
}

export interface InjectionPolicy {
  memory: boolean
  skills: boolean
  skillsSemantic: boolean
  rules: boolean
  /** Инжект ECC slash-command в system prompt */
  commands: boolean
  hasActiveCommand: boolean
}

/** Что реально попадает в system prompt на этом шаге. */
export function resolveInjectionPolicy(
  flags: SubsystemFlags,
  activeCommand: ActiveCommand | null,
): InjectionPolicy {
  const commandsOn = flags.commands
  return {
    memory: flags.memory,
    skills: flags.skills,
    skillsSemantic: flags.skills && flags.skillsSemantic,
    rules: flags.rules,
    commands: commandsOn,
    hasActiveCommand: commandsOn && !!activeCommand?.template?.trim(),
  }
}

/** Человекочитаемый статус для UI / debug. */
export function describeActiveSubsystems(
  flags: SubsystemFlags,
  path: AgentSendPath,
): string {
  const parts: string[] = []
  if (path === 'agent_loop') parts.push('Agent loop')
  else if (path === 'orchestrator') parts.push('Orchestrator')

  if (flags.memory) parts.push('Memory')
  if (flags.skills) parts.push(flags.skillsSemantic ? 'Skills+semantic' : 'Skills')
  if (flags.rules) parts.push('Rules')
  if (flags.commands) parts.push('ECC commands')
  if (flags.orchestrator && path !== 'orchestrator') parts.push('Orchestrator (off in Build)')

  return parts.join(' · ')
}
