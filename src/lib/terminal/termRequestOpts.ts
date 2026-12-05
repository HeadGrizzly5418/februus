import { useStore } from '../../store'
import type { ResolvedTerminalShell } from '../../types/settings'
import type { TerminalRequestOptions } from './resolveTermRequest'
import { resolveTerminalRun } from './resolveTermRequest'

/**
 * CMD-синтаксис, который НЕ исполняется в Windows PowerShell 5.1 (powershell.exe).
 * Модели (особенно gpt-5.1-codex-mini / deepseek) часто генерируют именно cmd:
 * `a && b`, `a || b`, `2>nul`, `cd /d ...`, `if exist`, `exit /b`. В PowerShell
 * это валит команду с `ParserError: InvalidEndOfLine`. cmd.exe выполняет всё это
 * корректно, поэтому такие команды роутим в cmd.
 */
export function looksLikeCmdBatchSyntax(command: string): boolean {
  const c = command.trim()
  return (
    /^\s*if\s+(?:not\s+)?exist\s+/i.test(c) ||
    /^\s*@\s*echo\b/i.test(c) ||
    /\bexit\s+\/b\b/i.test(c) ||
    /^\s*call\s+/i.test(c) ||
    // Цепочки && / || не поддерживаются Windows PowerShell 5.1.
    /(?:^|[^&|])(?:&&|\|\|)(?:[^&|]|$)/.test(c) ||
    // cmd-редиректы в "пустоту": 2>nul, 1>nul, >nul (PowerShell хочет $null).
    /[12]?>\s*nul\b/i.test(c) ||
    // cd /d — флаг существует только в cmd.
    /\bcd\s+\/d\b/i.test(c)
  )
}

/** Подготовка команды и shell для run_command (Windows batch vs PowerShell). */
export function prepareShellRun(
  command: string,
  shell: ResolvedTerminalShell,
): { command: string; shell: ResolvedTerminalShell } {
  const cmd = command.trim()
  if (looksLikeCmdBatchSyntax(cmd)) {
    return { command: cmd, shell: 'cmd' }
  }
  return { command: cmd, shell }
}

/** Опции shell/elevated для IPC term:request из текущего store. */
export function buildTermRequestOpts(
  base?: TerminalRequestOptions,
  command?: string,
): TerminalRequestOptions & { shell: 'cmd' | 'powershell' | 'pwsh'; elevated: boolean } {
  const { terminal, agentMode } = useStore.getState()
  const platform = window.februus?.platform ?? 'win32'
  const resolved = resolveTerminalRun(terminal, platform, agentMode, base)
  // Build/Plan: smoke-check (start.bat, python --version) не нужен UAC.
  // Elevated worker ждёт UAC до 45s → каждая run_command «висит» минуту.
  const elevated = agentMode === 'pentest' && resolved.elevated
  const prepared = command
    ? prepareShellRun(command, resolved.shell)
    : { command: '', shell: resolved.shell }
  return {
    ...base,
    shell: prepared.shell,
    elevated,
  }
}
