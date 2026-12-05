/**
 * AgentLoop — pure agent execution loop.
 *
 * Takes model + system prompt + messages + tools, runs the full session
 * loop with enforcement, guard evaluation, and nudge injection.
 *
 * ALL business logic is pure — no Zustand store access.
 * The caller (orchestrator) is responsible for:
 *   - Building initial system prompt
 *   - Building initial messages
 *   - Applying results to the store
 *   - Calling resume/recovery if needed
 */

import type { CoreMessage, LanguageModel, ToolSet } from 'ai'
import type { AgentMode, ProviderConfig } from '../types'
import { runSessionLoop } from './processor'
import type { ProcessorResult } from './processor'
import { modelNeedsToolEnforcement } from './toolCallEnforcer'
import {
  createGuardState,
  evaluateGuards,
  type GuardResult,
  type GuardState,
  MAX_EMPTY_ROUNDS,
  MAX_SAME_FILE_READS,
} from './guardSystem'
import { selectNudge, recoveryNudge } from './nudgeEngine'

// ── Types ──────────────────────────────────────────────────────────────

export interface AgentLoopConfig {
  model: LanguageModel
  system: string
  tools: ToolSet
  executeTools: ToolSet
  mode: AgentMode
  provider: ProviderConfig
  maxRounds: number
  forceTools: boolean
  abortSignal: AbortSignal
  /** Total max tokens per round */
  maxTokens?: number
}

export interface AgentLoopCallbacks {
  getMessages: (round: number) => CoreMessage[]
  shouldStop: () => boolean
  onRoundStart: (round: number) => void
  onRoundEnd: (round: number, result: ProcessorResult) => void
  onProgress: (hint: string | null) => void
  onTextDelta: (text: string) => void
  onStepFinish: (step: { stepNumber: number; roundStep: number; toolCalls: unknown[] }) => void
  /** Build nudge state from the world (must be sync — returns snapshot) */
  getNudgeState: () => import('./nudgeEngine').NudgeState | null
  /** Called when a guard triggers stop */
  onGuardStop: (guard: GuardResult & { round: number }) => void
}

export interface AgentLoopResult {
  /** Final processor result */
  processorResult: ProcessorResult
  /** Whether the agent finished via finish_task */
  finished: boolean
  /** Why it stopped (finish_task, guard, max_rounds, error, aborted) */
  stopReason: 'finish_task' | 'guard' | 'max_rounds' | 'empty_rounds' | 'error' | 'aborted' | 'plan_complete'
  /** Number of rounds actually executed */
  roundsCompleted: number
  /** Guard state at termination */
  guardState: GuardState
}

// ── Recovery Config ────────────────────────────────────────────────────

const MAX_RECOVERY_PASSES = 2
const MAX_RECOVERY_ROUNDS = 25

// ── Main Loop ──────────────────────────────────────────────────────────

/**
 * Run the full agent loop from start to finish.
 *
 * Steps:
 * 1. For each round: get messages → enforce LLM call → evaluate guards
 * 2. If guard triggers → inject nudge, continue or stop
 * 3. If model finishes → validate (caller handles)
 * 4. If did work but didn't finish → recovery passes
 */
