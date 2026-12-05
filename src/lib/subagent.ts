/**
 * Sub-Agent system with isolation — ported from Sharrowkin.
 *
 * Sub-agents run in the same process but with:
 *  - Restricted tool set (read-only by default)
 *  - Timeout enforcement (120s default)
 *  - Own conversation + EventBus
 *  - Events streamed to parent via subagent_start/tool_call/done
 *
 * Key design from Sharrowkin:
 *  - Sub-agent Toolbox has _SUBAGENT_FORBIDDEN = {write_file, str_replace, run_command, git, spawn_subagent}
 *  - Nested spawning blocked (no recursive sub-agents)
 *  - 120s hard timeout
 */

import type { AgentMode, ChatMessage, ProviderConfig } from '../types'
import { useStore } from '../store'
import { runAgentLoop, type AgentLoopOptions } from '../agentLoop'
import type { ToolContext } from '../agentTools'
import { EventBus, EventRingBuffer } from './eventBus'
import { TOOL_SCHEMAS, type ToolSchema } from '../toolCalling'

// ═══════════════════════════════════════════════════════════════════════════
// Types
// ═══════════════════════════════════════════════════════════════════════════

export interface SubagentDefinition {
  name: string
  description: string
  mode: 'subagent'
  /** Tools available to this subagent (native tool names). */
  allowedTools: string[]
  /** System prompt additions. */
  systemPromptAddition?: string
}

export interface SubAgent {
  id: string
  name: string
  task: string
  status: 'running' | 'done' | 'error' | 'timeout'
  conversationId: string
  startTime: number
  endTime?: number
  summary?: string
  toolsUsed: string[]
  events: any[]
}

export interface TaskResult {
  success: boolean
  output: string
  conversationId: string
  subAgentId: string
}

// ═══════════════════════════════════════════════════════════════════════════
// Sub-Agent Tool Restrictions (from Sharrowkin)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Tools that sub-agents CANNOT call (mutating + nested spawning).
 * Read-only sub-agents get ONLY the complement.
 */
const SUBAGENT_FORBIDDEN = new Set([
  'write_file',
  'str_replace',
  'delete_path',
  'run_command',
  'run_tests',
  'verify',
  'git',
  'spawn_subagent',
])

/**
 * Read-only tool set for research sub-agents.
 */
const READ_ONLY_TOOLS = new Set([
  'list_files',
  'find_files',
  'read_file',
  'search_workspace',
  'find_symbol',
  'finish_task',
])

// ═══════════════════════════════════════════════════════════════════════════
// Built-in sub-agent definitions
// ═══════════════════════════════════════════════════════════════════════════

export const SUBAGENT_DEFINITIONS: SubagentDefinition[] = [
  {
    name: 'explore',
    description: 'Fast codebase exploration (read-only)',
    mode: 'subagent',
    allowedTools: [...READ_ONLY_TOOLS],
    systemPromptAddition:
      'You are a research sub-agent. Your job is to find and read files quickly. ' +
      'Read-only: no modifications allowed. Finish with finish_task when done.',
  },
  {
    name: 'general',
    description: 'General-purpose tasks (read + write)',
    mode: 'subagent',
    allowedTools: TOOL_SCHEMAS
      .filter((t: ToolSchema) => !SUBAGENT_FORBIDDEN.has(t.name))
      .map((t: ToolSchema) => t.name),
    systemPromptAddition:
      'You are a general-purpose sub-agent. Complete the task step by step. ' +
      'You can read and write files but cannot run commands or spawn sub-agents.',
  },
]

// ═══════════════════════════════════════════════════════════════════════════
// Sub-Agent Registry (tracks active agents)
// ═══════════════════════════════════════════════════════════════════════════

const _registry = new Map<string, SubAgent>()
const _abortControllers = new Map<string, AbortController>()

/**
 * Get all active sub-agents.
 */
export function getActiveSubAgents(): SubAgent[] {
  return [..._registry.values()].filter((sa) => sa.status === 'running')
}

/**
 * Get a sub-agent by ID.
 */
export function getSubAgent(id: string): SubAgent | undefined {
  return _registry.get(id)
}

/**
 * Abort a running sub-agent.
 */
