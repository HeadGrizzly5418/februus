/**
 * Orchestrator state machine.
 *
 * Requirements 5.1, 5.2, 5.3, 5.4, 5.7, 5.10, 5.11, 5.12
 *
 * Pipeline:
 *   Classify → simple → CodeSingle (one Coder call, return its result)
 *           → complex → Plan → Dispatch → Coder×N → Reviewer
 *
 * Single-model bypass (Req 5.12): if `singleModel === true` we skip all roles
 * and stream the active provider directly through the standard chat path.
 *
 * Emits PipelineState updates via a callback so the UI (PipelineView, store)
 * can subscribe.
 */

import type { ChatMessage, ProviderConfig } from '../../types'
import type {
  Plan,
  PipelineState,
  PipelineRoleState,
  Role,
  Subtask,
} from '../../types/orchestrator'
import type { OrchestratorSettings, RoleBinding } from '../../types/settings'
import { streamChat } from '../../providers'
import {
  CLASSIFIER_SYSTEM_PROMPT,
  parseClassifierResponse,
  type ClassifierResult,
} from './roles/classifier'
import { PLANNER_SYSTEM_PROMPT, parsePlannerResponse, PlannerRefusalError } from './roles/planner'
import { buildCoderSystemPrompt, parseCoderResponse, type CoderFileEdit } from './roles/coder'
import { dispatch, type SubtaskResult } from './dispatcher'
import { classifyError } from '../errors'

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface OrchestratorContext {
  /** All configured providers (for role/language routing). */
  providers: ProviderConfig[]
  /** Active provider for single-model bypass. */
  activeProvider: ProviderConfig
  /** Orchestrator settings: roles, parallelism, language routes. */
  settings: OrchestratorSettings
  /** Callback to read file content for Coder context. Returns null if missing. */
  readFile: (path: string) => Promise<string | null>
}

export interface OrchestratorRunResult {
  classification: ClassifierResult
  /** Plan if pipeline went complex, else null. */
  plan: Plan | null
  /** Files produced by Coder for each subtask. */
  edits: { subtaskId: string; files: CoderFileEdit[] }[]
  /** Final assembled answer (text), if singleModel bypass was used. */
  bypassAnswer: string | null
  /** Final pipeline state snapshot. */
  pipeline: PipelineState
}

export interface OrchestratorEvents {
  onPipelineUpdate?: (p: PipelineState) => void
  onError?: (msg: string) => void
}

/**
 * Run the orchestrator for a single user request.
 */