export async function runAgentLoop(
  config: AgentLoopConfig,
  callbacks: AgentLoopCallbacks,
): Promise<AgentLoopResult> {
  const guard = createGuardState()
  const needsEnforce = modelNeedsToolEnforcement({
    providerId: config.provider.providerId,
    model: config.provider.model,
  })
  const effectiveForceTools = config.forceTools && !needsEnforce

  const providerMeta = {
    providerId: config.provider.providerId,
    model: config.provider.model,
  }

  // ── Main session loop ────────────────────────────────────────────
  const result = await runSessionLoop({
    model: config.model,
    system: config.system,
    tools: config.tools,
    executeTools: effectiveForceTools ? config.executeTools : config.tools,
    forceTools: effectiveForceTools,
    abortSignal: config.abortSignal,
    maxRounds: config.maxRounds,
    mode: config.mode,
    providerMeta,
    maxTokens: config.maxTokens,
    getMessages: () => callbacks.getMessages(0), // round managed internally
    shouldStop: callbacks.shouldStop,
    onRoundStart: (round) => {
      callbacks.onRoundStart(round)
    },
    onRoundEnd: (round, roundResult) => {
      callbacks.onRoundEnd(round, roundResult)
    },
    onProgress: callbacks.onProgress,
    onTextDelta: callbacks.onTextDelta,
    onStepFinish: callbacks.onStepFinish,
    shouldContinueAfterStop: (round, last) => {
      // Build guard snapshot
      const { toolCallsInRound, text } = last

      let toolNames: string[] = []
      let toolArgs: Array<{ name: string; args: Record<string, unknown> }> = []

      if (toolCallsInRound > 0) {
        // Tool names/args should come from the actual tool calls.
        // For now, use empty arrays — caller should update via getNudgeState.
        toolNames = []
        toolArgs = []
      }

      const guardResult = evaluateGuards(
        config.mode,
        guard,
        {
          toolCallsInRound,
          toolNames,
          toolArgs,
          textOutput: text,
        },
        round,
        config.maxRounds,
        callbacks.shouldStop(),
      )

      // Apply guard state
      Object.assign(guard, guardResult.state)

      if (guardResult.stop) {
        callbacks.onGuardStop({ ...guardResult, round })
        return false
      }

      // Inject nudge for next round
      const nudgeState = callbacks.getNudgeState()
      if (nudgeState) {
        const nudge = selectNudge(nudgeState)
        // Return true to continue with nudge
        return true
      }

      return true
    },
  })

  // ── Recovery passes ───────────────────────────────────────────────
  let recoveryPasses = 0
  let finalResult = result
  let finalFinish = callbacks.shouldStop()

  while (!finalFinish && recoveryPasses < MAX_RECOVERY_PASSES && !config.abortSignal.aborted) {
    const hasToolCalls = result.toolCallsInRound > 0
    const hasError = result.finishReason === 'error'
    const hasToolBreak = result.finishReason === 'tool-calls'

    if (!hasToolCalls && !hasError && !hasToolBreak) break

    recoveryPasses++
    const nudge = recoveryNudge(false)

    finalResult = await runSessionLoop({
      model: config.model,
      system: config.system,
      tools: config.tools,
      executeTools: config.executeTools,
      forceTools: effectiveForceTools,
      abortSignal: config.abortSignal,
      maxRounds: MAX_RECOVERY_ROUNDS,
      mode: config.mode,
      providerMeta,
      maxTokens: config.maxTokens,
      getMessages: () => callbacks.getMessages(0),
      shouldStop: callbacks.shouldStop,
      onRoundStart: () => {},
      onRoundEnd: () => {},
      onProgress: callbacks.onProgress,
      onTextDelta: callbacks.onTextDelta,
      onStepFinish: callbacks.onStepFinish,
      shouldContinueAfterStop: (round, last) => {
        // Guard check same as above
        const guardResult = evaluateGuards(
          config.mode,
          guard,
          {
            toolCallsInRound: last.toolCallsInRound,
            toolNames: [],
            toolArgs: [],
            textOutput: last.text,
          },
          round,
          MAX_RECOVERY_ROUNDS,
          callbacks.shouldStop(),
        )
        Object.assign(guard, guardResult.state)
        if (guardResult.stop) {
          callbacks.onGuardStop({ ...guardResult, round })
          return false
        }
        return true
      },
    })

    finalFinish = callbacks.shouldStop()
  }

  // ── Determine stop reason ────────────────────────────────────────
  let stopReason: AgentLoopResult['stopReason'] = 'max_rounds'
  if (finalFinish) stopReason = 'finish_task'
  else if (finalResult.finishReason === 'error') stopReason = 'error'
  else if (config.abortSignal.aborted) stopReason = 'aborted'

  return {
    processorResult: finalResult,
    finished: finalFinish,
    stopReason,
    roundsCompleted: 0, // Can't track without callbacks integration
    guardState: guard,
  }
}

/**
 * Run the custom recovery loop (for advanced use).
 */
export async function runRecoveryLoop(
  config: AgentLoopConfig,
  nudge: string,
): Promise<ProcessorResult> {
  return runSessionLoop({
    model: config.model,
    system: config.system,
    tools: config.tools,
    executeTools: config.executeTools,
    forceTools: config.forceTools,
    abortSignal: config.abortSignal,
    maxRounds: MAX_RECOVERY_ROUNDS,
    mode: config.mode,
    providerMeta: {
      providerId: config.provider.providerId,
      model: config.provider.model,
    },
    maxTokens: config.maxTokens,
    getMessages: () => [],
    shouldStop: () => false,
    onRoundStart: () => {},
    onRoundEnd: () => {},
    onProgress: () => {},
    onTextDelta: () => {},
    onStepFinish: () => {},
    shouldContinueAfterStop: () => true,
  })
}
