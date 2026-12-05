/**
 * OS notification when the agent successfully calls finish_task.
 */

import type { AgentMode } from '../types'
import { getLanguage } from './i18n'
import { showOsNotification } from './osNotification'
import { playVkMessageChime } from './notificationSounds'

const LS_KEY = 'februus-agent-notify-v1'

export interface AgentNotifySettings {
  /** Master switch. */
  enabled: boolean
  /** Notify only when Februus is in background or unfocused (Cursor-style). */
  onlyWhenUnfocused: boolean
  /** Звук «как сообщение VK» при завершении агента. */
  soundEnabled: boolean
}

export const DEFAULT_AGENT_NOTIFY_SETTINGS: AgentNotifySettings = {
  enabled: true,
  onlyWhenUnfocused: true,
  soundEnabled: true,
}

export function loadAgentNotifySettings(): AgentNotifySettings {
  if (typeof localStorage === 'undefined') {
    return { ...DEFAULT_AGENT_NOTIFY_SETTINGS }
  }
  try {
    const raw = localStorage.getItem(LS_KEY)
    if (!raw) return { ...DEFAULT_AGENT_NOTIFY_SETTINGS }
    const parsed = JSON.parse(raw) as Partial<AgentNotifySettings>
    return {
      ...DEFAULT_AGENT_NOTIFY_SETTINGS,
      ...parsed,
    }
  } catch {
    return { ...DEFAULT_AGENT_NOTIFY_SETTINGS }
  }
}

export function saveAgentNotifySettings(s: AgentNotifySettings): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(s))
  } catch {
    /* ignore */
  }
}

/** Whether the Februus window is in the foreground (focused, not minimized). */
export async function isFebruusWindowActive(): Promise<boolean> {
  if (typeof window !== 'undefined' && window.februus?.window?.isActive) {
    try {
      return await window.februus.window.isActive()
    } catch {
      /* fallback below */
    }
  }
  if (typeof document === 'undefined') return true
  return !document.hidden && document.hasFocus()
}

/** Should we show a desktop notification (not sound — see notifyAgentFinished). */
export function shouldShowAgentOsNotification(
  settings: AgentNotifySettings,
  windowActive: boolean,
): boolean {
  if (!settings.enabled) return false
  if (!settings.onlyWhenUnfocused) return true
  return !windowActive
}

/** Should we play the completion chime (always when enabled — even if window focused). */
export function shouldPlayAgentSound(settings: AgentNotifySettings): boolean {
  return settings.enabled && settings.soundEnabled
}

export function trimAgentNotifySummary(summary: string, max = 140): string {
  const t = summary
    .replace(/^\[finish_task\]\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!t) return ''
  if (t.length <= max) return t
  return `${t.slice(0, max - 1)}…`
}

export function agentNotifyTitles(mode: AgentMode): { title: string; fallbackBody: string } {
  const en = getLanguage() === 'en'
  if (mode === 'plan') {
    return en
      ? { title: 'Februus · Plan done', fallbackBody: 'The agent finished the plan.' }
      : { title: 'Februus · План готов', fallbackBody: 'Агент завершил работу в режиме Plan.' }
  }
  if (mode === 'pentest') {
    return en
      ? { title: 'Februus · Pentest done', fallbackBody: 'The security audit finished.' }
      : { title: 'Februus · Pentest готов', fallbackBody: 'Агент завершил аудит безопасности.' }
  }
  return en
    ? { title: 'Februus · Build done', fallbackBody: 'The agent finished the task.' }
    : { title: 'Februus · Build готов', fallbackBody: 'Агент завершил задачу.' }
}

/** Call after successful finish_task (not on abort / incomplete). */
export async function notifyAgentFinished(args: {
  summary: string
  mode: AgentMode
}): Promise<boolean> {
  const settings = loadAgentNotifySettings()
  if (!settings.enabled) return false

  const windowActive = await isFebruusWindowActive()

  if (shouldPlayAgentSound(settings)) {
    void playVkMessageChime()
  }

  if (!shouldShowAgentOsNotification(settings, windowActive)) return false

  const { title, fallbackBody } = agentNotifyTitles(args.mode)
  const body = trimAgentNotifySummary(args.summary) || fallbackBody
  return showOsNotification(title, body)
}
