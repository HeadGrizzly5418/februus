/**
 * Запуск shell-команды: обычный spawn или elevated worker.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import type { ResolvedTerminalShell } from '../../../src/types/settings'
import { runElevatedCommand } from './elevatedWorker'

export interface ShellRunOptions {
  cmd: string
  cwd: string
  timeoutMs: number
  shell: ResolvedTerminalShell
  elevated: boolean
  onOutput: (chunk: string) => void
}

export interface ShellRunResult {
  exitCode?: number
  timedOut: boolean
  spawnError?: string
}

function escapePsLiteral(s: string): string {
  return s.replace(/'/g, "''")
}

function buildSpawn(cmd: string, cwd: string, shell: ResolvedTerminalShell): {
  file: string
  args: string[]
} {
  if (shell === 'cmd') {
    return {
      file: process.env.ComSpec ?? 'cmd.exe',
      args: ['/d', '/s', '/c', cmd],
    }
  }
  const exe = shell === 'pwsh' ? 'pwsh.exe' : 'powershell.exe'
  const utf8Prefix =
    '[Console]::OutputEncoding = [Text.UTF8Encoding]::UTF8; ' +
    '$OutputEncoding = [Text.UTF8Encoding]::UTF8; '
  const psCmd =
    utf8Prefix +
    `Set-Location -LiteralPath '${escapePsLiteral(cwd)}'; ` +
    `${cmd}; if ($null -ne $LASTEXITCODE) { exit $LASTEXITCODE }`
  return {
    file: exe,
    args: ['-NoProfile', '-NonInteractive', '-Command', psCmd],
  }
}

export async function runShellCommand(opts: ShellRunOptions): Promise<ShellRunResult> {
  if (opts.elevated) {
    const elevatedPromise = runElevatedCommand({
      id: crypto.randomUUID(),
      cmd: opts.cmd,
      cwd: opts.cwd,
      shell: opts.shell,
      timeoutMs: opts.timeoutMs,
    })
    const timeoutPromise = new Promise<{ output: string; exitCode?: number; error?: string }>(
      (resolve) => {
        setTimeout(
          () => resolve({ output: '', error: 'timeout', exitCode: undefined }),
          opts.timeoutMs,
        )
      },
    )
    const result = await Promise.race([elevatedPromise, timeoutPromise])
    if (result.error === 'timeout') {
      return { timedOut: true, exitCode: undefined }
    }
    if (result.error) {
      // Любой сбой elevated (UAC 45s, stale pipe, disconnect) → обычный spawn.
      // Build smoke-checks не требуют admin; повтор без elevated почти всегда успешен.
      return runShellCommand({ ...opts, elevated: false })
    }
    if (result.output) opts.onOutput(result.output)
    return { timedOut: false, exitCode: result.exitCode ?? 0 }
  }

  const { file, args } = buildSpawn(opts.cmd, opts.cwd, opts.shell)

  return new Promise((resolve) => {
    let timedOut = false
    let child: ChildProcess

    try {
      child = spawn(file, args, {
        cwd: opts.cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      })
    } catch (e) {
      resolve({
        timedOut: false,
        spawnError: e instanceof Error ? e.message : String(e),
      })
      return
    }

    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGTERM')
      setTimeout(() => {
        try {
          child.kill('SIGKILL')
        } catch {
          /* already dead */
        }
      }, 2000)
    }, opts.timeoutMs)

    child.stdout?.on('data', (chunk: Buffer) => opts.onOutput(chunk.toString()))
    child.stderr?.on('data', (chunk: Buffer) => opts.onOutput(chunk.toString()))

    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ timedOut, exitCode: code ?? undefined })
    })

    child.on('error', (err) => {
      clearTimeout(timer)
      resolve({ timedOut: false, spawnError: err.message })
    })
  })
}
