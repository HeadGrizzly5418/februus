/**
 * Failure analysis for Stabilize / test-feedback — ported from
 * sharrowkin-ide `src/agent/failure_analyzer.py`.
 *
 * Pure, deterministic heuristics (no LLM). Used to enrich tool feedback
 * when validation fails so weak models get actionable next steps.
 */

export interface FailureContext {
  iteration: number
  changedFiles: string[]
  errorOutput: string
  testFailures: number
  workspaceSummary: string
}

export interface FailureAnalysis {
  rootCause: string
  suggestedFix: string
  errorType: string
  confidence: number
}

const PYTHON_ERROR_TYPES = [
  'SyntaxError',
  'IndentationError',
  'NameError',
  'TypeError',
  'AttributeError',
  'KeyError',
  'ValueError',
  'ImportError',
  'ModuleNotFoundError',
  'FileNotFoundError',
  'AssertionError',
  'IndexError',
  'ZeroDivisionError',
  'RuntimeError',
] as const

const TS_ERROR_MARKERS = [
  'TS2307',
  'TS2322',
  'TS2339',
  'TS2345',
  'TS2552',
  'TS1005',
  'error TS',
] as const

export class FailureAnalyzer {
  private failurePatterns = new Map<string, number>()

  analyze(context: FailureContext): FailureAnalysis {
    const errorType = extractErrorType(context.errorOutput)
    this.failurePatterns.set(errorType, (this.failurePatterns.get(errorType) ?? 0) + 1)

    const rootCause = analyzeRootCause(context.errorOutput, errorType)
    const suggestedFix = generateFixSuggestion(errorType, rootCause)
    const confidence = calculateConfidence(context.errorOutput, errorType)

    return { rootCause, suggestedFix, errorType, confidence }
  }

  toPrompt(context: FailureContext, analysis: FailureAnalysis): string {
    const tail = context.errorOutput.slice(-2000)
    return [
      `Previous attempt #${context.iteration} failed (${context.testFailures} check(s) failed).`,
      '',
      `Error type: ${analysis.errorType} (confidence ${Math.round(analysis.confidence * 100)}%)`,
      `Root cause: ${analysis.rootCause}`,
      `Suggested fix: ${analysis.suggestedFix}`,
      '',
      'Modified files: ' + (context.changedFiles.join(', ') || '(none)'),
      '',
      'Error output (tail):',
      tail,
      '',
      'Learn from this failure and propose a DIFFERENT approach. Do not repeat the same mistake.',
    ].join('\n')
  }

  getFailureSummary(): string {
    if (this.failurePatterns.size === 0) return 'No failures recorded yet.'
    const lines = ['Failure patterns:']
    for (const [type, count] of [...this.failurePatterns.entries()].sort((a, b) => b[1] - a[1])) {
      lines.push(`  - ${type}: ${count} time(s)`)
    }
    return lines.join('\n')
  }
}

/** Singleton for the agent loop session. */
export const sessionFailureAnalyzer = new FailureAnalyzer()

export function analyzeFailure(context: FailureContext): FailureAnalysis {
  return sessionFailureAnalyzer.analyze(context)
}

export function failureFeedbackBlock(
  context: FailureContext,
  analysis: FailureAnalysis,
): string {
  return [
    '=== FAILURE ANALYSIS (Sharrowkin) ===',
    `Root cause: ${analysis.rootCause}`,
    `Suggested fix: ${analysis.suggestedFix}`,
    '',
    sessionFailureAnalyzer.toPrompt(context, analysis),
  ].join('\n')
}

function extractErrorType(error: string): string {
  for (const t of PYTHON_ERROR_TYPES) {
    if (error.includes(t)) return t
  }
  for (const t of TS_ERROR_MARKERS) {
    if (error.includes(t)) return 'TypeScriptError'
  }
  if (/\bFAIL(?:ED)?\b/i.test(error) || /✗\s+\w+/.test(error)) return 'TestFailure'
  if (/eslint|tsc|vitest|pytest|cargo|go vet/i.test(error)) return 'ValidationFailure'
  return 'UnknownError'
}

function analyzeRootCause(errorOutput: string, errorType: string): string {
  if (errorType === 'ImportError' || errorType === 'ModuleNotFoundError') {
    const m = errorOutput.match(/No module named ['"]([^'"]+)['"]/)
    if (m) return `Missing import: module '${m[1]}' not found or not installed`
    return 'Import error: required module not available'
  }
  if (errorType === 'NameError') {
    const m = errorOutput.match(/name ['"]([^'"]+)['"] is not defined/)
    if (m) return `Variable '${m[1]}' used before definition or in wrong scope`
    return 'Variable not defined in current scope'
  }
  if (errorType === 'AttributeError') {
    const m = errorOutput.match(/'([^']+)' object has no attribute '([^']+)'/)
    if (m) return `Object of type '${m[1]}' doesn't have attribute '${m[2]}'`
    return "Attribute access error: object doesn't have the requested attribute"
  }
  if (errorType === 'TypeError') {
    if (errorOutput.includes('required positional argument')) {
      return 'Function called with wrong number of arguments'
    }
    if (errorOutput.includes('unsupported operand type')) {
      return 'Type mismatch in operation'
    }
    return 'Type error: incompatible types used in operation'
  }
  if (errorType === 'SyntaxError') return 'Syntax error: invalid syntax in generated code'
  if (errorType === 'IndentationError') {
    return 'Indentation error: inconsistent tabs/spaces or wrong indentation level'
  }
  if (errorType === 'TestFailure' || errorType === 'ValidationFailure') {
    if (errorOutput.includes('AssertionError')) {
      return "Test assertion failed: expected value doesn't match actual"
    }
    return "Validation failed: code doesn't match project checks"
  }
  if (errorType === 'TypeScriptError') {
    return 'TypeScript compile/lint error — read the file and fix types or imports'
  }
  return `Error of type ${errorType} occurred`
}

function generateFixSuggestion(errorType: string, rootCause: string): string {
  switch (errorType) {
    case 'ImportError':
    case 'ModuleNotFoundError':
      return 'Add missing import at the top of the file, or install the required package'
    case 'NameError':
      return "Define the variable before use, or check it's in the correct scope"
    case 'AttributeError':
      return 'Check object type and available attributes, or add the missing member'
    case 'TypeError':
      if (rootCause.includes('argument')) {
        return 'Review function signature and provide all required arguments'
      }
      return 'Convert values to compatible types before the operation'
    case 'SyntaxError':
      return 'Fix syntax: missing colons, parentheses, or quotes'
    case 'IndentationError':
      return 'Fix indentation: use consistent spacing (4 spaces recommended)'
    case 'TestFailure':
    case 'ValidationFailure':
      return 'Read the failing check output, fix logic/types, then re-run validation'
    case 'TypeScriptError':
      return 'Run read_file on the reported path, fix the line shown, prefer str_replace'
    default:
      return 'Review error output and fix the underlying issue with a different approach'
  }
}

function calculateConfidence(errorOutput: string, errorType: string): number {
  if (['ImportError', 'ModuleNotFoundError', 'NameError', 'SyntaxError'].includes(errorType)) {
    return 0.9
  }
  if (['TypeError', 'AttributeError', 'TypeScriptError'].includes(errorType)) return 0.7
  if (errorType === 'TestFailure' || errorType === 'ValidationFailure') return 0.5
  return errorOutput.length > 80 ? 0.4 : 0.3
}
