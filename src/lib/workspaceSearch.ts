/**
 * Shared helpers for workspace search (renderer + electron main) and
 * agent list_files sample ordering.
 */

/** `.februus/` ECC assets — deprioritize in list_files samples. */
const FEBRUUS_PATH_RE = /(?:^|[\\/])\.februus(?:[\\/]|$)/i

/** Hidden from default agent list (unless `list_files` targets them explicitly). */
const AGENT_LIST_SKIP_SEGMENTS = new Set([
  '.februus',
  'node_modules',
  '.git',
  'dist',
  'dist-electron',
  'build',
  'out',
  '.venv',
  'venv',
  '__pycache__',
  '.cache',
  '.idea',
  '.vscode',
  'target',
  '.gradle',
  '.next',
  '.turbo',
])

export function isFebruusAssetPath(rel: string): boolean {
  return FEBRUUS_PATH_RE.test(rel.replace(/\\/g, '/'))
}

function normPath(rel: string): string {
  return rel.replace(/\\/g, '/')
}

/** Skip noise dirs in root listing; allow when agent explicitly lists that folder. */
export function shouldSkipAgentListPath(rel: string, scopedSubdir?: string): boolean {
  const parts = normPath(rel).split('/').filter(Boolean)
  if (parts.length === 0) return true
  if (scopedSubdir) {
    const scope = normPath(scopedSubdir).replace(/\/+$/, '').toLowerCase()
    const relNorm = normPath(rel).toLowerCase()
    if (relNorm !== scope && !relNorm.startsWith(scope + '/')) return true
    return false
  }
  return parts.some((p) => AGENT_LIST_SKIP_SEGMENTS.has(p))
}

export function filterAgentListPaths(rels: string[], scopedSubdir?: string): string[] {
  return rels.filter((p) => !shouldSkipAgentListPath(p, scopedSubdir))
}

/** Top-level folders + "(root files)" for list_files summary. */
export function summarizeTopLevelDirs(rels: string[]): string[] {
  const dirs = new Set<string>()
  let rootFiles = false
  for (const p of rels) {
    const norm = normPath(p)
    const slash = norm.indexOf('/')
    if (slash > 0) dirs.add(norm.slice(0, slash))
    else if (norm) rootFiles = true
  }
  const out = [...dirs].sort((a, b) => a.localeCompare(b))
  if (rootFiles) out.unshift('(файлы в корне)')
  return out
}

function compilePathMatcher(pattern: string): (path: string) => boolean {
  const p = pattern.trim()
  if (!p) return () => false
  if (p.includes('*')) {
    return (rel) => {
      const n = normPath(rel)
      const base = n.split('/').pop() ?? n
      return matchFilenameGlob(n, p) || matchFilenameGlob(base, p)
    }
  }
  try {
    const re = new RegExp(p, 'i')
    return (rel) => re.test(normPath(rel))
  } catch {
    const low = p.toLowerCase()
    return (rel) => normPath(rel).toLowerCase().includes(low)
  }
}

/** Find files by path/name pattern (glob, regex, or substring). */
export function findFilesInWorkspace(
  rels: string[],
  pattern: string,
  opts?: { glob?: string; max?: number; includeFebruus?: boolean },
): string[] {
  const max = opts?.max ?? 40
  const matcher = compilePathMatcher(pattern)
  const out: string[] = []
  for (const p of sortListForAgentSample(rels)) {
    if (!opts?.includeFebruus && isFebruusAssetPath(p)) continue
    if (opts?.glob && !matchFilenameGlob(p, opts.glob)) continue
    if (!matcher(p)) continue
    out.push(p)
    if (out.length >= max) break
  }
  return out
}

/** Project files first, then `.februus` ECC; alphabetical within each group. */
export function sortListForAgentSample(rels: string[]): string[] {
  const project: string[] = []
  const ecc: string[] = []
  for (const p of rels) {
    ;(isFebruusAssetPath(p) ? ecc : project).push(p)
  }
  const cmp = (a: string, b: string) =>
    a.localeCompare(b, undefined, { sensitivity: 'base' })
  project.sort(cmp)
  ecc.sort(cmp)
  return [...project, ...ecc]
}

/**
 * Compile a line matcher from a query string.
 * Tries RegExp first; on invalid pattern falls back to literal substring.
 */
export function compileLineMatcher(
  query: string,
  caseSensitive = false,
): (line: string) => boolean {
  const flags = caseSensitive ? '' : 'i'
  try {
    const re = new RegExp(query, flags)
    return (line) => re.test(line)
  } catch {
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(escaped, flags)
    return (line) => re.test(line)
  }
}

/** Simple glob filter for search_workspace (e.g. `*.py`, `src/*.ts`). */
export function matchFilenameGlob(relPath: string, glob: string): boolean {
  const norm = relPath.replace(/\\/g, '/')
  const g = glob.trim().replace(/\\/g, '/')
  if (!g) return true

  const target = g.includes('/') ? norm : norm.split('/').pop() ?? norm

  const reBody = g
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '<<<GLOBSTAR>>>')
    .replace(/\*/g, '[^/]*')
    .replace(/<<<GLOBSTAR>>>/g, '.*')

  return new RegExp(`^${reBody}$`, 'i').test(target)
}

/** First non-empty lines of shell output for compact UI preview. */
export function shellOutputPreview(output: string, maxLen = 100): string | null {
  const lines = output
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
  if (lines.length === 0) return null
  const joined = lines.slice(0, 2).join(' · ')
  return joined.length > maxLen ? joined.slice(0, maxLen - 1) + '…' : joined
}
