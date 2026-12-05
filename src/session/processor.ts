/**
 * Session processor — OpenCode-style.
 *
 * One `streamText` call per user message. The AI SDK handles the tool
 * calling loop internally via `maxSteps`. No outer round loop, no nudge
 * engine, no recovery passes. Doom loop detection happens inside
 * `onStepFinish`.
 */

import { streamText, type CoreMessage, type LanguageModel, type ToolSet } from 'ai'
import type { AgentMode } from '../types'
import { looksLikeProseCodeDump } from '../lib/gemma4ToolFormat'
import {
  looksLikeExecutableToolMarkup,
  stripAllToolMarkup,
} from '../lib/xmlToolFallback'
import { markModelWeakForSession } from '../toolCalling'
import {
  executeTextToolFallback,
  tryBootstrapHtmlWrite,
  tryBootstrapPlanMarkdownWrite,
  tryBootstrapLandingOutlineWrite,
} from './textToolFallback'

// ── Constants ──────────────────────────────────────────────────────────

/** Max tool-calling steps per AI SDK stream (like OpenCode). */
export const MAX_AGENT_STEPS = 25

/** Kept for backward compat — use MAX_AGENT_STEPS. */
export const STEPS_PER_ROUND = MAX_AGENT_STEPS

export const MAX_ROUNDS_BUILD = 50
export const MAX_ROUNDS_PLAN = 40
export const MAX_ROUNDS_PENTEST_LAB = 18

/** OpenCode: 3 identical tool calls = doom loop. */
const DOOM_LOOP_THRESHOLD = 3

// ── Types ──────────────────────────────────────────────────────────────

export interface ProcessorOptions {
  model: LanguageModel
  system: string
  messages: CoreMessage[]
  tools: ToolSet
  executeTools?: ToolSet
  abortSignal: AbortSignal
  forceTools?: boolean
  maxTokens?: number
  stopSequences?: string[]
  providerOptions?: Record<string, Record<string, unknown>>
  providerMeta?: { providerId: string; model: string }
  mode?: AgentMode
  plainToolHistory?: { conversationId: string; mode: AgentMode }
  allowHtmlBootstrap?: boolean
  planRunStepId?: number | null
  onTextDelta?: (text: string) => void
  onStepFinish?: (step: { stepNumber: number; roundStep: number; toolCalls: unknown[] }) => void
  onProgress?: (hint: string | null) => void
  /** Called when doom loop detected. Return false from callback = stop. */
  onDoomLoop?: (toolName: string, input: unknown) => void
}

export interface ProcessorResult {
  text: string
  finishReason: string
  steps: number
  toolCallsInRound: number
  /** true if stopped by doom loop detection */
  doomLoopDetected: boolean
}

// ── Text Rescue (XML markup → real tool calls) ───────────────────────

async function runTextToolRescue(
  accText: string,
  executeSet: ToolSet,
  opts: ProcessorOptions,
): Promise<{ executed: boolean; toolCallsInRound: number; strippedText: string }> {
  const plain = opts.plainToolHistory ? { plainHistory: opts.plainToolHistory } : undefined
  const fallback = await executeTextToolFallback(accText, executeSet, plain)
  if (fallback.executed) return fallback

  if (opts.allowHtmlBootstrap && looksLikeProseCodeDump(accText)) {
    const boot = await tryBootstrapHtmlWrite(accText, executeSet, plain)
    if (boot.executed) return boot
  }

  if (opts.allowHtmlBootstrap && opts.planRunStepId != null) {
    const planBoot = await tryBootstrapPlanMarkdownWrite(accText, executeSet, opts.planRunStepId, plain)
    if (planBoot.executed) return planBoot
  }

  if (opts.allowHtmlBootstrap) {
    const landingBoot = await tryBootstrapLandingOutlineWrite(accText, executeSet, plain)
    if (landingBoot.executed) return landingBoot
  }

  return fallback
}

// ── Core Processor (OpenCode-style: one stream, AI SDK does the loop) ─

