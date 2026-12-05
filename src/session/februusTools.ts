import { jsonSchema, tool, type ToolSet } from 'ai'
import type { AgentMode, AgentStep, ProviderConfig } from '../types'
import { executeTool, type ToolContext } from '../agentTools'
import { TOOL_SCHEMAS, toolsForOpenAI, toolIsBuildOnly } from '../toolCalling'
import { LOCAL_TOOL_DESCRIPTIONS } from '../lib/agent/localAgentProtocol'
import { nativeToLegacyToolCall } from './toolBridge'
import { formatToolHint } from './agentProgress'
import { auditAgentEvent } from '../lib/agent/agentAudit'
import { transformToolSchema } from './providerTransform'
import { runFinishTaskPhase } from './finishTaskPhase'
import { appendPlainToolTurn, appendToolTurn } from './toolTurn'
import { scheduleProjectTreeRefresh } from '../lib/projectTreeRefresh'
import { useStore } from '../store'
import { flattenTreePaths } from '../codeBlocks'

export interface ToolSessionState {
  finished: boolean
  finishSummary: string
}

export interface FebruusToolsOptions {
  ctx: ToolContext
  conversationId: string
  mode: AgentMode
  provider: ProviderConfig
  userTask: string
  signal: AbortSignal
  state: ToolSessionState
  changedFiles: Set<string>
  toolsUsed: string[]
  /** Build: casual chat — text-only, no tool calls */
  casualChat?: boolean
  /** Локальная модель: только allowlist (5–7 tools) */
  toolAllowlist?: Set<string>
  /** Короткие описания tools для Ollama */
  localToolDescriptions?: boolean
  /** Gemma 4: plain user/assistant history (Ollama ignores role=tool without tools API). */
  toolHistoryFormat?: 'openai' | 'plain'
  getStepInRound?: () => number
  onProgress?: (hint: string) => void
}

function trackStepPath(changedFiles: Set<string>, step?: AgentStep): void {
  if (!step) return
  if (step.kind === 'create' || step.kind === 'edit' || step.kind === 'delete') {
    if (step.path) {
      changedFiles.add(step.path)
      // Progression: notify about file creation
      void import('../lib/progression/progressionStore').then(({ checkQuestCompletion }) => {
        checkQuestCompletion({ kind: 'file-created' })
      })
    }
  }
}

