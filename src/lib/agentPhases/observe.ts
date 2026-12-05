/**
 * Phase 1: Observe — scan workspace, build structural context.
 *
 * Ported from Sharrowkin's Observe phase. Scans the project file tree,
 * computes basic metrics (file count, complexity estimates), and builds
 * a compact summary for the agent's context. Results are cached to avoid
 * re-scanning on every step.
 */

import type { FileNode } from '../../types'
import { flattenTreePaths } from '../../codeBlocks'

// ═══════════════════════════════════════════════════════════════════════════
// Types
// ═══════════════════════════════════════════════════════════════════════════

export interface ObserveResult {
  /** Total file count (excluding ignored dirs). */
  totalFiles: number
  /** Files by extension. */
  byExtension: Record<string, number>
  /** File paths relative to project root (filtered, sorted). */
  paths: string[]
  /** Top-level directory structure. */
  topDirs: string[]
  /** Estimated complexity: rough LOC proxy (sum of file sizes / 40). */
  estimatedComplexity: number
  /** Languages detected (top 5 by file count). */
  languages: string[]
  /** Compact summary string for LLM context. */
  summary: string
  /** Timestamp of this scan. */
  scannedAt: number
}

// ═══════════════════════════════════════════════════════════════════════════
// Ignored directories
// ═══════════════════════════════════════════════════════════════════════════

const SKIP_RE =
  /(?:^|[\\/])(?:node_modules|\.git|\.kiro|\.februus|dist|dist-electron|build|out|coverage|__pycache__|\.venv|target|\.next|\.cache|\.sharrowkin)(?:[\\/]|$)/i

// Extension → language mapping
const LANG_MAP: Record<string, string> = {
  '.ts': 'TypeScript', '.tsx': 'TSX', '.js': 'JavaScript', '.jsx': 'JSX',
  '.py': 'Python', '.rs': 'Rust', '.go': 'Go', '.java': 'Java',
  '.rb': 'Ruby', '.php': 'PHP', '.c': 'C', '.cpp': 'C++', '.cs': 'C#',
  '.html': 'HTML', '.css': 'CSS', '.scss': 'SCSS', '.less': 'LESS',
  '.json': 'JSON', '.yaml': 'YAML', '.yml': 'YAML', '.toml': 'TOML',
  '.md': 'Markdown', '.txt': 'Text', '.xml': 'XML', '.sql': 'SQL',
  '.sh': 'Shell', '.bash': 'Shell', '.ps1': 'PowerShell',
  '.vue': 'Vue', '.svelte': 'Svelte',
}

// ═══════════════════════════════════════════════════════════════════════════
// Cache
// ═══════════════════════════════════════════════════════════════════════════

const _cache = new Map<string, ObserveResult>()
const CACHE_TTL_MS = 30_000 // 30 seconds

// ═══════════════════════════════════════════════════════════════════════════
// Main function
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Observe the workspace: scan file tree, compute metrics, build summary.
 * Results are cached for 30 seconds per project root.
 */
export function observe(
  tree: FileNode[],
  projectRoot: string,
): ObserveResult {
  // Check cache
  const cached = _cache.get(projectRoot)
  if (cached && Date.now() - cached.scannedAt < CACHE_TTL_MS) {
    return cached
  }

  const allPaths = flattenTreePaths(tree)
  const filtered = allPaths
    .filter((p) => !SKIP_RE.test(p))
    .map((p) => {
      if (projectRoot && p.startsWith(projectRoot)) {
        return p.slice(projectRoot.length).replace(/^[\\/]/, '')
      }
      return p
    })
    .sort()

  // Count by extension
  const byExtension: Record<string, number> = {}
  for (const p of filtered) {
    const dot = p.lastIndexOf('.')
    if (dot >= 0) {
      const ext = p.slice(dot).toLowerCase()
      byExtension[ext] = (byExtension[ext] ?? 0) + 1
    }
  }

  // Detect languages
  const langCounts: Record<string, number> = {}
  for (const [ext, count] of Object.entries(byExtension)) {
    const lang = LANG_MAP[ext]
    if (lang) langCounts[lang] = (langCounts[lang] ?? 0) + count
  }
  const languages = Object.entries(langCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([lang]) => lang)

  // Top-level directories
  const topDirs = new Set<string>()
  for (const p of filtered) {
    const slash = p.indexOf('/')
    if (slash >= 0) {
      topDirs.add(p.slice(0, slash))
    }
  }

  // Estimated complexity (rough LOC proxy)
  const estimatedComplexity = filtered.length * 80 // ~80 LOC per file average

  // Build summary
  const summary = buildSummary(filtered, byExtension, languages, topDirs)

  const result: ObserveResult = {
    totalFiles: filtered.length,
    byExtension,
    paths: filtered,
    topDirs: [...topDirs].slice(0, 20),
    estimatedComplexity,
    languages,
    summary,
    scannedAt: Date.now(),
  }

  _cache.set(projectRoot, result)
  return result
}

// ═══════════════════════════════════════════════════════════════════════════
// Summary builder
// ═══════════════════════════════════════════════════════════════════════════

function buildSummary(
  paths: string[],
  byExtension: Record<string, number>,
  languages: string[],
  topDirs: Set<string>,
): string {
  const lines: string[] = []

  lines.push(`Workspace: ${paths.length} files`)
  if (languages.length > 0) {
    lines.push(`Languages: ${languages.join(', ')}`)
  }
  if (topDirs.size > 0) {
    lines.push(`Top dirs: ${[...topDirs].slice(0, 10).join(', ')}`)
  }

  // Key files
  const keyFiles = paths.filter((p) =>
    /^(package\.json|tsconfig\.json|vite\.config|README|Cargo\.toml|pyproject\.toml|setup\.py|go\.mod)$/i.test(
      p.split('/').pop() ?? '',
    ),
  )
  if (keyFiles.length > 0) {
    lines.push(`Key files: ${keyFiles.join(', ')}`)
  }

  // Extension breakdown (top 5)
  const topExts = Object.entries(byExtension)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([ext, count]) => `${ext}(${count})`)
  if (topExts.length > 0) {
    lines.push(`Extensions: ${topExts.join(', ')}`)
  }

  return lines.join('\n')
}

/**
 * Invalidate the cache for a project root.
 */
export function invalidateObserveCache(projectRoot?: string): void {
  if (projectRoot) {
    _cache.delete(projectRoot)
  } else {
    _cache.clear()
  }
}
