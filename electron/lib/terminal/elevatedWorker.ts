/**
 * Elevated shell worker — один UAC, дальше команды от администратора.
 * Windows only. Общение через named pipe (JSON lines).
 */
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { app } from 'electron'
import type { ResolvedTerminalShell } from '../../../src/types/settings'

const WORKER_PS1 = `
param([Parameter(Mandatory)][string]$PipeName)
$ErrorActionPreference = 'Stop'

function Invoke-FebruusShell {
  param([string]$Command, [string]$WorkingDir, [string]$ShellKind)
  if (-not (Test-Path -LiteralPath $WorkingDir)) {
    New-Item -ItemType Directory -Force -Path $WorkingDir | Out-Null
  }
  Set-Location -LiteralPath $WorkingDir
  $outFile = [System.IO.Path]::GetTempFileName()
  $errFile = [System.IO.Path]::GetTempFileName()
  try {
    if ($ShellKind -eq 'cmd') {
      $proc = Start-Process -FilePath 'cmd.exe' -ArgumentList @('/d','/s','/c', $Command) -WorkingDirectory $WorkingDir -Wait -PassThru -NoNewWindow -RedirectStandardOutput $outFile -RedirectStandardError $errFile
    } elseif ($ShellKind -eq 'pwsh') {
      $proc = Start-Process -FilePath 'pwsh.exe' -ArgumentList @('-NoProfile','-NonInteractive','-Command', $Command) -WorkingDirectory $WorkingDir -Wait -PassThru -NoNewWindow -RedirectStandardOutput $outFile -RedirectStandardError $errFile
    } else {
      $proc = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile','-NonInteractive','-Command', $Command) -WorkingDirectory $WorkingDir -Wait -PassThru -NoNewWindow -RedirectStandardOutput $outFile -RedirectStandardError $errFile
    }
    $stdout = Get-Content -LiteralPath $outFile -Raw -ErrorAction SilentlyContinue
    $stderr = Get-Content -LiteralPath $errFile -Raw -ErrorAction SilentlyContinue
    $output = [string]$stdout + [string]$stderr
    return @{ output = $output; exitCode = [int]$proc.ExitCode }
  } finally {
    Remove-Item -LiteralPath $outFile,$errFile -Force -ErrorAction SilentlyContinue
  }
}

$pipe = New-Object System.IO.Pipes.NamedPipeServerStream(
  $PipeName,
  [System.IO.Pipes.PipeDirection]::InOut,
  1,
  [System.IO.Pipes.PipeTransmissionMode]::Byte,
  [System.IO.Pipes.PipeOptions]::None
)

try {
  $pipe.WaitForConnection()
  $enc = New-Object System.Text.UTF8Encoding $false
  $reader = New-Object System.IO.StreamReader($pipe, $enc)
  $writer = New-Object System.IO.StreamWriter($pipe, $enc)
  $writer.AutoFlush = $true

  while ($true) {
    $line = $reader.ReadLine()
    if ($null -eq $line) { break }
    if ($line -eq '__EXIT__') { break }
    $req = $line | ConvertFrom-Json
    if ($req.op -eq 'ping') {
      $writer.WriteLine('{"ok":true}')
      continue
    }
    $result = Invoke-FebruusShell -Command $req.cmd -WorkingDir $req.cwd -ShellKind $req.shell
    $resp = @{
      id = $req.id
      output = $result.output
      exitCode = $result.exitCode
    } | ConvertTo-Json -Compress
    $writer.WriteLine($resp)
  }
} finally {
  if ($pipe.IsConnected) { $pipe.Disconnect() }
  $pipe.Dispose()
}
`

interface ElevatedResponse {
  id?: string
  output?: string
  exitCode?: number
  ok?: boolean
  error?: string
}

let pipeName: string | null = null
let client: net.Socket | null = null
let initPromise: Promise<{ ok: boolean; error?: string }> | null = null

function workerScriptPath(): string {
  return path.join(app.getPath('temp'), 'februus-elevated-worker.ps1')
}

function writeWorkerScript(): string {
  const p = workerScriptPath()
  fs.writeFileSync(p, WORKER_PS1, 'utf8')
  return p
}

