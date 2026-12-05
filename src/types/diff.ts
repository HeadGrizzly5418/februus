/**
 * Diff_Engine types — Requirements 1.9, 1.10, 1.11
 *
 * Canonical data model for unified-diff representation.
 * Used by Diff_Parser, Diff_Printer, Apply_Engine, and DiffViewer UI.
 */

/** A single line in a diff hunk. */
export interface DiffLine {
  /** ' ' = context, '+' = added, '-' = removed */
  kind: ' ' | '+' | '-'
  /** Line text WITHOUT the leading kind character and WITHOUT trailing newline. */
  text: string
}

/** A single hunk within a unified diff. */
export interface Hunk {
  /** 1-based line number in the old file where this hunk starts. */
  oldStart: number
  /** Number of lines from the old file covered by this hunk (context + removed). */
  oldLines: number
  /** 1-based line number in the new file where this hunk starts. */
  newStart: number
  /** Number of lines in the new file covered by this hunk (context + added). */
  newLines: number
  /** Lines in this hunk (context, added, removed). */
  lines: DiffLine[]
  /**
   * Optional function context hint (the text after the `@@` header, e.g.
   * a function name). Does NOT include the `@@` framing characters.
   */
  header?: string
}

/** A complete unified diff between two files. */
export interface UnifiedDiff {
  /** Path of the old file (after `---`). */
  oldFile: string
  /** Path of the new file (after `+++`). */
  newFile: string
  /** Ordered list of hunks. */
  hunks: Hunk[]
}

// ---------------------------------------------------------------------------
// Apply_Engine types
// ---------------------------------------------------------------------------

/** Per-hunk decision from the user or auto-apply logic. */
export type HunkDecision = 'apply' | 'reject'

/** Result of applying a set of hunks to a file. */
export interface ApplyResult {
  /** Final file content after applying accepted hunks. */
  finalContent: string
  /**
   * Per-hunk status:
   *  - 'applied'   — hunk was accepted and applied successfully.
   *  - 'rejected'  — hunk was explicitly rejected by the user.
   *  - 'conflict'  — hunk could not be applied (context mismatch).
   */
  hunkStatuses: Array<'applied' | 'rejected' | 'conflict'>
  /**
   * Checkpoint is present iff at least one hunk was applied.
   * `before` is the original file content before any changes.
   */
  checkpoint?: { before: string }
}
