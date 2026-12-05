/**
 * Data provider for the embedded Understand Anything dashboard.
 * Replaces HTTP fetch calls with Electron IPC via window.februus.understand.
 */

export async function fetchUnderstandData(
  projectRoot: string,
  fileName: string,
): Promise<unknown | null> {
  const api = window.februus?.understand
  if (!api) throw new Error('Understand API unavailable')
  const res = await api.read(projectRoot, fileName)
  if (!res.ok) {
    if (fileName !== 'knowledge-graph.json') return null
    throw new Error(res.error ?? 'Failed to load graph')
  }
  return res.data ?? null
}

export async function fetchUnderstandFileContent(
  projectRoot: string,
  filePath: string,
): Promise<{
  path: string
  language: string
  content: string
  sizeBytes: number
  lineCount: number
}> {
  const api = window.februus?.understand
  if (!api) throw new Error('Understand API unavailable')
  const res = await api.readFile(projectRoot, filePath)
  if (!res.ok) throw new Error(res.error ?? 'Source unavailable')
  return res.data
}

export async function checkUnderstandStatus(projectRoot: string): Promise<boolean> {
  const api = window.februus?.understand
  if (!api || !projectRoot) return false
  const res = await api.status(projectRoot)
  return res.ok && res.hasGraph
}

/**
 * Build the deterministic structural graph (no LLM) and persist it to
 * `.understand-anything/knowledge-graph.json`. Returns node/edge counts.
 */
export async function scanUnderstand(
  projectRoot: string,
): Promise<{ ok: true; nodes: number; edges: number } | { ok: false; error: string }> {
  const api = window.februus?.understand
  if (!api?.scan) return { ok: false, error: 'Understand scan API unavailable' }
  if (!projectRoot) return { ok: false, error: 'No project open' }
  return api.scan(projectRoot)
}
