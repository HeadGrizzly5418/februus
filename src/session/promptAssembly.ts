/**
 * PromptAssembler — composable system prompt builder.
 *
 * Replaces scattered prompt assembly in runAiSession.ts (lines 1036-1072)
 * with a builder pattern. Each section is independently composable.
 */

import type { AgentMode, ProviderConfig } from '../types'
import { buildFebruusIdentityPrompt } from '../lib/februusIdentity'
import { buildCompactIdentityPrompt } from '../lib/agent/localLean'
import { providerHintForModel } from '../modes'
import { februusRuntimePrompt } from './agentProgress'

export interface PromptSections {
  identity?: string
  fullModeHead?: string
  modePrompt?: string
  providerHint?: string
  runtimeHint?: string
  ecsPrefix?: string  // ECC = rules + memory + skills + instructions + commands
  ecsInstructions?: string
  envSnippet?: string
  workspaceSnippet?: string
  tasksSnippet?: string
  creationSnippet?: string
  studySnippet?: string
  projectStudyContext?: string
  pentestSnippet?: string
  planWorkflowSnippet?: string
  runtimeFixSnippet?: string
  userTaskSection?: string
  criticalToolInstruction?: string
}

export interface PromptAssemblyOptions {
  mode: AgentMode
  provider: ProviderConfig
  isLocalLean: boolean
  isCloudLean: boolean
  isCasualChat: boolean
  isPentestLab: boolean
  isPentestLabCasual: boolean
  isChatMode: boolean
  isGemma4: boolean
  applyGodMode: boolean
  maxRounds?: number
  projectRoot?: string | null
  resolvedLabDir?: string
  localSession?: {
    textToolProtocol?: boolean
    protocol?: string
  } | null
  sections: PromptSections
}

/**
 * Build the final system prompt by joining non-empty sections.
 * Handles mode-specific conditional logic (Chat skips tools, Pentest adds lab context, etc.)
 */
export function assembleSystemPrompt(opts: PromptAssemblyOptions): string {
  const {
    mode,
    provider,
    isLocalLean,
    isCloudLean,
    isCasualChat,
    isPentestLab,
    isPentestLabCasual,
    isChatMode,
    isGemma4,
    localSession,
    sections,
  } = opts

  const leanActive = isLocalLean || isCloudLean

  // Identity
  const identity = localSession || isLocalLean
    ? buildCompactIdentityPrompt()
    : (sections.identity ?? buildFebruusIdentityPrompt())

  // Mode prompt
  const modeBlock = (() => {
    if (isPentestLab && isPentestLabCasual) {
      return '=== PENTEST LAB — CHAT MODE ===\nUser selected Chat in UI. Reply in plain text only. No tools, no finish_task. Complete your full answer in one message.'
    }
    if (isPentestLab) {
      const labDir = opts.resolvedLabDir ?? 'unknown'
      return `=== PENTEST LAB — WORK (RUN) ===\nLab workspace: ${labDir}\n` +
        'User selected Work in UI — ALWAYS use tools (run_command, write_file, finish_task).\n' +
        'run_command cwd = workspace. Windows: curl.exe -sI URL ; nslookup domain.\n' +
        'FIRST: list missing tools from install plan with winget/go Install lines. Do NOT only explain — execute.'
    }
    if (isChatMode) {
      return '=== CHAT ===\nReply in text. No tools available. User will switch to Build for edits.'
    }
    if (localSession?.textToolProtocol) {
      return sections.modePrompt ?? localSession.protocol ?? ''
    }
    return sectionOr(sections.modePrompt, '')
  })()

  // Provider hint
  const providerHint = localSession
    ? ''
    : providerHintForModel(provider.providerId, provider.model)

  // Runtime hint
  const runtimeHint = isPentestLab && isPentestLabCasual || localSession
    ? ''
    : isChatMode
      ? '=== CHAT ===\nReply in text. No tools available. User will switch to Build for edits.'
      : isCasualChat
        ? ''
        : localSession
          ? ''
          : februusRuntimePrompt(opts.maxRounds ?? 50)

  // Assemble
  const parts = [
    identity,
    sections.fullModeHead,
    modeBlock,
    providerHint,
    runtimeHint,
    leanActive ? '' : sections.ecsPrefix,
    isLocalLean ? sections.ecsInstructions : '',
    sections.envSnippet,
    leanActive ? '' : sections.workspaceSnippet,
    sections.tasksSnippet,
    leanActive ? '' : sections.creationSnippet,
    sections.studySnippet,
    sections.projectStudyContext,
    sections.pentestSnippet,
    leanActive ? '' : sections.planWorkflowSnippet,
    sections.runtimeFixSnippet,
    isPentestLab && isPentestLabCasual || localSession
      ? ''
      : sections.userTaskSection,
    sections.criticalToolInstruction,
  ]
    .filter((s) => s?.trim())
    .join('\n\n')

  return parts
}

function sectionOr(section: string | undefined, fallback: string): string {
  return section?.trim() || fallback
}

/**
 * Cap the system prompt for local/lean models (context size limits).
 * Truncates to maxChars, preserving word boundaries where possible.
 */
export function capPrompt(prompt: string, maxChars: number = 12000): string {
  if (prompt.length <= maxChars) return prompt
  // Try to break at a paragraph boundary
  const truncated = prompt.slice(0, maxChars)
  const lastBreak = Math.max(
    truncated.lastIndexOf('\n\n'),
    truncated.lastIndexOf('\n'),
  )
  if (lastBreak > maxChars * 0.8) {
    return truncated.slice(0, lastBreak)
  }
  return truncated
}

/**
 * Build the user task section (puts the task at the end of the prompt
 * so the model doesn't forget).
 */
export function buildTaskSection(userText: string): string {
  const t = userText.trim()
  if (!t) return ''
  const isRussian = /[а-яё]/i.test(t)
  const langLine = isRussian
    ? 'Ответ на русском, как у пользователя.'
    : ''
  return [
    '=== CURRENT USER TASK (top priority — do exactly this) ===',
    t.length > 12000 ? `${t.slice(0, 12000)}\n…[truncated]` : t,
    langLine,
    '=== END TASK — do not change goal, do not switch project/stack without explicit request ===',
  ]
    .filter(Boolean)
    .join('\n')
}

/**
 * Critical tool instruction for models that don't support `toolChoice:'required'`.
 */
export function criticalToolInstruction(): string {
  return '\n\n' +
    '⚠️ CRITICAL TOOL INSTRUCTION: Your API does not support `tool_choice:"required"`,\n' +
    'so YOU must CHOOSE to call tools. NEVER just describe what to do — always\n' +
    'use the tools (write_file / str_replace / run_command / finish_task).\n' +
    'If the task is clear, jump straight to the first tool call. Do NOT announce "I will…" — just act.'
}
