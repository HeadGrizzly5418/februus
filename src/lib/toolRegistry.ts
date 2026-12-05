/**
 * Tool Registry — central registration and filtering of agent tools.
 *
 * Mirrors opencode-dev's ToolRegistry adapted for Februus's XML-tag protocol.
 * Manages built-in tools, applies permission-based filtering, and supports
 * custom tools loaded from .februus/tools/ directory.
 */

import type { AgentMode, ProviderConfig } from '../types'
import { evaluatePermission, getAgentRules, getDisabledTools, type PermissionRuleset } from './permission'

// ─────────────────────────────────────────────────────────────────────
// Tool definition
// ─────────────────────────────────────────────────────────────────────

export interface ToolDef {
  /** Unique tool identifier */
  id: string
  /** Human-readable description for the model */
  description: string
  /** Permission name used for evaluation */
  permission: string
  /** Whether tool requires user confirmation */
  requiresConfirmation: boolean
  /** Whether tool is available in plan mode */
  planMode: boolean
}

// ─────────────────────────────────────────────────────────────────────
// Built-in tool definitions
// ─────────────────────────────────────────────────────────────────────

export const BUILTIN_TOOLS: ToolDef[] = [
  {
    id: 'list',
    description: 'List files in the project directory',
    permission: 'list',
    requiresConfirmation: false,
    planMode: true,
  },
  {
    id: 'read',
    description: 'Read file content',
    permission: 'read',
    requiresConfirmation: false,
    planMode: true,
  },
  {
    id: 'search',
    description: 'Search across project files',
    permission: 'grep',
    requiresConfirmation: false,
    planMode: true,
  },
  {
    id: 'find_symbol',
    description: 'Find class/function definition by name',
    permission: 'grep',
    requiresConfirmation: false,
    planMode: true,
  },
  {
    id: 'create',
    description: 'Create a new file with content',
    permission: 'edit',
    requiresConfirmation: true,
    planMode: false,
  },
  {
    id: 'edit',
    description: 'Replace entire file content',
    permission: 'edit',
    requiresConfirmation: true,
    planMode: false,
  },
  {
    id: 'delete',
    description: 'Delete a file',
    permission: 'edit',
    requiresConfirmation: true,
    planMode: false,
  },
  {
    id: 'note',
    description: 'Leave a comment/note',
    permission: 'note',
    requiresConfirmation: false,
    planMode: true,
  },
  {
    id: 'finish',
    description: 'Mark task as complete',
    permission: 'finish',
    requiresConfirmation: false,
    planMode: true,
  },
  {
    id: 'plan_exit',
    description: 'Exit plan mode and switch to build',
    permission: 'plan_exit',
    requiresConfirmation: false,
    planMode: true,
  },
  {
    id: 'shell',
    description: 'Execute a shell command',
    permission: 'shell',
    requiresConfirmation: true,
    planMode: false,
  },
  {
    id: 'task',
    description: 'Delegate to a subagent',
    permission: 'task',
    requiresConfirmation: false,
    planMode: false,
  },
  // v0.9 memory/skill tools
  {
    id: 'memory_save',
    description: 'Save to project memory',
    permission: 'memory_save',
    requiresConfirmation: false,
    planMode: false,
  },
  {
    id: 'memory_recall',
    description: 'Recall from project memory',
    permission: 'memory_recall',
    requiresConfirmation: false,
    planMode: true,
  },
  {
    id: 'skill_save',
    description: 'Save a new skill',
    permission: 'skill_save',
    requiresConfirmation: true,
    planMode: false,
  },
  {
    id: 'skill_update',
    description: 'Update an existing skill',
    permission: 'skill_update',
    requiresConfirmation: true,
    planMode: false,
  },
  {
    id: 'skill_list',
    description: 'List available skills',
    permission: 'skill_list',
    requiresConfirmation: false,
    planMode: true,
  },
]

// ─────────────────────────────────────────────────────────────────────
// Custom tool definitions (loaded from .februus/tools/)
// ─────────────────────────────────────────────────────────────────────

export interface CustomToolDef extends ToolDef {
  /** Source file path */
  sourcePath: string
}

// ─────────────────────────────────────────────────────────────────────
// Registry state
// ─────────────────────────────────────────────────────────────────────

interface RegistryState {
  /** Built-in tools */
  builtin: ToolDef[]
  /** Custom tools loaded from .februus/tools/ */
  custom: CustomToolDef[]
  /** Current agent ruleset */
  agentRuleset: PermissionRuleset
  /** Current mode */
  mode: AgentMode
}

