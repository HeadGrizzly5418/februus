/**
 * Reviewer роль — проверяет применённые диффы относительно цели плана.
 *
 * Requirements 5.7, 5.8
 *
 * Получает goal + plan + список применённых диффов; возвращает либо OK,
 * либо дополнительный patch. Помечает `reviewed=true` для проверенных.
 */

import { parseUnifiedDiff } from '../../diff/parser'
import type { UnifiedDiff } from '../../../types/diff'
import type { Plan } from '../../../types/orchestrator'

export interface ReviewedDiff {
  subtaskId: string
  diff: UnifiedDiff
  reviewed: boolean
}

export interface ReviewResult {
  ok: boolean
  /** Optional follow-up patch from reviewer. */
  patch?: UnifiedDiff
  /** All input diffs marked reviewed=true. */
  diffs: ReviewedDiff[]
  /** Reviewer's short comment. */
  comment: string
}

// ---------------------------------------------------------------------------
// System prompt
// ---------------------------------------------------------------------------

export function buildReviewerSystemPrompt(plan: Plan, diffs: ReviewedDiff[]): string {
  const diffsText = diffs
    .map((d, i) => `--- Diff ${i + 1} (subtask ${d.subtaskId}) ---\n${stringifyDiff(d.diff)}`)
    .join('\n\n')

  return `You are a code review assistant.
Review the following diffs against the original goal.

Goal: ${plan.goal}
Subtasks:
${plan.subtasks.map((s) => `- ${s.id}: ${s.title}`).join('\n')}

Diffs to review:
${diffsText}

Respond in ONE of these two formats:
1. If everything is correct: respond with exactly "OK" on the first line.
2. If a fix is needed: respond with a unified diff (no explanation, no fences).

Rules:
- Be strict but practical: only request changes for actual bugs or missing requirements.
- Don't reformat working code.`
}

function stringifyDiff(d: UnifiedDiff): string {
  // Minimal stringifier — printer is in src/lib/diff/printer.ts but we keep
  // reviewer self-contained.
  const lines: string[] = []
  lines.push(`--- a/${d.oldFile}`)
  lines.push(`+++ b/${d.newFile}`)
  for (const h of d.hunks) {
    lines.push(`@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`)
    for (const line of h.lines) {
      lines.push(`${line.kind}${line.text}`)
    }
  }
  return lines.join('\n')
}

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

/**
 * Parses reviewer response. Returns ReviewResult with all input diffs marked
 * reviewed=true. Property 20 invariant.
 */
export function parseReviewerResponse(response: string, diffs: ReviewedDiff[]): ReviewResult {
  const cleaned = response.trim()
  const reviewedDiffs = diffs.map((d) => ({ ...d, reviewed: true }))

  // OK case: first line starts with "OK" (possibly with comment after).
  if (/^OK\b/i.test(cleaned)) {
    return {
      ok: true,
      diffs: reviewedDiffs,
      comment: cleaned.slice(2).trim() || 'All diffs approved.',
    }
  }

  // Fix case: try to parse as diff.
  const fenceless = cleaned
    .replace(/^```(?:diff|patch)?\s*/m, '')
    .replace(/\s*```\s*$/m, '')
    .trim()

  if (fenceless.includes('---') && fenceless.includes('+++')) {
    try {
      const patch = parseUnifiedDiff(fenceless)
      return {
        ok: false,
        patch,
        diffs: reviewedDiffs,
        comment: 'Reviewer requested follow-up changes.',
      }
    } catch {
      // Fall through.
    }
  }

  // Ambiguous response — treat as OK with comment.
  return {
    ok: true,
    diffs: reviewedDiffs,
    comment: cleaned || 'Reviewer response unclear; accepting diffs.',
  }
}