async function applyWriteStep(
  conversationId: string,
  toolMsgId: string,
  ctx: ToolContext,
  signal: AbortSignal,
): Promise<boolean> {
  const conv = useStore.getState().findConversationById(conversationId)
  const m = conv?.messages.find((x) => x.id === toolMsgId)
  if (!m?.step) return false
  const step = m.step

  if (signal.aborted) return false

  function protectAndResolvePath(relPath: string, kind: string): { abs: string; rel: string } | { error: string } {
    if (!ctx.projectRoot) {
      return { error: `[${kind}] ОШИБКА: проект не открыт. Сначала откройте папку проекта в проводнике слева.` }
    }

    // Normalize separators, strip leading ./ and leading slashes.
    let rel = relPath.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '')

    const normRoot = ctx.projectRoot.replace(/\\/g, '/').replace(/\/+$/, '')
    // If caller passed an absolute path, only allow it when it's under projectRoot.
    if (/^[a-zA-Z]:\//.test(rel) || rel.startsWith('/')) {
      const normAbs = rel.replace(/\\/g, '/')
      if (!normAbs.toLowerCase().startsWith((normRoot + '/').toLowerCase())) {
        return {
          error:
            `[${kind}] ОШИБКА: абсолютный путь вне проекта запрещён: "${relPath}". ` +
            `Используйте относительный путь от корня проекта (например "src/index.ts").`,
        }
      }
      rel = normAbs.slice(normRoot.length + 1)
    }

    // Prevent path traversal.
    if (/(?:^|\/)\.\.(?:\/|$)/.test(rel)) {
      return { error: `[${kind}] ОШИБКА: путь содержит ".." и запрещён: "${relPath}".` }
    }

    // Protect Februus repo itself from being clobbered when the opened project IS Februus.
    const flat = flattenTreePaths(ctx.tree)
    const normFlat = flat.map((p) => p.replace(/\\/g, '/').toLowerCase())
    const isFebruusRepo =
      normFlat.some((p) => p.endsWith('src/agenttools.ts')) &&
      normFlat.some((p) => p.endsWith('electron/lib/tamperguard.ts'))
    if (isFebruusRepo) {
      const protectedRel = rel.toLowerCase()
      const PROTECTED = new Set([
        'package.json',
        'package-lock.json',
        'vite.config.ts',
        'vitest.config.ts',
        'tsconfig.json',
        'tsconfig.node.json',
        'tailwind.config.cjs',
        'postcss.config.cjs',
        'index.html',
        'electron/main.ts',
        'electron/preload.ts',
      ])
      if (PROTECTED.has(protectedRel)) {
        return {
          error:
            `[${kind}] ЗАПРЕЩЕНО: "${relPath}" — это файл самого приложения Februus. ` +
            `Новый проект создавайте в отдельной подпапке (например "telegram-clone/${rel}").`,
        }
      }
    }

    const abs = `${normRoot.replace(/\//g, '\\')}\\${rel.replace(/\//g, '\\')}`
    return { abs, rel }
  }

  if (step.kind === 'create') {
    const r = protectAndResolvePath(step.path, 'write_file')
    if ('error' in r) {
      useStore.getState().updateMessage(conversationId, toolMsgId, {
        step: { ...step, status: 'error', error: r.error },
      })
      return false
    }
    const res = await window.februus.writeFile(r.abs, step.content)
    if (res.ok) {
      useStore.getState().updateMessage(conversationId, toolMsgId, {
        step: { ...step, status: 'accepted' },
      })
      scheduleProjectTreeRefresh()
      return true
    }
    useStore.getState().updateMessage(conversationId, toolMsgId, {
      step: { ...step, status: 'error', error: res.error },
    })
    return false
  }

  if (step.kind === 'edit') {
    const r = protectAndResolvePath(step.path, 'write_file')
    if ('error' in r) {
      useStore.getState().updateMessage(conversationId, toolMsgId, {
        step: { ...step, status: 'error', error: r.error },
      })
      return false
    }
    const res = await window.februus.writeFile(r.abs, step.after)
    if (res.ok) {
      useStore.getState().updateMessage(conversationId, toolMsgId, {
        step: { ...step, status: 'accepted' },
      })
      useStore.setState((s) => ({
        openTabs: s.openTabs.map((t) =>
          t.path === r.abs
            ? { ...t, content: step.after, originalContent: step.after, dirty: false }
            : t,
        ),
      }))
      scheduleProjectTreeRefresh()
      return true
    }
    useStore.getState().updateMessage(conversationId, toolMsgId, {
      step: { ...step, status: 'error', error: res.error },
    })
    return false
  }

  if (step.kind === 'delete') {
    const r = protectAndResolvePath(step.path, 'delete_path')
    if ('error' in r) {
      useStore.getState().updateMessage(conversationId, toolMsgId, {
        step: { ...step, status: 'error', error: r.error },
      })
      return false
    }
    const res = await window.februus.deleteFile(r.abs)
    if (res.ok) {
      useStore.getState().updateMessage(conversationId, toolMsgId, {
        step: { ...step, status: 'accepted' },
      })
      scheduleProjectTreeRefresh()
      return true
    }
    return false
  }

  return true
}

function recordToolTurn(
  opts: FebruusToolsOptions,
  toolCallId: string,
  name: string,
  args: Record<string, unknown>,
  observation: string,
  step?: AgentStep,
): string {
  if (opts.toolHistoryFormat === 'plain') {
    return appendPlainToolTurn(opts.conversationId, opts.mode, name, observation, step)
  }
  return appendToolTurn(
    opts.conversationId,
    opts.mode,
    toolCallId,
    name,
    args,
    observation,
    step,
  )
}

