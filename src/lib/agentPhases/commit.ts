/**
 * Phase 5: Commit — persist changes and crystallize learning.
 *
 * Ported from Sharrowkin's Commit phase. After successful stabilization:
 * 1. Git add + commit the changed files
 * 2. Save successful solution to memory (when memory is available)
 * 3. Record architectural decisions if detected
 */

import { MemoryBridge } from '../memory/bridge'
import { buildTermRequestOpts } from '../terminal/termRequestOpts'

export interface CommitResult {
  /** Whether git commit succeeded. */
  committed: boolean
  /** Git commit hash (if committed). */
  commitHash?: string
  /** Commit message used. */
  message?: string
  /** Whether memory was saved. */
  memorySaved: boolean
  /** Combined feedback for the user. */
  summary: string
}

// ═══════════════════════════════════════════════════════════════════════════
// Main function
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Commit changes to git and save to memory.
 *
 * @param projectRoot - Project root directory
 * @param changedFiles - Files that were modified
 * @param task - Original task description (for commit message + memory)
 * @param summary - Agent's summary of what was done
 * @param toolsUsed - Tools that were used during the task
 */
export async function commit(
  projectRoot: string,
  changedFiles: string[],
  task: string,
  summary: string,
  toolsUsed: string[],
): Promise<CommitResult> {
  const results: string[] = []
  let committed = false
  let commitHash: string | undefined
  let message: string | undefined
  let memorySaved = false

  // 1. Git commit (if git is available and files changed)
  if (changedFiles.length > 0) {
    try {
      const gitResult = await gitCommit(projectRoot, changedFiles, task, summary)
      committed = gitResult.success
      commitHash = gitResult.hash
      message = gitResult.message
      if (gitResult.message) results.push(`Git: ${gitResult.message}`)
      if (gitResult.error) results.push(`Git error: ${gitResult.error}`)
    } catch (e) {
      results.push(`Git failed: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  // 2. Save to memory (best-effort)
  try {
    await saveToMemory(projectRoot, task, summary, changedFiles, toolsUsed)
    memorySaved = true
    results.push('Memory: saved')
  } catch (e) {
    results.push(`Memory save failed: ${e instanceof Error ? e.message : String(e)}`)
  }

  return {
    committed,
    commitHash,
    message,
    memorySaved,
    summary: results.join('\n'),
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// Git operations
// ═══════════════════════════════════════════════════════════════════════════

async function gitCommit(
  projectRoot: string,
  files: string[],
  task: string,
  agentSummary: string,
): Promise<{ success: boolean; hash?: string; message?: string; error?: string }> {
  if (!window.februus.term) {
    return { success: false, error: 'Terminal unavailable' }
  }

  // Generate commit message from task
  const msg = agentSummary.slice(0, 200) || `februus: ${task.slice(0, 100)}`

  // Stage files
  const addResult = await window.februus.term.request(
    `git add ${files.map((f) => `"${f}"`).join(' ')}`,
    buildTermRequestOpts({ cwd: projectRoot }),
  )
  if (!addResult.ok || !addResult.decision.autoApprovable) {
    return { success: false, error: 'Failed to stage files' }
  }
  await window.februus.term.confirm(addResult.id, 'run')
  await pollTerminalSimple(addResult.id, 10_000)

  // Commit
  const commitResult = await window.februus.term.request(
    `git commit -m "${msg.replace(/"/g, '\\"')}"`,
    buildTermRequestOpts({ cwd: projectRoot }),
  )
  if (!commitResult.ok) {
    return { success: false, error: commitResult.error }
  }
  if (!commitResult.decision.autoApprovable) {
    return { success: false, error: 'Commit requires confirmation' }
  }
  await window.februus.term.confirm(commitResult.id, 'run')
  const entry = await pollTerminalSimple(commitResult.id, 15_000)

  if (entry.status === 'done' && (entry.exitCode ?? 0) === 0) {
    // Get commit hash
    const hashResult = await window.februus.term.request(
      'git rev-parse --short HEAD',
      buildTermRequestOpts({ cwd: projectRoot }),
    )
    let hash: string | undefined
    if (hashResult.ok && hashResult.decision.autoApprovable) {
      await window.februus.term.confirm(hashResult.id, 'run')
      const hashEntry = await pollTerminalSimple(hashResult.id, 5_000)
      hash = hashEntry.output?.trim()
    }

    return { success: true, hash, message: msg }
  }

  return {
    success: false,
    error: entry.output ?? 'Commit failed',
    message: msg,
  }
}

async function pollTerminalSimple(id: string, timeoutMs: number): Promise<any> {
  if (!window.februus.term) return { status: 'error', output: '' }
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await window.februus.term.status(id)
      if (res.ok) {
        const st = res.entry.status
        if (st === 'done' || st === 'error' || st === 'timeout' || st === 'user_cancelled') {
          return res.entry
        }
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 300))
  }
  return { status: 'timeout', output: '' }
}

// ═══════════════════════════════════════════════════════════════════════════
// Memory save
// ═══════════════════════════════════════════════════════════════════════════

async function saveToMemory(
  projectRoot: string,
  task: string,
  summary: string,
  changedFiles: string[],
  toolsUsed: string[],
): Promise<void> {
  // Save via MemoryBridge (4-layer system)
  try {
    const bridge = new MemoryBridge(projectRoot)
    await bridge.learnSuccess({
      task,
      states: [summary],
      actions: toolsUsed,
      finalAnswer: summary,
      toolsUsed,
      changedFiles,
    })
  } catch {
    // best-effort
  }

  // Also save to legacy memory files (backward compatibility)
  try {
    const existing = await window.februus.memory.readFile(projectRoot, 'project')
    const content = existing.ok ? existing.content : ''

    const entry = [
      `\n## ${new Date().toISOString().slice(0, 10)} — ${task.slice(0, 80)}`,
      `**Changed:** ${changedFiles.slice(0, 5).join(', ')}`,
      `**Tools:** ${toolsUsed.slice(0, 5).join(', ')}`,
      `**Result:** ${summary.slice(0, 300)}`,
      '',
    ].join('\n')

    // Append to project memory (keep last 50 entries)
    const entries = content.split(/^## /m).filter((e) => e.trim())
    entries.push(entry.replace(/^\n/, ''))
    const trimmed = entries.slice(-50)
    const newContent = trimmed.map((e) => `## ${e}`).join('\n')

    await window.februus.memory.writeFile(projectRoot, 'project', newContent)
  } catch {
    // best-effort
  }
}
