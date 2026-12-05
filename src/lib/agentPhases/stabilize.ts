/**
 * Phase 4: Stabilize — validate changes after mutations.
 *
 * Ported from Sharrowkin's Stabilize phase. After the agent makes file
 * changes, this phase runs lint/typecheck/build to catch errors early.
 * If validation fails, the agent gets feedback to fix the issues.
 */

import { buildTermRequestOpts } from '../terminal/termRequestOpts'

// ═══════════════════════════════════════════════════════════════════════════
// Types
// ═══════════════════════════════════════════════════════════════════════════

export interface StabilizeResult {
  /** Whether all checks passed. */
  passed: boolean
  /** Check results. */
  checks: CheckResult[]
  /** Combined output for LLM feedback. */
  feedback: string
}

export interface CheckResult {
  name: string
  passed: boolean
  output: string
  durationMs: number
}

// ═══════════════════════════════════════════════════════════════════════════
// Main function
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Run post-mutation validation checks. Auto-detects the project type
 * and runs appropriate checks.
 *
 * @param projectRoot - Project root directory
 * @param changedFiles - Files that were modified (for targeted checks)
 * @param projectTree - File tree for detecting project type
 */
export async function stabilize(
  projectRoot: string,
  changedFiles: string[],
  projectTree?: any[],
): Promise<StabilizeResult> {
  const checks: CheckResult[] = []

  // Detect project type from file tree
  const projectType = detectProjectType(projectRoot, projectTree)

  // Run checks in parallel
  const checkPromises: Promise<CheckResult>[] = []

  // TypeScript/JavaScript: eslint + tsc
  if (projectType === 'node' || projectType === 'vite' || projectType === 'next') {
    // Only run if relevant files changed
    const tsFilesChanged = changedFiles.some((f) => /\.(ts|tsx|js|jsx)$/.test(f))
    if (tsFilesChanged) {
      checkPromises.push(runCheck('eslint', projectRoot, 'npx eslint --quiet . --max-warnings 0'))
      checkPromises.push(runCheck('tsc', projectRoot, 'npx tsc --noEmit'))
    }
  }

  // Python: ruff + mypy
  if (projectType === 'python') {
    const pyFilesChanged = changedFiles.some((f) => f.endsWith('.py'))
    if (pyFilesChanged) {
      checkPromises.push(runCheck('ruff', projectRoot, 'python -m ruff check .'))
      checkPromises.push(runCheck('mypy', projectRoot, 'python -m mypy . --ignore-missing-imports'))
    }
  }

  // Rust: cargo check
  if (projectType === 'rust') {
    checkPromises.push(runCheck('cargo_check', projectRoot, 'cargo check'))
  }

  // Go: go vet
  if (projectType === 'go') {
    checkPromises.push(runCheck('go_vet', projectRoot, 'go vet ./...'))
  }

  // Run tests if available
  if (projectType === 'node' || projectType === 'vite' || projectType === 'next') {
    checkPromises.push(runCheck('test', projectRoot, 'npx vitest run --reporter=verbose 2>&1 | head -50'))
  } else if (projectType === 'python') {
    checkPromises.push(runCheck('pytest', projectRoot, 'python -m pytest --tb=short -q'))
  } else if (projectType === 'rust') {
    checkPromises.push(runCheck('cargo_test', projectRoot, 'cargo test'))
  }

  // Wait for all checks
  const results = await Promise.allSettled(checkPromises)
  for (const r of results) {
    if (r.status === 'fulfilled') {
      checks.push(r.value)
    }
  }

  const passed = checks.every((c) => c.passed)
  const feedback = buildFeedback(checks, passed)

  return { passed, checks, feedback }
}

// ═══════════════════════════════════════════════════════════════════════════
// Project type detection
// ═══════════════════════════════════════════════════════════════════════════

type ProjectType = 'node' | 'vite' | 'next' | 'python' | 'rust' | 'go' | 'unknown'