export async function runOrchestrator(
  userPrompt: string,
  ctx: OrchestratorContext,
  events: OrchestratorEvents,
  signal: AbortSignal,
): Promise<OrchestratorRunResult> {
  const pipelineId = `p-${Date.now()}-${Math.floor(Math.random() * 1e6)}`
  const pipeline: PipelineState = {
    pipelineId,
    roles: [],
    totalTokensIn: 0,
    totalTokensOut: 0,
  }

  const emit = () => events.onPipelineUpdate?.({ ...pipeline, roles: [...pipeline.roles] })

  // ── Single-model bypass (Req 5.12, 10.3) ──
  if (ctx.settings.singleModel || ctx.providers.length <= 1) {
    return await runSingleModelBypass(userPrompt, ctx, pipeline, emit, signal)
  }

  // ── Complex pipeline ──

  // 1. Classifier
  pushRole(pipeline, 'classifier', 'running', getRoleProvider(ctx, 'classifier'))
  emit()
  let classification: ClassifierResult = 'complex'
  try {
    const cls = await streamRole(
      userPrompt,
      CLASSIFIER_SYSTEM_PROMPT,
      getRoleProvider(ctx, 'classifier'),
      signal,
    )
    classification = parseClassifierResponse(cls)
    setRoleStatus(pipeline, 'classifier', 'done')
  } catch (e: any) {
    setRoleStatus(pipeline, 'classifier', 'failed', e?.message)
    emit()
    events.onError?.(e?.message ?? 'classifier failed')
    return finishResult(pipeline, classification, null, [], null)
  }
  emit()

  if (classification === 'simple') {
    // Single Coder call without planning.
    return await runSimpleCoder(userPrompt, ctx, pipeline, emit, signal)
  }

  // 2. Planner
  pushRole(pipeline, 'planner', 'running', getRoleProvider(ctx, 'planner'))
  emit()
  let plan: Plan
  try {
    const plnRaw = await streamRole(
      userPrompt,
      PLANNER_SYSTEM_PROMPT,
      getRoleProvider(ctx, 'planner'),
      signal,
    )
    plan = parsePlannerResponse(plnRaw)
    setRoleStatus(pipeline, 'planner', 'done')
  } catch (e: any) {
    setRoleStatus(pipeline, 'planner', 'failed', e?.message)
    emit()
    // Refusal — content-policy провайдера отказал; даём чёткое
    // сообщение вместо «Unexpected token I».
    if (e instanceof PlannerRefusalError) {
      events.onError?.(
        '⚠️ Планировщик отказался составить план (политика провайдера). ' +
          'Попробуй переформулировать задачу мягче или сменить модель планировщика ' +
          '(Settings → Дополнительно → Оркестратор).',
      )
    } else {
      // Если ошибка — это HTTP-ошибка провайдера, классифицируем её
      // и показываем понятное сообщение вместо raw `OpenAI 404: ...`.
      const cls = classifyError(e)
      if (cls === 'model_not_found') {
        events.onError?.(
          '⚠️ Модель планировщика недоступна.\n\n' +
            `Скорее всего на OpenRouter сейчас нет endpoints для модели «${getRoleProvider(ctx, 'planner').model}» ` +
            '(особенно частая ситуация с :free вариантами). ' +
            'Settings (Ctrl+,) → Оркестратор → выбери другую модель планировщика, ' +
            'например claude-3.5-sonnet или gpt-4o-mini.',
        )
      } else if (cls === 'auth') {
        events.onError?.('⚠️ Планировщик: ошибка авторизации. Проверь API-ключ.')
      } else if (cls === 'rate_limit') {
        events.onError?.('⚠️ Планировщик: rate-limit превышен. Подожди или смени модель.')
      } else {
        events.onError?.(`Planner failed: ${e?.message ?? 'unknown'}`)
      }
    }
    return finishResult(pipeline, classification, null, [], null)
  }
  emit()

  // 3. Dispatch coders — each subtask returns CoderFileEdit[].
  const coderProvider = getRoleProvider(ctx, 'coder')
  pushRole(pipeline, 'coder', 'running', coderProvider)
  emit()
  const coderResults: SubtaskResult<CoderFileEdit[]>[] = await dispatch(
    plan,
    Math.max(1, ctx.settings.parallelism),
    async (s: Subtask) => {
      const provider = pickCoderProvider(ctx, s.language)
      const fileContents = new Map<string, string>()
      for (const f of s.files) {
        const c = await ctx.readFile(f)
        if (c !== null) fileContents.set(f, c)
      }
      const sys = buildCoderSystemPrompt(s, fileContents)
      const raw = await streamRole(
        `Implement subtask: ${s.title}`,
        sys,
        provider,
        signal,
      )
      const edits = parseCoderResponse(raw, s.files)
      if (edits.length === 0) {
        // Fallback: model returned plain text without proper code blocks.
        // Surface a clearer error including a snippet of the raw response,
        // so the UI can show what the model actually produced.
        const snippet = raw.trim().slice(0, 200).replace(/\s+/g, ' ')
        throw new Error(
          `Coder returned no recognizable code blocks. Snippet: "${snippet}${raw.length > 200 ? '…' : ''}"`,
        )
      }
      return edits
    },
    {},
    signal,
  )
  const anyCoderFailed = coderResults.some((r) => r.status === 'failed')
  setRoleStatus(pipeline, 'coder', anyCoderFailed ? 'failed' : 'done')
  emit()

  return finishResult(
    pipeline,
    classification,
    plan,
    coderResults.map((r) => ({ subtaskId: r.subtaskId, files: r.result ?? [] })),
    null,
  )
}

// ---------------------------------------------------------------------------
// Branch helpers
// ---------------------------------------------------------------------------