export async function runSessionProcessor(opts: ProcessorOptions): Promise<ProcessorResult> {
  let accText = ''
  let stepCount = 0
  let toolCallsInRound = 0
  let doomLoop = false
  const executeSet = opts.executeTools ?? opts.tools

  // Doom loop: track last N tool calls (name + key args)
  const lastToolCalls: Array<{ name: string; key: string }> = []

  function pushToolCall(name: string, args: Record<string, unknown>) {
    const norm = name === 'create' ? 'write_file'
      : name === 'edit' ? 'str_replace'
      : name === 'read' ? 'read_file'
      : name === 'terminal' ? 'run_command'
      : name === 'list' ? 'list_files'
      : name === 'search' ? 'search_workspace'
      : name === 'symbol' ? 'find_symbol'
      : name
    const key = (args.path as string) ?? (args.command as string) ?? ''
    lastToolCalls.push({ name: norm, key })

    // Trim to threshold
    while (lastToolCalls.length > DOOM_LOOP_THRESHOLD) {
      lastToolCalls.shift()
    }

    // Check doom loop: last N calls all same tool + same input
    if (lastToolCalls.length === DOOM_LOOP_THRESHOLD) {
      const first = lastToolCalls[0]
      if (lastToolCalls.every((t) => t.name === first.name && t.key === first.key)) {
        doomLoop = true
        opts.onDoomLoop?.(first.name, lastToolCalls.map((t) => ({ name: t.name, key: t.key })))
      }
    }
  }

  try {
    const result = streamText({
      model: opts.model,
      system: opts.system,
      messages: opts.messages,
      tools: opts.tools,
      toolChoice: opts.forceTools ? 'required' : 'auto',
      maxSteps: MAX_AGENT_STEPS,
      maxTokens: opts.maxTokens ?? 8192,
      ...(opts.stopSequences?.length ? { stopSequences: opts.stopSequences } : {}),
      abortSignal: opts.abortSignal,
      maxRetries: 3,
      ...(opts.providerOptions ? { providerOptions: opts.providerOptions as any } : {}),
      experimental_repairToolCall: async ({ toolCall }) => {
        const lower = toolCall.toolName.toLowerCase()
        if (lower !== toolCall.toolName && lower in executeSet) {
          return { ...toolCall, toolName: lower }
        }
        return null
      },
      onStepFinish: ({ toolCalls }) => {
        stepCount++
        const calls = toolCalls ?? []
        toolCallsInRound += calls.length

        // Doom loop detection: track each tool call
        for (const tc of calls) {
          pushToolCall(tc.toolName, (tc.args ?? {}) as Record<string, unknown>)
        }

        // If doom loop detected, abort the stream
        if (doomLoop) {
          opts.abortSignal // can't abort from here, but flag is set
        }

        opts.onStepFinish?.({
          stepNumber: stepCount,
          roundStep: stepCount,
          toolCalls: calls,
        })
      },
    })

    for await (const chunk of result.textStream) {
      if (doomLoop) break
      accText += chunk
      opts.onTextDelta?.(accText)
    }

    let finishReason = (await result.finishReason) ?? 'unknown'
    const steps = (await result.steps)?.length ?? stepCount

    if (doomLoop) {
      finishReason = 'stop'
    }

    // Text rescue: if no tools were called but text was output
    if (toolCallsInRound === 0 && accText.trim()) {
      const rescued = await runTextToolRescue(accText, executeSet, opts)
      if (rescued.executed) {
        toolCallsInRound = rescued.toolCallsInRound
        accText = rescued.strippedText
        finishReason = 'tool-calls'
      } else if (looksLikeExecutableToolMarkup(accText)) {
        accText = stripAllToolMarkup(accText)
        if (opts.providerMeta) {
          markModelWeakForSession(opts.providerMeta.providerId, opts.providerMeta.model)
        }
      }
    }

    return { text: accText, finishReason, steps, toolCallsInRound, doomLoopDetected: doomLoop }
  } catch (e) {
    if (toolCallsInRound === 0 && accText.trim()) {
      const rescued = await runTextToolRescue(accText, executeSet, opts)
      if (rescued.executed) {
        return {
          text: rescued.strippedText,
          finishReason: 'tool-calls',
          steps: stepCount,
          toolCallsInRound: rescued.toolCallsInRound,
          doomLoopDetected: doomLoop,
        }
      }
    }

    if (accText.trim()) {
      return { text: accText, finishReason: 'error', steps: stepCount, toolCallsInRound: 0, doomLoopDetected: doomLoop }
    }

    throw e
  }
}

// ── Backward-compat wrappers ──────────────────────────────────────────

/**
 * Old SessionLoopOptions — kept for backward compat.
 * `runSessionLoop` now just calls `runSessionProcessor` once (AI SDK
 * handles the tool loop internally via `maxSteps`).
 */
export interface SessionLoopOptions extends Omit<ProcessorOptions, 'messages'> {
  maxRounds: number
  getMessages: () => CoreMessage[]
  shouldStop: () => boolean
  onRoundStart: (round: number) => string | void
  onRoundEnd?: (round: number, result: ProcessorResult) => void
  shouldContinueAfterStop?: (round: number, result: ProcessorResult) => boolean
}

/**
 * Backward-compat: runs a single `runSessionProcessor` call.
 * AI SDK handles the tool loop internally — no outer round loop.
 */
export async function runSessionLoop(opts: SessionLoopOptions): Promise<ProcessorResult> {
  const result = await runSessionProcessor({
    model: opts.model,
    system: opts.system,
    messages: opts.getMessages(),
    tools: opts.tools,
    executeTools: opts.executeTools,
    forceTools: opts.forceTools,
    abortSignal: opts.abortSignal,
    maxTokens: opts.maxTokens,
    mode: opts.mode,
    providerMeta: opts.providerMeta,
    stopSequences: opts.stopSequences,
    providerOptions: opts.providerOptions,
    plainToolHistory: opts.plainToolHistory,
    allowHtmlBootstrap: opts.allowHtmlBootstrap,
    planRunStepId: opts.planRunStepId,
    onTextDelta: opts.onTextDelta,
    onStepFinish: (s) => opts.onStepFinish?.({ ...s, stepNumber: s.stepNumber }),
    onProgress: opts.onProgress,
  })

  return result
}
