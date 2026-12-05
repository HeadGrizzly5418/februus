/**
 * Lightweight Python symbol extraction — subset of Sharrowkin
 * `core/tools.py::parse_python_summary` (no Python runtime in renderer).
 */

export interface SymbolSummary {
  kind: string
  name: string
  signature: string
  line: number
}

export interface FileSummary {
  path: string
  language: 'python'
  lineCount: number
  symbols: SymbolSummary[]
  error?: string
}

const DEF_RE =
  /^\s*(?:async\s+)?def\s+([A-Za-z_][\w]*)\s*(\([^)]*\))?\s*:/
const CLASS_RE = /^\s*class\s+([A-Za-z_][\w]*)\s*(?:\([^)]*\))?\s*:/

/**
 * Parse top-level and class-body defs from Python source.
 */
export function parsePythonSummary(relativePath: string, source: string): FileSummary {
  const lines = source.split('\n')
  const symbols: SymbolSummary[] = []
  let currentClass: string | null = null

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const lineNo = i + 1

    if (line.trim() === '') {
      currentClass = null
      continue
    }

    const classM = CLASS_RE.exec(line)
    if (classM) {
      currentClass = classM[1]
      symbols.push({ kind: 'class', name: classM[1], signature: '', line: lineNo })
      continue
    }

    const defM = DEF_RE.exec(line)
    if (defM) {
      const name = defM[1]
      const sig = defM[2] ?? '()'
      if (currentClass) {
        symbols.push({
          kind: line.includes('async') ? 'async_method' : 'method',
          name: `${currentClass}.${name}`,
          signature: sig,
          line: lineNo,
        })
      } else {
        symbols.push({
          kind: line.includes('async') ? 'async_function' : 'function',
          name,
          signature: sig,
          line: lineNo,
        })
      }
      continue
    }

    // Dedented top-level — exit class scope
    if (currentClass && /^\S/.test(line) && line.trim() !== '') {
      currentClass = null
    }
  }

  return {
    path: relativePath,
    language: 'python',
    lineCount: lines.length,
    symbols,
  }
}
