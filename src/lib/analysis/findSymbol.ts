/**
 * find_symbol — ported from Sharrowkin `agent_tools._tool_find_symbol`.
 * Locates class/function definitions by name (Python AST-lite + TS regex).
 */

import type { FileNode } from '../../types'
import { flattenTreePaths } from '../../codeBlocks'
import { relativePath } from '../../utils'
import { parsePythonSummary } from './pythonSymbols'

const MAX_FILE_BYTES = 300_000
const MAX_HITS = 100
const SYMBOL_EXTENSIONS = new Set(['.py', '.ts', '.tsx', '.js', '.jsx'])

const SKIP_RE =
  /(?:^|[\\/])(?:node_modules|\.git|\.kiro|\.februus|dist|dist-electron|build|out|coverage|__pycache__|\.venv|target|\.next|\.cache|\.sharrowkin)(?:[\\/]|$)/i

export interface SymbolHit {
  path: string
  line: number
  kind: string
  name: string
  signature: string
}

export interface FindSymbolResult {
  hits: SymbolHit[]
  /** Plain-text observation for the model. */
  observation: string
  truncated: boolean
}

function parseTsSymbols(relativePath: string, source: string): SymbolHit[] {
  const out: SymbolHit[] = []
  const lines = source.split('\n')
  const fnRe =
    /^\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*(\([^)]*\))?/
  const classRe = /^\s*(?:export\s+)?class\s+([A-Za-z_$][\w$]*)/
  const constFnRe =
    /^\s*(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>/

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    let m = fnRe.exec(line) ?? classRe.exec(line) ?? constFnRe.exec(line)
    if (!m) continue
    const kind = line.includes('class') ? 'class' : 'function'
    out.push({
      path: relativePath,
      line: i + 1,
      kind,
      name: m[1],
      signature: m[2] ?? '',
    })
  }
  return out
}

function formatHit(h: SymbolHit): string {
  return `${h.path}:${h.line}: ${h.kind} ${h.name}${h.signature}`
}

/**
 * Find symbol definitions across the workspace. Falls back to text search
 * when no definition matches (same contract as Sharrowkin).
 */
export async function findSymbolInWorkspace(
  name: string,
  projectRoot: string,
  tree: FileNode[],
): Promise<FindSymbolResult> {
  const trimmed = name.trim()
  if (!trimmed) {
    return { hits: [], observation: '[find_symbol] Ошибка: укажите name.', truncated: false }
  }

  let rx: RegExp
  try {
    rx = new RegExp(trimmed)
  } catch {
    rx = new RegExp(trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  }

  const allPaths = flattenTreePaths(tree)
    .filter((p) => !SKIP_RE.test(p))
    .filter((p) => {
      const lower = p.toLowerCase()
      return [...SYMBOL_EXTENSIONS].some((ext) => lower.endsWith(ext))
    })

  const hits: SymbolHit[] = []
  let truncated = false

  for (const abs of allPaths) {
    if (hits.length >= MAX_HITS) {
      truncated = true
      break
    }

    const rel = relativePath(projectRoot, abs)
    let content: string
    try {
      const r = await window.februus.readFile(abs)
      if (!r.ok || r.content === undefined) continue
      if (r.content.length > MAX_FILE_BYTES) continue
      content = r.content
    } catch {
      continue
    }

    if (rel.endsWith('.py')) {
      const summary = parsePythonSummary(rel, content)
      for (const sym of summary.symbols) {
        if (rx.test(sym.name)) {
          hits.push({
            path: rel,
            line: sym.line,
            kind: sym.kind,
            name: sym.name,
            signature: sym.signature,
          })
          if (hits.length >= MAX_HITS) {
            truncated = true
            break
          }
        }
      }
    } else {
      for (const sym of parseTsSymbols(rel, content)) {
        if (rx.test(sym.name)) {
          hits.push(sym)
          if (hits.length >= MAX_HITS) {
            truncated = true
            break
          }
        }
      }
    }
  }

  if (hits.length > 0) {
    const lines = hits.map(formatHit)
    if (truncated) lines.push('... [stopped at 100 matches]')
    return {
      hits,
      observation: lines.join('\n'),
      truncated,
    }
  }

  // Fallback: workspace text search (Sharrowkin grep fallback)
  const searchResults = await window.februus.searchWorkspace(projectRoot, trimmed, {
    maxResults: 40,
  })
  if (searchResults.length > 0) {
    const lines = searchResults.map(
      (r) => `${relativePath(projectRoot, r.path)}:${r.line}: ${r.preview.trim()}`,
    )
    return {
      hits: [],
      observation:
        `No symbol definitions matched '${trimmed}'; text matches instead:\n` + lines.join('\n'),
      truncated: false,
    }
  }

  return {
    hits: [],
    observation: `No symbol or text match for '${trimmed}'.`,
    truncated: false,
  }
}
