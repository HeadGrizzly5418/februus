/**
 * Phase 2: Recall — retrieve memory context for the current task.
 *
 * Ported from Sharrowkin's Recall phase. Queries the memory system
 * (when available) and builds a structured context block for the LLM.
 * Falls back to file-based context when memory is cold.
 */

import { MemoryBridge } from '../memory/bridge'

// ═══════════════════════════════════════════════════════════════════════════
// Types
// ═══════════════════════════════════════════════════════════════════════════

export interface RecallResult {
  /** Combined memory context string for LLM injection. */
  context: string
  /** Whether any memory was found. */
  hasMemory: boolean
  /** Source of context. */
  sources: string[]
}

// ═══════════════════════════════════════════════════════════════════════════
// Cache
// ═══════════════════════════════════════════════════════════════════════════

const _cache = new Map<string, { result: RecallResult; ts: number }>()
const CACHE_TTL_MS = 10_000 // 10 seconds (shorter than observe — memory changes more)

// ═══════════════════════════════════════════════════════════════════════════
// Main function
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Recall memory context for the current task. Queries:
 * 1. Memory files (.februus/memory/*.md)
 * 2. Skills (.februus/skills/)
 * 3. Recent conversation context
 *
 * Returns a structured context string for LLM injection.
 */
export async function recall(
  task: string,
  projectRoot: string | null,
  opts?: {
    memoryFlag?: boolean
    skillsFlag?: boolean
    conversationContext?: string
  },
): Promise<RecallResult> {
  const cacheKey = `${projectRoot ?? 'none'}:${task.slice(0, 100)}`
  const cached = _cache.get(cacheKey)
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.result
  }

  const sources: string[] = []
  const parts: string[] = []

  // 1. Conversation context (recent messages)
  if (opts?.conversationContext) {
    parts.push(`=== RECENT CONVERSATION ===\n${opts.conversationContext}`)
    sources.push('conversation')
  }

  // 2. 4-layer memory system (DSM + RLD + MemoryField + TraceMemory)
  if (opts?.memoryFlag && projectRoot) {
    try {
      const bridge = new MemoryBridge(projectRoot)
      const memCtx = await bridge.recall(task, opts?.conversationContext)
      if (memCtx.hasMemory) {
        parts.push(memCtx.fullContext)
        sources.push('memory_bridge')
      }
    } catch {
      // ignore — memory bridge is best-effort
    }
  }

  // 3. Legacy memory files (.februus/memory/*.md)
  if (opts?.memoryFlag && projectRoot) {
    try {
      const memoryContext = await loadMemoryContext(projectRoot)
      if (memoryContext) {
        parts.push(memoryContext)
        sources.push('memory_files')
      }
    } catch {
      // ignore — memory loading is best-effort
    }
  }

  // 4. Fallback README when memory ON but still empty (cold start)
  if (opts?.memoryFlag && parts.length <= (opts?.conversationContext ? 1 : 0) && projectRoot) {
    try {
      const fallback = await loadFallbackContext(projectRoot)
      if (fallback) {
        parts.push(fallback)
        sources.push('fallback_files')
      }
    } catch {
      // ignore
    }
  }

  const context = parts.join('\n\n')
  const result: RecallResult = {
    context,
    hasMemory: sources.includes('memory_files'),
    sources,
  }

  _cache.set(cacheKey, { result, ts: Date.now() })
  return result
}

// ═══════════════════════════════════════════════════════════════════════════
// Memory file loading
// ═══════════════════════════════════════════════════════════════════════════

async function loadMemoryContext(projectRoot: string): Promise<string | null> {
  const sections: string[] = []

  for (const name of ['user', 'project', 'notes'] as const) {
    try {
      const res = await window.februus.memory.readFile(projectRoot, name)
      if (res.ok && res.content.trim().length > 0) {
        sections.push(`--- ${name}.md ---\n${res.content.slice(0, 3000)}`)
      }
    } catch {
      // ignore
    }
  }

  if (sections.length === 0) return null
  return `=== PERSISTENT MEMORY ===\n${sections.join('\n\n')}`
}

// ═══════════════════════════════════════════════════════════════════════════
// Fallback context (README + config)
// ═══════════════════════════════════════════════════════════════════════════

async function loadFallbackContext(projectRoot: string): Promise<string | null> {
  const parts: string[] = []

  // README
  try {
    const readme = await window.februus.readFile(`${projectRoot}/README.md`)
    if (readme.ok && readme.content) {
      parts.push(`--- README.md ---\n${readme.content.slice(0, 4000)}`)
    }
  } catch {
    // ignore
  }

  // Config file
  for (const cfg of ['package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod']) {
    try {
      const res = await window.februus.readFile(`${projectRoot}/${cfg}`)
      if (res.ok && res.content) {
        parts.push(`--- ${cfg} ---\n${res.content.slice(0, 2000)}`)
        break
      }
    } catch {
      // ignore
    }
  }

  if (parts.length === 0) return null
  return `=== WORKSPACE CONTEXT (memory cold — bootstrapping from files) ===\n${parts.join('\n\n')}`
}

/**
 * Invalidate recall cache.
 */
export function invalidateRecallCache(projectRoot?: string): void {
  if (projectRoot) {
    for (const key of _cache.keys()) {
      if (key.startsWith(projectRoot)) _cache.delete(key)
    }
  } else {
    _cache.clear()
  }
}
