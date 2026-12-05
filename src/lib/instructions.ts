/**
 * Instruction file loading system (AGENTS.md, CLAUDE.md, etc.)
 *
 * Discovers and loads instruction files from the project directory hierarchy,
 * similar to how opencode-dev loads AGENTS.md/CLAUDE.md.
 *
 * Discovery order (per file):
 *   1. Global: ~/.config/februus/AGENTS.md (lowest priority)
 *   2. Walk up from project root to filesystem root
 *   3. At each directory, check for: AGENTS.md, CLAUDE.md, CONTEXT.md
 *   4. Closest to project root wins
 *
 * Global instructions (~/.config/februus/AGENTS.md) provide user-wide defaults
 * that apply to ALL projects. Can be overridden by a project-level AGENTS.md.
 */

import type { FileNode } from '../types'

const INSTRUCTION_FILENAMES = ['AGENTS.md', 'CLAUDE.md', 'CONTEXT.md'] as const

interface InstructionEntry {
  /** Path relative to project root, e.g. "AGENTS.md" or "src/AGENTS.md" */
  path: string
  /** Absolute path */
  absolutePath: string
  /** File content */
  content: string
}

/**
 * Discover instruction files by walking up the directory tree from project root.
 * Returns deduplicated entries (first match per filename wins).
 * Global ~/.config/februus/AGENTS.md is included last (lowest priority).
 */
async function discoverInstructionFiles(
  projectRoot: string,
): Promise<InstructionEntry[]> {
  const entries: InstructionEntry[] = []
  const seen = new Set<string>()

  // Walk up from projectRoot to filesystem root
  const dirs: string[] = []
  let dir = projectRoot
  while (true) {
    dirs.push(dir)
    const parent = dir.replace(/[\\/][^\\/]+$/, '')
    if (parent === dir) break
    dir = parent
  }

  for (const d of dirs) {
    for (const filename of INSTRUCTION_FILENAMES) {
      const absPath = d === projectRoot
        ? `${projectRoot}/${filename}`
        : `${d}/${filename}`
      const normalized = absPath.replace(/\\/g, '/')

      if (seen.has(normalized)) continue
      seen.add(normalized)

      try {
        const result = await window.februus.readFile(absPath)
        if (result.ok && result.content) {
          const relPath = normalized.startsWith(projectRoot)
            ? normalized.slice(projectRoot.length + 1)
            : normalized
          entries.push({
            path: relPath,
            absolutePath: normalized,
            content: result.content,
          })
        }
      } catch {
        // file doesn't exist — continue
      }
    }
  }

  // Global: ~/.config/februus/AGENTS.md (lowest priority)
  try {
    const homeDir = process.env.HOME || process.env.USERPROFILE || ''
    if (homeDir) {
      const globalPath = `${homeDir}/.config/februus/AGENTS.md`.replace(/\\/g, '/')
      if (!seen.has(globalPath)) {
        const result = await window.februus.readFile(globalPath)
        if (result.ok && result.content) {
          entries.push({
            path: '~/.config/februus/AGENTS.md',
            absolutePath: globalPath,
            content: result.content,
          })
        }
      }
    }
  } catch {
    // global file doesn't exist — fine
  }

  return entries
}

/**
 * Load all instruction files for the current project.
 * Returns a single concatenated string for injection into the system prompt.
 *
 * Format per entry:
 *   "Instructions from: <path>\n<content>"
 */
export async function loadInstructions(projectRoot: string | null): Promise<string> {
  if (!projectRoot) return ''

  const entries = await discoverInstructionFiles(projectRoot)
  if (entries.length === 0) return ''

  const parts = entries.map(
    (e) => `Instructions from: ${e.path}\n${e.content}`,
  )

  return parts.join('\n\n')
}

/**
 * Check if a file path is an instruction file.
 */
export function isInstructionFile(path: string): boolean {
  const basename = path.split(/[\\/]/).pop() ?? ''
  return INSTRUCTION_FILENAMES.includes(basename as typeof INSTRUCTION_FILENAMES[number])
}
