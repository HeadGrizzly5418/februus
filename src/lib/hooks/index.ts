/**
 * Hook/Policy system — tool gating and observability.
 *
 * Components:
 *  - PolicyEnforcer: allow/deny rules per tool
 *  - HookRunner: pre/post dispatch with event emission
 */

export {
  PolicyEnforcer,
  DEFAULT_POLICIES,
  type PolicyRule,
  type PolicyAction,
  type HookDecision,
  type ToolCallContext,
  type PreToolCallResult,
  type PostToolCallResult,
  type TurnContext,
} from './policy'

export {
  HookRunner,
  type HookEvent,
  type HookListener,
} from './hookRunner'
