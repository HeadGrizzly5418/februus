/**
 * ToolCallEnforcer — retry loop for models that avoid tool calls.
 *
 * Models like DeepSeek v4/r1/reasoner reject `toolChoice:'required'` (API 400),
 * so we must use `toolChoice:'auto'`. But with 'auto', these models often output
 * prose text instead of calling tools — especially in Build/Pentest modes.
 *
 * This module wraps a single LLM round with a retry loop:
 *   1. Call LLM with strong tool instruction in system prompt
 *   2. If model used tools → success, return result
 *   3. If model returned text only → inject escalating nudge, retry
 *   4. After MAX_RETRIES → pass through to outer loop (rescue will try)
 */

import type { CoreMessage, LanguageModel, ToolSet } from 'ai'
import type { AgentMode, ProviderConfig } from '../types'
import { resolveForceTools } from '../lib/agent/localLean'
import type { ProcessorResult } from './processor'
import { runSessionProcessor } from './processor'

const MAX_TOOL_RETRIES = 3

const TOOL_RETRY_NUDGES = [
  // First retry — firm but polite
  'Ты НЕ вызвал ни одного инструмента в этом раунде. ' +
    'В Build-режиме это НЕДОПУСТИМО. ' +
    'Следующим шагом ОБЯЗАТЕЛЬНО вызови write_file, str_replace, run_command или finish_task. ' +
    'НЕ пиши текст — вызывай инструмент.',

  // Second retry — stern
  'ТЫ НЕ ВЫЗВАЛ ИНСТРУМЕНТ. Это Build-режим без болтовни. ' +
    'Твой единственный вариант: вызвать write_file, str_replace, run_command или finish_task. ' +
    'НЕ пиши "Я создам...", НЕ объясняй что будешь делать. ПРЯМО СЕЙЧАС вызови инструмент.',

  // Third retry — ultimatum
  'ПОСЛЕДНЕЕ ПРЕДУПРЕЖДЕНИЕ: вызови инструмент НЕМЕДЛЕННО. ' +
    'Никакого текста. Только tool_call: write_file, str_replace, run_command или finish_task. ' +
    'Если опять будет текст без инструмента — задача провалится.',
]

export interface EnforcerInput {
  model: LanguageModel
  system: string
  messages: CoreMessage[]
  tools: ToolSet
  executeSet: ToolSet
  mode: AgentMode
  maxTokens: number
  abortSignal: AbortSignal
  providerMeta: { providerId: string; model: string }
  onStepFinish?: (step: { stepNumber: number; roundStep: number; toolCalls: unknown[] }) => void
  onTextDelta?: (text: string) => void
  onProgress?: (hint: string | null) => void
}

/**
 * Whether the model needs tool calling enforcement.
 * Models that reject toolChoice:'required' are the primary target,
 * but ANY model in Build/Pentest mode that outputs text without tools
 * gets the enforcement treatment.
 */
export function modelNeedsToolEnforcement(providerMeta: {
  providerId: string
  model: string
}): boolean {
  const provider = {
    id: 'enforcer',
    providerId: providerMeta.providerId,
    name: providerMeta.model,
    model: providerMeta.model,
    enabled: true,
  } as ProviderConfig

  return resolveForceTools({
    casualChat: false,
    provider,
    userText: '',
    runtimeFixTask: false,
    pentestLabRun: false,
  }) === false
}

/**
 * Run a single processor round with tool enforcement retries.
 *
 * If the model avoids tool calls (returns text only), we inject escalating
 * nudge messages and retry within the same round. The outer loop sees this
 * as a single round — retries are transparent.
 */
export async function runEnforcedRound(input: EnforcerInput): Promise<ProcessorResult> {
  const needsEnforce = modelNeedsToolEnforcement(input.providerMeta) &&
    (input.mode === 'build' || input.mode === 'pentest')

  const callbacks = {
    onStepFinish: input.onStepFinish,
    onTextDelta: input.onTextDelta,
    onProgress: input.onProgress,
  }

  // First attempt
  let result = await runSessionProcessor({
    model: input.model,
    system: input.system,
    messages: input.messages,
    tools: input.tools,
    executeTools: input.executeSet,
    forceTools: !needsEnforce, // true for models that can handle it
    abortSignal: input.abortSignal,
    maxTokens: input.maxTokens,
    providerMeta: input.providerMeta,
    ...callbacks,
  })

  // If model used tools or we don't care about enforcement — done
  if (!needsEnforce || result.toolCallsInRound > 0 || !result.text.trim()) {
    return result
  }

  // Retry loop: inject nudge, retry
  for (let retry = 0; retry < MAX_TOOL_RETRIES; retry++) {
    const nudge: CoreMessage = {
      role: 'user',
      content: TOOL_RETRY_NUDGES[retry],
    }

    const retryMessages = [...input.messages, nudge]

    result = await runSessionProcessor({
      model: input.model,
      system: input.system + '\n\nТЫ МОЖЕШЬ вызывать инструменты. Вызывай их.',
      messages: retryMessages,
      tools: input.tools,
      executeTools: input.executeSet,
      forceTools: false, // still auto — 'required' would 400
      abortSignal: input.abortSignal,
      maxTokens: input.maxTokens,
      providerMeta: input.providerMeta,
      ...callbacks,
    })

    if (result.toolCallsInRound > 0) {
      return result
    }
  }

  // All retries exhausted — return last result (outer loop will handle)
  return result
}
