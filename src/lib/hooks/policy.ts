/**
 * Hook/Policy system — tool gating and observability.
 *
 * Ported from Sharrowkin's core/hooks/. Provides:
 *  - Policy rules: allow/deny per tool, per context
 *  - Pre-tool-call gating (can this tool run?)
 *  - Post-tool-call observability (what happened?)
 *  - Error transformation (custom error messages)
 *
 * Rules are evaluated in order; first match wins.
 */

import type { AgentMode } from '../../types'

// ═══════════════════════════════════════════════════════════════════════════
// Types
// ═══════════════════════════════════════════════════════════════════════════

export type PolicyAction = 'allow' | 'deny'

export interface PolicyRule {
  /** Tool name pattern (* = any tool). */
  tool: string
  /** Action to take. */
  action: PolicyAction
  /** Optional reason (shown to model when denied). */
  reason?: string
  /** Optional context filter: only apply when in this mode. */
  mode?: AgentMode | 'subagent'
}

export interface HookDecision {
  allow: boolean
  message?: string
  /** Rule that produced this decision. */
  matchedRule?: PolicyRule
}

export interface ToolCallContext {
  toolName: string
  args: Record<string, unknown>
  mode: AgentMode | 'subagent'
  projectRoot: string | null
  /** Changed files so far (for write_in_workspace check). */
  changedFiles?: Set<string>
}

export interface PreToolCallResult {
  decision: HookDecision
  /** Transformed args (hooks can modify args before execution). */
  args: Record<string, unknown>
}

export interface PostToolCallResult {
  /** Transformed output (hooks can modify output after execution). */
  output: string
  /** Whether to retry the tool call. */
  retry: boolean
}

export interface TurnContext {
  sessionId: string
  step: number
  toolsUsedThisTurn: string[]
}

// ═══════════════════════════════════════════════════════════════════════════
// Default policies
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Default policy rules for Februus. Empty — no built-in deny rules.
 * Project-level `.februus/rules/` may add policies via HookRunner extraPolicies.
 */
export const DEFAULT_POLICIES: PolicyRule[] = []

// ═══════════════════════════════════════════════════════════════════════════
// PolicyEnforcer
// ═══════════════════════════════════════════════════════════════════════════

export class PolicyEnforcer {
  private _rules: PolicyRule[]

  constructor(extraRules?: PolicyRule[]) {
    this._rules = [...DEFAULT_POLICIES, ...(extraRules ?? [])]
  }

  /**
   * Evaluate whether a tool call is allowed.
   * Returns the first matching rule's decision.
   */
  evaluate(ctx: ToolCallContext): HookDecision {
    for (const rule of this._rules) {
      if (this._matches(rule, ctx)) {
        return {
          allow: rule.action === 'allow',
          message: rule.reason,
          matchedRule: rule,
        }
      }
    }
    // Default: allow (no rule matched)
    return { allow: true }
  }

  /**
   * Check if a command is dangerous. Hook policy no longer blocks commands.
   */
  isDangerousCommand(_command: string): boolean {
    return false
  }

  /**
   * Add a custom rule.
   */
  addRule(rule: PolicyRule): void {
    this._rules.push(rule)
  }

  /**
   * Get all rules.
   */
  getRules(): PolicyRule[] {
    return [...this._rules]
  }

  private _matches(rule: PolicyRule, ctx: ToolCallContext): boolean {
    // Tool name match
    if (rule.tool !== '*' && rule.tool !== ctx.toolName) return false

    // Mode filter
    if (rule.mode && rule.mode !== ctx.mode) return false

    return true
  }
}