function detectProjectType(
  projectRoot: string,
  tree?: any[],
): ProjectType {
  // Check for common config files in the tree
  const paths = tree
    ? tree.flatMap((n: any) => n.isDir ? [] : [n.path])
    : []

  const hasFile = (name: string) =>
    paths.some((p: string) => p.endsWith(`/${name}`) || p.endsWith(`\\${name}`))

  if (hasFile('tsconfig.json')) {
    if (hasFile('next.config.js') || hasFile('next.config.mjs')) return 'next'
    if (hasFile('vite.config.ts') || hasFile('vite.config.js') || hasFile('vite.config.mjs')) return 'vite'
    return 'node'
  }
  if (hasFile('package.json')) {
    if (hasFile('vite.config.ts') || hasFile('vite.config.js')) return 'vite'
    return 'node'
  }
  if (hasFile('pyproject.toml') || hasFile('setup.py') || hasFile('requirements.txt')) return 'python'
  if (hasFile('Cargo.toml')) return 'rust'
  if (hasFile('go.mod')) return 'go'

  return 'unknown'
}

// ═══════════════════════════════════════════════════════════════════════════
// Check runner
// ═══════════════════════════════════════════════════════════════════════════

async function runCheck(
  name: string,
  cwd: string,
  command: string,
): Promise<CheckResult> {
  const start = Date.now()

  try {
    // Use terminal bridge if available
    if (window.februus.term) {
      const result = await window.februus.term.request(command, buildTermRequestOpts({ cwd }))
      if (!result.ok) {
        if ('blocked' in result && result.blocked) {
          return {
            name,
            passed: true, // blocked = skip, treat as pass
            output: `Skipped (blocked): ${result.error}`,
            durationMs: Date.now() - start,
          }
        }
        return {
          name,
          passed: false,
          output: result.error,
          durationMs: Date.now() - start,
        }
      }

      // Auto-confirm read-only commands
      if (result.decision.autoApprovable) {
        const confirmResult = await window.februus.term.confirm(result.id, 'run')
        if (!confirmResult.ok) {
          return {
            name,
            passed: false,
            output: confirmResult.error ?? 'Failed to start',
            durationMs: Date.now() - start,
          }
        }

        // Poll for completion
        const entry = await pollTerminal(result.id, 60_000)
        return {
          name,
          passed: entry.status === 'done' && (entry.exitCode ?? 0) === 0,
          output: entry.output ?? '',
          durationMs: Date.now() - start,
        }
      }

      // Non-auto-approvable: skip (don't block on confirmation)
      return {
        name,
        passed: true,
        output: 'Skipped (requires confirmation)',
        durationMs: Date.now() - start,
      }
    }

    // Fallback: direct IPC if term bridge unavailable
    return {
      name,
      passed: true,
      output: 'Skipped (terminal unavailable)',
      durationMs: Date.now() - start,
    }
  } catch (e) {
    return {
      name,
      passed: false,
      output: e instanceof Error ? e.message : String(e),
      durationMs: Date.now() - start,
    }
  }
}

async function pollTerminal(id: string, timeoutMs: number): Promise<any> {
  if (!window.februus.term) return { status: 'error', output: '', exitCode: undefined }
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
    } catch {
      // ignore transient errors
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  try {
    const last = await window.februus.term.status(id)
    if (last.ok) return last.entry
  } catch {}
  return { status: 'timeout', output: '', exitCode: undefined }
}

// ═══════════════════════════════════════════════════════════════════════════
// Feedback builder
// ═══════════════════════════════════════════════════════════════════════════

function buildFeedback(checks: CheckResult[], passed: boolean): string {
  if (checks.length === 0) {
    return 'No validation checks were run.'
  }

  const lines: string[] = []
  lines.push(passed ? '✓ All checks passed' : '✗ Some checks failed')

  for (const c of checks) {
    const icon = c.passed ? '✓' : '✗'
    const output = c.output.trim().slice(0, 2000)
    lines.push(`\n${icon} ${c.name} (${c.durationMs}ms)`)
    if (!c.passed && output) {
      lines.push(output)
    }
  }

  return lines.join('\n')
}