async function runSingleModelBypass(
  userPrompt: string,
  ctx: OrchestratorContext,
  pipeline: PipelineState,
  emit: () => void,
  signal: AbortSignal,
): Promise<OrchestratorRunResult> {
  pushRole(pipeline, 'coder', 'running', ctx.activeProvider)
  emit()
  let answer = ''
  await streamChat(
    ctx.activeProvider,
    [{ id: 'u', role: 'user', content: userPrompt, createdAt: Date.now() }] as ChatMessage[],
    {
      onDelta: (t) => {
        answer += t
      },
      onDone: () => {},
      onError: () => {},
      signal,
    },
  )
  setRoleStatus(pipeline, 'coder', 'done')
  emit()
  return finishResult(pipeline, 'simple', null, [], answer)
}

async function runSimpleCoder(
  userPrompt: string,
  ctx: OrchestratorContext,
  pipeline: PipelineState,
  emit: () => void,
  signal: AbortSignal,
): Promise<OrchestratorRunResult> {
  const coderProvider = getRoleProvider(ctx, 'coder')
  pushRole(pipeline, 'coder', 'running', coderProvider)
  emit()
  let answer = ''
  try {
    answer = await streamRole(
      userPrompt,
      'You are a concise code assistant. Return a complete answer in plain text.',
      coderProvider,
      signal,
    )
    setRoleStatus(pipeline, 'coder', 'done')
  } catch (e: any) {
    setRoleStatus(pipeline, 'coder', 'failed', e?.message)
  }
  emit()
  return finishResult(pipeline, 'simple', null, [], answer)
}

// ---------------------------------------------------------------------------
// Role provider resolution
// ---------------------------------------------------------------------------

function getRoleProvider(ctx: OrchestratorContext, role: Role): ProviderConfig {
  return resolveBinding(ctx, ctx.settings.roles[role]) ?? ctx.activeProvider
}

function pickCoderProvider(ctx: OrchestratorContext, language: string): ProviderConfig {
  const lang = language.toLowerCase()
  const route = ctx.settings.languageRoutes[lang]
  if (route) {
    const found = resolveBinding(ctx, route)
    if (found) return found
  }
  return getRoleProvider(ctx, 'coder')
}

function resolveBinding(
  ctx: OrchestratorContext,
  binding: RoleBinding | undefined,
): ProviderConfig | null {
  if (!binding?.providerConfigId || !binding?.model) return null
  const found = ctx.providers.find((p) => p.id === binding.providerConfigId)
  if (!found) return null
  // Override the model if specified.
  return { ...found, model: binding.model }
}

// ---------------------------------------------------------------------------
// Streaming helper
// ---------------------------------------------------------------------------

async function streamRole(
  userMessage: string,
  systemPrompt: string,
  provider: ProviderConfig,
  signal: AbortSignal,
): Promise<string> {
  let acc = ''
  let streamErr: Error | null = null
  await streamChat(
    provider,
    [
      { id: 's', role: 'system', content: systemPrompt, createdAt: Date.now() },
      { id: 'u', role: 'user', content: userMessage, createdAt: Date.now() },
    ] as ChatMessage[],
    {
      onDelta: (t) => {
        acc += t
      },
      onDone: () => {},
      onError: (e) => {
        streamErr = e
      },
      signal,
    },
  )
  if (streamErr) throw streamErr
  return acc
}

// ---------------------------------------------------------------------------
// Pipeline state mutators
// ---------------------------------------------------------------------------

function pushRole(p: PipelineState, role: Role, status: PipelineRoleState['status'], provider: ProviderConfig) {
  p.roles.push({
    role,
    status,
    model: provider.model,
  })
}

function setRoleStatus(p: PipelineState, role: Role, status: PipelineRoleState['status'], error?: string) {
  for (let i = p.roles.length - 1; i >= 0; i--) {
    if (p.roles[i].role === role) {
      p.roles[i].status = status
      if (error) p.roles[i].error = error.slice(0, 200)
      return
    }
  }
}

function finishResult(
  pipeline: PipelineState,
  classification: ClassifierResult,
  plan: Plan | null,
  edits: { subtaskId: string; files: CoderFileEdit[] }[],
  bypassAnswer: string | null,
): OrchestratorRunResult {
  return { classification, plan, edits, bypassAnswer, pipeline }
}