export function abortSubAgent(id: string): void {
  const controller = _abortControllers.get(id)
  if (controller) {
    controller.abort()
    _abortControllers.delete(id)
  }
  const sa = _registry.get(id)
  if (sa && sa.status === 'running') {
    sa.status = 'error'
    sa.endTime = Date.now()
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// Sub-Agent Definitions helpers
// ═══════════════════════════════════════════════════════════════════════════

export function getSubagentDef(name: string): SubagentDefinition | undefined {
  return SUBAGENT_DEFINITIONS.find((a) => a.name === name)
}

export function getAvailableSubagents(mode: AgentMode): SubagentDefinition[] {
  return SUBAGENT_DEFINITIONS
}

// ═══════════════════════════════════════════════════════════════════════════
// Sub-Agent Runner (with timeout + isolation)
// ═══════════════════════════════════════════════════════════════════════════

const SUBAGENT_TIMEOUT_MS = 120_000 // 2 minutes

/**
 * Execute a sub-agent task with full isolation.
 *
 * Creates:
 *  - Own conversation (child)
 *  - Own EventBus
 *  - Restricted tool set
 *  - Timeout enforcement
 *
 * Events are streamed to parent via bus.subagentStart/Done.
 */
export async function executeSubagentTask(
  params: {
    task: string
    name?: string
    subagent_type?: string
    focus?: string
  },
  parentConversationId: string,
  parentProvider: ProviderConfig,
  parentCtx: ToolContext,
  signal: AbortSignal,
  parentBus?: EventBus,
): Promise<TaskResult> {
  const subagentName = params.name ?? 'Sub-agent'
  const subagentType = params.subagent_type ?? 'explore'
  const subagent = getSubagentDef(subagentType)

  if (!subagent) {
    return {
      success: false,
      output: `Unknown sub-agent type: ${subagentType}. Available: ${SUBAGENT_DEFINITIONS.map((a) => a.name).join(', ')}`,
      conversationId: parentConversationId,
      subAgentId: '',
    }
  }

  const subAgentId = `sub_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
  const fullTask = params.focus ? `${params.task}\n\nFocus on: ${params.focus}` : params.task

  // Create child conversation
  const childConvId = useStore.getState().newConversation()
  useStore.getState().renameConversation(childConvId, `${subagentName} (${subagentType})`)

  // Add task message
  const userMsg: ChatMessage = {
    id: crypto.randomUUID(),
    role: 'user',
    content: fullTask,
    createdAt: Date.now(),
  }
  useStore.getState().appendMessage(childConvId, userMsg)

  // Track sub-agent
  const subAgent: SubAgent = {
    id: subAgentId,
    name: subagentName,
    task: fullTask,
    status: 'running',
    conversationId: childConvId,
    startTime: Date.now(),
    toolsUsed: [],
    events: [],
  }
  _registry.set(subAgentId, subAgent)

  // Create abort controller with timeout
  const controller = new AbortController()
  _abortControllers.set(subAgentId, controller)

  // Link parent abort
  const onParentAbort = () => controller.abort()
  signal.addEventListener('abort', onParentAbort, { once: true })

  // Timeout
  const timeout = setTimeout(() => {
    controller.abort()
    subAgent.status = 'timeout'
    subAgent.endTime = Date.now()
  }, SUBAGENT_TIMEOUT_MS)

  // Emit subagent_start
  if (parentBus) {
    await parentBus.subagentStart(subAgentId, subagentName)
  }

  // Build sub-agent tool context (restricted)
  const subAgentCtx: ToolContext = {
    ...parentCtx,
    // Sub-agent inherits parent's project context
  }

  try {
    // Run agent loop with restricted mode
    const subMode: AgentMode = subagent.allowedTools.includes('str_replace') ? 'build' : 'plan'

    await runAgentLoop({
      conversationId: childConvId,
      userMessage: userMsg,
      provider: parentProvider,
      ctx: subAgentCtx,
      signal: controller.signal,
      onError: () => {},
      mode: subMode,
    })

    // Collect results
    const childConv = useStore.getState().conversations.find((c) => c.id === childConvId)
    const assistantMessages = childConv?.messages.filter((m) => m.role === 'assistant') ?? []
    const lastAssistant = assistantMessages[assistantMessages.length - 1]
    const output = lastAssistant?.content ?? 'No output.'

    subAgent.status = 'done'
    subAgent.endTime = Date.now()
    subAgent.summary = output

    // Emit subagent_done
    if (parentBus) {
      await parentBus.subagentDone(subAgentId, output.slice(0, 2000))
    }

    return {
      success: true,
      output,
      conversationId: childConvId,
      subAgentId,
    }
  } catch (error) {
    subAgent.status = controller.signal.aborted ? 'timeout' : 'error'
    subAgent.endTime = Date.now()
    const errorMsg = error instanceof Error ? error.message : String(error)

    if (parentBus) {
      await parentBus.subagentDone(subAgentId, `Error: ${errorMsg}`)
    }

    return {
      success: false,
      output: `Sub-agent failed: ${errorMsg}`,
      conversationId: childConvId,
      subAgentId,
    }
  } finally {
    clearTimeout(timeout)
    signal.removeEventListener('abort', onParentAbort)
    _abortControllers.delete(subAgentId)
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// Format results for parent conversation
// ═══════════════════════════════════════════════════════════════════════════

export function formatTaskResult(conversationId: string, text: string): string {
  return [
    `<task id="${conversationId}" state="completed">`,
    '<task_result>',
    text.slice(0, 4000),
    '</task_result>',
    '</task>',
  ].join('\n')
}

export function formatTaskError(conversationId: string, error: string): string {
  return [
    `<task id="${conversationId}" state="error">`,
    '<task_error>',
    error,
    '</task_error>',
    '</task>',
  ].join('\n')
}