function connectPipe(name: string, timeoutMs: number): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(`\\\\.\\pipe\\${name}`)
    const timer = setTimeout(() => {
      socket.destroy()
      reject(new Error('timeout'))
    }, timeoutMs)
    socket.once('connect', () => {
      clearTimeout(timer)
      resolve(socket)
    })
    socket.once('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
  })
}

function readLine(socket: net.Socket, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let buf = ''
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error('elevated response timeout'))
    }, timeoutMs)
    const onData = (chunk: Buffer) => {
      buf += chunk.toString()
      const idx = buf.indexOf('\n')
      if (idx >= 0) {
        cleanup()
        resolve(buf.slice(0, idx).trim())
      }
    }
    const onError = (err: Error) => {
      cleanup()
      reject(err)
    }
    const onClose = () => {
      cleanup()
      reject(new Error('elevated worker disconnected'))
    }
    const cleanup = () => {
      clearTimeout(timer)
      socket.off('data', onData)
      socket.off('error', onError)
      socket.off('close', onClose)
    }
    socket.on('data', onData)
    socket.on('error', onError)
    socket.on('close', onClose)
  })
}

async function sendLine(socket: net.Socket, line: string): Promise<ElevatedResponse> {
  socket.write(`${line}\n`)
  const raw = await readLine(socket, 130_000)
  try {
    return JSON.parse(raw) as ElevatedResponse
  } catch {
    return { error: raw || 'invalid json from elevated worker' }
  }
}

export function isElevatedWorkerRunning(): boolean {
  return client !== null && !client.destroyed
}

export function stopElevatedWorker(): void {
  if (client && !client.destroyed) {
    try {
      client.write('__EXIT__\n')
    } catch {
      /* ignore */
    }
    client.destroy()
  }
  client = null
  pipeName = null
  initPromise = null
}

export async function ensureElevatedWorker(): Promise<{ ok: boolean; error?: string }> {
  if (process.platform !== 'win32') {
    return { ok: false, error: 'Повышение прав доступно только на Windows.' }
  }
  if (client && !client.destroyed) {
    try {
      const ping = await sendLine(client, JSON.stringify({ op: 'ping' }))
      if (ping.ok) return { ok: true }
    } catch {
      stopElevatedWorker()
    }
  }
  if (initPromise) return initPromise

  initPromise = (async () => {
    const name = `februus-elev-${process.pid}-${Date.now()}`
    const script = writeWorkerScript()
    const launch = `
Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList @(
  '-NoProfile','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-File','${script.replace(/'/g, "''")}','-PipeName','${name}'
) -WindowStyle Hidden
`
    spawn('powershell.exe', ['-NoProfile', '-Command', launch], {
      windowsHide: true,
      detached: true,
      stdio: 'ignore',
    }).unref()

    const deadline = Date.now() + 45_000
    let lastErr = 'UAC отклонён или elevated worker не запустился'
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 500))
      try {
        const sock = await connectPipe(name, 2000)
        const ping = await sendLine(sock, JSON.stringify({ op: 'ping' }))
        if (ping.ok) {
          pipeName = name
          client = sock
          return { ok: true }
        }
        sock.destroy()
      } catch (e) {
        lastErr = e instanceof Error ? e.message : String(e)
      }
    }
    return { ok: false, error: lastErr }
  })()

  const result = await initPromise
  if (!result.ok) initPromise = null
  return result
}

export async function runElevatedCommand(opts: {
  id: string
  cmd: string
  cwd: string
  shell: ResolvedTerminalShell
  timeoutMs: number
}): Promise<{ output: string; exitCode?: number; error?: string }> {
  const ready = await ensureElevatedWorker()
  if (!ready.ok) return { output: '', error: ready.error ?? 'elevated worker failed' }
  if (!client || client.destroyed) {
    return { output: '', error: 'elevated worker not connected' }
  }

  const payload = JSON.stringify({
    id: opts.id,
    cmd: opts.cmd,
    cwd: opts.cwd,
    shell: opts.shell,
  })

  try {
    const resp = await sendLine(client, payload)
    if (resp.error) return { output: '', error: resp.error }
    return { output: resp.output ?? '', exitCode: resp.exitCode }
  } catch (e) {
    stopElevatedWorker()
    const msg = e instanceof Error ? e.message : String(e)
    return { output: '', error: msg }
  }
}
