import type { AgentMode } from '../../types'
import type {
  ResolvedTerminalShell,
  TerminalSettings,
  TerminalShell,
} from '../../types/settings'

export interface TerminalRequestOptions {
  cwd?: string
  timeout?: number
  shell?: TerminalShell
  elevated?: boolean
}

export interface ResolvedTerminalRun {
  shell: ResolvedTerminalShell
  elevated: boolean
}

export function resolveTerminalShell(
  shell: TerminalShell,
  platform: string,
  agentMode?: AgentMode,
): ResolvedTerminalShell {
  if (shell !== 'auto') return shell
  if (platform === 'win32') {
    return agentMode === 'pentest' ? 'powershell' : 'powershell'
  }
  return 'cmd'
}

export function resolveTerminalRun(
  settings: TerminalSettings,
  platform: string,
  agentMode: AgentMode,
  overrides?: Pick<TerminalRequestOptions, 'shell' | 'elevated'>,
): ResolvedTerminalRun {
  const shellPref = overrides?.shell ?? settings.shell
  const elevated = overrides?.elevated ?? settings.elevated

  return {
    shell: resolveTerminalShell(shellPref, platform, agentMode),
    elevated: platform === 'win32' && elevated,
  }
}
