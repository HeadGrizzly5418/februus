/**
 * Permission policy engine (allow/deny/ask with wildcard matching).
 *
 * Mirrors opencode-dev's permission system adapted for Februus's
 * single-process Electron architecture.
 *
 * Rules are evaluated in order — last matching rule wins.
 * Wildcard patterns: * matches anything, ? matches single char.
 */

export type PermissionAction = 'allow' | 'deny' | 'ask'

export interface PermissionRule {
  /** Permission name, e.g. "edit", "shell", "task", "*" */
  permission: string
  /** File/tool pattern, e.g. "*", "*.env", "src/*" */
  pattern: string
  /** Action to take */
  action: PermissionAction
}

export type PermissionRuleset = PermissionRule[]

/**
 * Wildcard pattern matching (like opencode-dev's Wildcard.match).
 * Supports * (any chars) and ? (single char).
 */
function wildcardMatch(pattern: string, value: string): boolean {
  // Convert glob pattern to regex
  const regexStr = '^' + pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&') // escape regex specials except * and ?
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.') + '$'
  return new RegExp(regexStr, 'i').test(value)
}

/**
 * Evaluate a permission against patterns using a ruleset.
 * Returns the matching rule, or a default "ask" if no rule matches.
 *
 * Mirrors opencode-dev's PermissionV2.evaluate():
 * - Walks rulesets in order
 * - For each ruleset, finds the LAST rule matching both permission and pattern
 * - First ruleset that has a match wins
 * - If no ruleset matches, defaults to "ask"
 */
export function evaluatePermission(
  permission: string,
  pattern: string,
  ...rulesets: PermissionRuleset[]
): PermissionRule {
  for (const ruleset of rulesets) {
    // findLast — last matching rule wins within a ruleset
    const match = [...ruleset].reverse().find(
      (rule) =>
        wildcardMatch(rule.permission, permission) &&
        wildcardMatch(rule.pattern, pattern),
    )
    if (match) return match
  }
  // Default: ask
  return { permission, pattern: '*', action: 'ask' }
}

/**
 * Merge multiple rulesets into a single flat ruleset.
 */
export function mergeRulesets(...rulesets: PermissionRuleset[]): PermissionRuleset {
  return rulesets.flat()
}

/**
 * Get set of tools that are explicitly denied (with pattern "*").
 */
export function getDisabledTools(tools: string[], ruleset: PermissionRuleset): Set<string> {
  const EDIT_TOOLS = ['edit', 'write', 'create', 'apply_patch']
  return new Set(
    tools.filter((tool) => {
      const permission = EDIT_TOOLS.includes(tool) ? 'edit' : tool
      const rule = [...ruleset].reverse().find(
        (r) => wildcardMatch(r.permission, permission),
      )
      return rule?.pattern === '*' && rule.action === 'deny'
    }),
  )
}

/**
 * Build permission ruleset from config object.
 * Config format: { "permission": "action" } or { "permission": { "pattern": "action" } }
 */
export function rulesetFromConfig(config: Record<string, unknown>): PermissionRuleset {
  const rules: PermissionRule[] = []
  for (const [key, value] of Object.entries(config)) {
    if (typeof value === 'string' && (value === 'allow' || value === 'deny' || value === 'ask')) {
      rules.push({ permission: key, action: value, pattern: '*' })
      continue
    }
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      for (const [pattern, action] of Object.entries(value as Record<string, string>)) {
        if (action === 'allow' || action === 'deny' || action === 'ask') {
          rules.push({ permission: key, pattern, action })
        }
      }
    }
  }
  return rules
}

// ─────────────────────────────────────────────────────────────────────
// Built-in agent permission profiles (mirrors opencode-dev agent.ts)
// ─────────────────────────────────────────────────────────────────────

/** Default permissions for all agents */
const DEFAULT_RULES: PermissionRuleset = [
  { permission: '*', pattern: '*', action: 'allow' },
  { permission: 'doom_loop', pattern: '*', action: 'ask' },
  { permission: 'external_directory', pattern: '*', action: 'ask' },
  { permission: 'question', pattern: '*', action: 'deny' },
  { permission: 'plan_enter', pattern: '*', action: 'deny' },
  { permission: 'plan_exit', pattern: '*', action: 'deny' },
  { permission: 'task', pattern: '*', action: 'deny' },
  { permission: 'read', pattern: '*', action: 'allow' },
  { permission: 'read', pattern: '*.env', action: 'ask' },
  { permission: 'read', pattern: '*.env.*', action: 'ask' },
  { permission: 'read', pattern: '*.env.example', action: 'allow' },
]

/** Build agent — full access */
export const BUILD_RULES: PermissionRuleset = mergeRulesets(
  DEFAULT_RULES,
  [
    { permission: 'question', pattern: '*', action: 'allow' },
    { permission: 'plan_enter', pattern: '*', action: 'allow' },
    { permission: 'task', pattern: '*', action: 'allow' },
  ],
)

/** Plan agent — read-only, can exit plan */
export const PLAN_RULES: PermissionRuleset = mergeRulesets(
  DEFAULT_RULES,
  [
    { permission: 'question', pattern: '*', action: 'allow' },
    { permission: 'plan_exit', pattern: '*', action: 'allow' },
    // Deny all mutating tools
    { permission: 'edit', pattern: '*', action: 'deny' },
    { permission: 'write', pattern: '*', action: 'deny' },
    { permission: 'create', pattern: '*', action: 'deny' },
    { permission: 'delete', pattern: '*', action: 'deny' },
    { permission: 'shell', pattern: '*', action: 'deny' },
  ],
)

/** Explore subagent — read-only exploration */
export const EXPLORE_RULES: PermissionRuleset = mergeRulesets(
  DEFAULT_RULES,
  [
    { permission: '*', pattern: '*', action: 'deny' },
    { permission: 'grep', pattern: '*', action: 'allow' },
    { permission: 'glob', pattern: '*', action: 'allow' },
    { permission: 'list', pattern: '*', action: 'allow' },
    { permission: 'bash', pattern: '*', action: 'allow' },
    { permission: 'webfetch', pattern: '*', action: 'allow' },
    { permission: 'websearch', pattern: '*', action: 'allow' },
    { permission: 'read', pattern: '*', action: 'allow' },
  ],
)

/** General subagent — all tools except todowrite */
export const GENERAL_RULES: PermissionRuleset = mergeRulesets(
  DEFAULT_RULES,
  [
    { permission: 'todowrite', pattern: '*', action: 'deny' },
    { permission: 'task', pattern: '*', action: 'deny' },
  ],
)

/**
 * Get permission ruleset for an agent name.
 */
export function getAgentRules(agentName: string): PermissionRuleset {
  switch (agentName) {
    case 'build': return BUILD_RULES
    case 'plan': return PLAN_RULES
    case 'explore': return EXPLORE_RULES
    case 'general': return GENERAL_RULES
    default: return BUILD_RULES
  }
}

/**
 * Derive subagent session permissions from parent.
 * Mirrors opencode-dev's deriveSubagentSessionPermission().
 */
export function deriveSubagentPermissions(
  parentRuleset: PermissionRuleset,
  subagentName: string,
): PermissionRuleset {
  const subagentRules = getAgentRules(subagentName)
  // Subagent gets its own rules, but parent's deny rules still apply
  const parentDenials = parentRuleset.filter((r) => r.action === 'deny')
  return mergeRulesets(subagentRules, parentDenials)
}
