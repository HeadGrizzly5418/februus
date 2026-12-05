/**
 * Helpers for resolving code-block file paths emitted by the AI in CODE mode.
 */

const FILE_HINT_RE = /^[\w./\\@-]+\.[a-z0-9]{1,8}$/i

/**
 * Resolve a relative-ish path mentioned by the model into an absolute project path.
 *
 * Resolution order:
 *  1) Already-open tab whose path matches.
 *  2) File in the project tree (exact or by suffix).
 *  3) Already absolute path (Windows or POSIX).
 *  4) Joined with the project root.
 */
export function resolveEditPath(
  rawPath: string,
  projectRoot: string | null,
  tabs: { path: string }[],
  flatTree: string[],
): string | null {
  const norm = rawPath.replace(/\\/g, '/').replace(/^\.\/+/, '')
  for (const t of tabs) {
    const tp = t.path.replace(/\\/g, '/')
    if (tp === norm) return t.path
    if (tp.endsWith('/' + norm)) return t.path
  }
  for (const f of flatTree) {
    const fp = f.replace(/\\/g, '/')
    if (fp === norm) return f
    if (fp.endsWith('/' + norm)) return f
  }
  if (/^[a-zA-Z]:[\\/]/.test(norm) || norm.startsWith('/')) {
    return rawPath
  }
  if (projectRoot) {
    const sep = projectRoot.includes('\\') ? '\\' : '/'
    return projectRoot.replace(/[\\/]+$/, '') + sep + norm.replace(/\//g, sep)
  }
  return null
}

export function flattenTreePaths<T extends { path: string; isDir: boolean; children?: T[] }>(
  nodes: T[],
): string[] {
  const out: string[] = []
  function walk(ns: T[]) {
    for (const n of ns) {
      if (n.isDir && n.children) walk(n.children)
      else if (!n.isDir) out.push(n.path)
    }
  }
  walk(nodes)
  return out
}

export function looksLikeFilePath(t: string): boolean {
  if (!t) return false
  return FILE_HINT_RE.test(t) || t.includes('/') || t.includes('\\')
}