export function buildFebruusToolSet(opts: FebruusToolsOptions): ToolSet {
  if (opts.casualChat) {
    return {}
  }
  const allowlist = opts.toolAllowlist
  const supported = allowlist
    ? allowlist
    : new Set([
        'list_files',
        'find_files',
        'read_file',
        'search_workspace',
        'find_symbol',
        'graph_query',
        'write_file',
        'str_replace',
        'delete_path',
        'run_command',
        'finish_task',
        'open_url',
        'memory_save',
        'memory_recall',
        'skill_list',
      ])

  const schemas = toolsForOpenAI(opts.provider.model) as Array<{
    type: 'function'
    function: { name: string; description: string; parameters: Record<string, unknown> }
  }>

  const byName = new Map(TOOL_SCHEMAS.map((s) => [s.name, s]))
  const tools: ToolSet = {}

  for (const fn of schemas) {
    const name = fn.function.name
    const def = byName.get(name)
    if (!def) continue
    if (!supported.has(name)) continue
    // Plan mode is read-only: drop mutating (build-only) tools. Build mode
    // gets the full set. (Previously this used a registry whose ids didn't
    // match schema names, so EVERY tool was filtered out → empty tool set.)
    if (opts.mode === 'plan' && toolIsBuildOnly(name)) continue

    const description =
      opts.localToolDescriptions && LOCAL_TOOL_DESCRIPTIONS[name]
        ? LOCAL_TOOL_DESCRIPTIONS[name]
        : def.description

    tools[name] = tool({
      description,
      parameters: jsonSchema(
        transformToolSchema(opts.provider, def.parameters as unknown as Record<string, unknown>),
      ),
      execute: async (args, { toolCallId }) => {
        if (opts.signal.aborted) return 'Aborted'
        const startedAt = Date.now()
        void auditAgentEvent({
          phase: 'tool_start',
          conversationId: opts.conversationId,
          mode: opts.mode,
          providerId: opts.provider.providerId,
          model: opts.provider.model,
          tool: name,
          argsSummary: JSON.stringify(args).slice(0, 1500),
        })

        if (name === 'finish_task') {
          const summary = String((args as { summary?: string }).summary ?? 'Done')
          const toolParts: string[] = []
          let outcome
          try {
            outcome = await runFinishTaskPhase({
              mode: opts.mode,
              ctx: opts.ctx,
              summary,
              userTask: opts.userTask,
              changedFiles: opts.changedFiles,
              toolsUsed: opts.toolsUsed,
              conversationId: opts.conversationId,
              appendToolMessage: (content) => {
                toolParts.push(content)
              },
            })
          } catch (e: unknown) {
            const msg = e instanceof Error ? e.message : String(e)
            opts.state.finished = false
            recordToolTurn(
              opts,
              toolCallId,
              name,
              args as Record<string, unknown>,
              `[finish_task] Внутренняя ошибка: ${msg}`,
            )
            return `[finish_task] Внутренняя ошибка: ${msg}`
          }
          if (!outcome.proceed) {
            opts.state.finished = false
            const observation = toolParts.join('\n\n') || outcome.summary
            recordToolTurn(
              opts,
              toolCallId,
              name,
              args as Record<string, unknown>,
              observation,
            )
            return outcome.summary
          }
          opts.state.finished = true
          opts.state.finishSummary = outcome.summary
          const observation =
            toolParts.length > 0
              ? `${toolParts.join('\n\n')}\n\n[finish_task] ${outcome.summary}`
              : `[finish_task] ${outcome.summary}`
          recordToolTurn(
            opts,
            toolCallId,
            name,
            args as Record<string, unknown>,
            observation,
          )
          return outcome.summary
        }

        opts.onProgress?.(formatToolHint(name, opts.getStepInRound?.()))
        opts.toolsUsed.push(name)

        const legacy = nativeToLegacyToolCall(name, args as Record<string, unknown>)
        let execution
        try {
          execution = await executeTool(legacy, {
            ...opts.ctx,
            userTask: opts.userTask,
            changedFiles: opts.changedFiles,
            abortSignal: opts.signal,
          })
        } catch (e: unknown) {
          const err = e instanceof Error ? e.message : String(e)
          recordToolTurn(
            opts,
            toolCallId,
            name,
            args as Record<string, unknown>,
            `Error: ${err}`,
          )
          return `Error: ${err}`
        }
        void auditAgentEvent({
          phase: 'tool_end',
          conversationId: opts.conversationId,
          mode: opts.mode,
          providerId: opts.provider.providerId,
          model: opts.provider.model,
          tool: name,
          outcome: execution.observation.slice(0, 2000),
          durationMs: Date.now() - startedAt,
        })

        const toolMsgId = recordToolTurn(
          opts,
          toolCallId,
          name,
          args as Record<string, unknown>,
          execution.observation,
          execution.step,
        )

        trackStepPath(opts.changedFiles, execution.step)

        const autoApply =
          opts.mode === 'build' ||
          opts.mode === 'pentest' ||
          useStore.getState().autoConfirm.write
        if (execution.needsConfirmation && autoApply) {
          const ok = await applyWriteStep(opts.conversationId, toolMsgId, opts.ctx, opts.signal)
          if (ok) trackStepPath(opts.changedFiles, execution.step)
        }

        return execution.observation
      },
    })
  }

  return tools
}
