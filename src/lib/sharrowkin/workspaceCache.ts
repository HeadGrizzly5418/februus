/**
 * Workspace observe cache — adapted from Sharrowkin `workspace_cache.py`.
 * Wraps {@link observe} with longer TTL and explicit invalidation when
 * the agent mutates files.
 */

import type { FileNode } from '../../types'
import { flattenTreePaths } from '../../codeBlocks'
import type { ObserveResult } from '../agentPhases/observe'
import { observe, invalidateObserveCache } from '../agentPhases/observe'

const DEFAULT_TTL_MS = 5 * 60 * 1000 // 5 minutes (Sharrowkin default 3600s; shorter for IDE UX)

interface CacheEntry {
  result: ObserveResult
  treeFingerprint: string
}

const entries = new Map<string, CacheEntry>()

function fingerprintTree(paths: string[]): string {
  return `${paths.length}:${paths.slice(0, 5).join('|')}`
}

/**
 * Cached observe for agent loop. Invalidates when file tree fingerprint
 * changes (new files listed) or TTL expires.
 */
export function getCachedObserve(
  tree: FileNode[],
  projectRoot: string,
  ttlMs: number = DEFAULT_TTL_MS,
): ObserveResult {
  const key = projectRoot
  const fp = fingerprintTree(flattenTreePaths(tree))

  const cached = entries.get(key)
  if (
    cached &&
    Date.now() - cached.result.scannedAt < ttlMs &&
    cached.treeFingerprint === fp
  ) {
    return cached.result
  }

  const result = observe(tree, projectRoot)
  entries.set(key, { result, treeFingerprint: fp })
  return result
}

/** Call after agent writes/deletes files so next turn rescans. */
export function invalidateWorkspaceCache(projectRoot?: string): void {
  if (projectRoot) entries.delete(projectRoot)
  else entries.clear()
  invalidateObserveCache(projectRoot)
}
