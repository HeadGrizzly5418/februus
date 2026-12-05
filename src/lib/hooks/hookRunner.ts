/**
 * HookRunner — pre/post tool-call dispatch with policy gating.
 *
 * Ported from Sharrowkin's core/hooks/base.py. Each tool call flows through:
 *  1. Pre-tool-call: policy gating + arg transformation
 *  2. Tool execution (in the caller)
 *  3. Post-tool-call: output transformation + observability
 *  4. On-error: error transformation
 */

import {
  PolicyEnforcer,
  type ToolCallContext,
  type PreToolCallResult,
  type PostToolCallResult,
  type TurnContext,
  type PolicyRule,
} from './policy'

// ═══════════════════════════════════════════════════════════════════════════
// Types
// ═══════════════════════════════════════════════════════════════════════════

export interface HookEvent {
  type: 'pre_tool_call' | 'post_tool_call' | 'on_error' | 'policy_deny'
  toolName: string
  args?: Record<string, unknown>
  output?: string
  error?: string
  decision?: string
  timestamp: number
}

export type HookListener = (event: HookEvent) => void

// ═══════════════════════════════════════════════════════════════════════════
// HookRunner
// ═══════════════════════════════════════════════════════════════════════════

export class HookRunner {
  private _enforcer: PolicyEnforcer
  private _listeners: HookListener[] = []
  private _turnContext: TurnContext

  constructor(opts?: {
    extraPolicies?: PolicyRule[]
    turnContext?: TurnContext
  }) {
    this._enforcer = new PolicyEnforcer(opts?.extraPolicies)
    this._turnContext = opts?.turnContext ?? {
      sessionId: '',
      step: 0,
      toolsUsedThisTurn: [],
    }
  }

  get enforcer(): PolicyEnforcer {
    return this._enforcer
  }

  get turnContext(): TurnContext {
    return this._turnContext
  }

  /**
   * Add an event listener.
   */
  onEvent(listener: HookListener): () => void {
    this._listeners.push(listener)
    return () => {
      const idx = this._listeners.indexOf(listener)
      if (idx >= 0) this._listeners.splice(idx, 1)
    }
  }

  /**
   * Pre-tool-call: evaluate policy + emit event.
   * Returns whether the tool is allowed.
   */
  async dispatchPreToolCall(ctx: ToolCallContext): Promise<PreToolCallResult> {
    // Evaluate policy
    const decision = this._enforcer.evaluate(ctx)

    // Emit event
    this._emit({
      type: decision.allow ? 'pre_tool_call' : 'policy_deny',
      toolName: ctx.toolName,
      args: ctx.args,
      decision: decision.allow ? 'allow' : `deny: ${decision.message}`,
      timestamp: Date.now(),
    })

    // Track tool usage
    this._turnContext.toolsUsedThisTurn.push(ctx.toolName)

    return {
      decision,
      args: { ...ctx.args }, // args are passed through unchanged by default
    }
  }

  /**
   * Post-tool-call: emit observability event.
   */
  async dispatchPostToolCall(
    toolName: string,
    args: Record<string, unknown>,
    output: string,
  ): Promise<PostToolCallResult> {
    this._emit({
      type: 'post_tool_call',
      toolName,
      args,
      output: output.slice(0, 1000),
      timestamp: Date.now(),
    })

    return { output, retry: false }
  }

  /**
   * On-error: transform error message.
   */
  async dispatchOnError(
    toolName: string,
    args: Record<string, unknown>,
    error: string,
  ): Promise<string> {
    this._emit({
      type: 'on_error',
      toolName,
      args,
      error,
      timestamp: Date.now(),
    })

    // Default: pass through error unchanged
    return error
  }

  /**
   * Advance to next step.
   */
  nextStep(): void {
    this._turnContext.step++
    this._turnContext.toolsUsedThisTurn = []
  }

  private _emit(event: HookEvent): void {
    for (const listener of this._listeners) {
      try {
        listener(event)
      } catch {
        // listeners should not crash the runner
      }
    }
  }
}