let state: RegistryState = {
  builtin: [...BUILTIN_TOOLS],
  custom: [],
  agentRuleset: getAgentRules('build'),
  mode: 'build',
}

// ─────────────────────────────────────────────────────────────────────
// Public API
// ─────────────────────────────────────────────────────────────────────

/**
 * Initialize the registry for a given agent mode.
 * Called when agent mode changes.
 */
export function initRegistry(mode: AgentMode): void {
  state.mode = mode
  state.agentRuleset = getAgentRules(mode === 'plan' ? 'plan' : 'build')
}

/**
 * Get all available tools for the current agent mode, filtered by permissions.
 * Mirrors opencode-dev's ToolRegistry.tools() filtering logic.
 */
export function getAvailableTools(
  provider: ProviderConfig,
  mode: AgentMode,
): ToolDef[] {
  const agentName = mode === 'plan' ? 'plan' : 'build'
  const ruleset = getAgentRules(agentName)

  const allTools = [...state.builtin, ...state.custom]

  return allTools.filter((tool) => {
    // In plan mode, only allow tools marked as planMode
    if (mode === 'plan' && !tool.planMode) {
      // Exception: plan_exit is always allowed in plan mode
      if (tool.id === 'plan_exit') return true
      return false
    }

    // Check permission rules
    const rule = evaluatePermission(tool.permission, '*', ruleset)
    if (rule.action === 'deny') return false
    // 'allow' or 'ask' — include the tool
    return true
  })
}

/**
 * Get tool definition by ID.
 */
export function getToolDef(toolId: string): ToolDef | undefined {
  return [...state.builtin, ...state.custom].find((t) => t.id === toolId)
}

/**
 * Check if a tool is allowed by the current permission ruleset.
 */
export function isToolAllowed(
  toolId: string,
  mode: AgentMode,
): boolean {
  const tool = getToolDef(toolId)
  if (!tool) return false

  const agentName = mode === 'plan' ? 'plan' : 'build'
  const ruleset = getAgentRules(agentName)

  if (mode === 'plan' && !tool.planMode && tool.id !== 'plan_exit') {
    return false
  }

  const rule = evaluatePermission(tool.permission, '*', ruleset)
  return rule.action !== 'deny'
}

/**
 * Get disabled tools for the current agent.
 */
export function getDisabledToolNames(mode: AgentMode): Set<string> {
  const agentName = mode === 'plan' ? 'plan' : 'build'
  const ruleset = getAgentRules(agentName)
  const allIds = [...state.builtin, ...state.custom].map((t) => t.id)
  return getDisabledTools(allIds, ruleset)
}

/**
 * Register a custom tool (loaded from .februus/tools/ or plugins).
 */
export function registerCustomTool(tool: CustomToolDef): void {
  // Remove existing tool with same ID
  state.custom = state.custom.filter((t) => t.id !== tool.id)
  state.custom.push(tool)
}

/**
 * Unregister a custom tool.
 */
export function unregisterCustomTool(toolId: string): void {
  state.custom = state.custom.filter((t) => t.id !== toolId)
}

/**
 * Get all registered tool IDs.
 */
export function getAllToolIds(): string[] {
  return [...state.builtin, ...state.custom].map((t) => t.id)
}

/**
 * Build description for the task tool (lists available subagents).
 * Mirrors opencode-dev's ToolRegistry.describeTask().
 */
export function describeAvailableSubagents(mode: AgentMode): string {
  const agents = [
    { name: 'explore', description: 'Fast codebase exploration (read-only)' },
    { name: 'general', description: 'General-purpose multi-step tasks' },
  ]

  const agentName = mode === 'plan' ? 'plan' : 'build'
  const ruleset = getAgentRules(agentName)

  // Filter out agents that are denied by permission
  const available = agents.filter((a) => {
    const rule = evaluatePermission('task', a.name, ruleset)
    return rule.action !== 'deny'
  })

  if (available.length === 0) return 'No subagents available.'

  return [
    'Available agent types and the tools they have access to:',
    ...available.map((a) => `- ${a.name}: ${a.description}`),
  ].join('\n')
}

/**
 * Get tool definitions formatted for the model's system prompt.
 * Returns XML-style tool descriptions (Februus's protocol).
 */
export function formatToolsForPrompt(
  provider: ProviderConfig,
  mode: AgentMode,
): string {
  const tools = getAvailableTools(provider, mode)
  const lines: string[] = []

  for (const tool of tools) {
    lines.push(`- <${tool.id}/> — ${tool.description}`)
  }

  return lines.join('\n')
}
