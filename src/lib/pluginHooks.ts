/**
 * Plugin hook system — preTool/postTool/prePrompt/postPrompt.
 *
 * Mirrors opencode-dev's plugin/index.ts + plugin/processor.ts.
 * Плагины регистрируют обработчики, которые вызываются в ключевых точках
 * agent loop и tool execution.
 *
 * Все обработчики асинхронные, могут модифицировать входные/выходные данные.
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ToolCallInput {
  toolName: string
  args: Record<string, unknown>
}

export interface ToolCallResult {
  observation: string
  blocked?: boolean
}

export interface PrePromptInput {
  systemPrompt: string
  messages: Array<{ role: string; content?: string }>
  mode: string
}

export interface PostPromptInput {
  systemPrompt: string
  messages: Array<{ role: string; content?: string }>
  response: string
  mode: string
}

export interface PluginHooks {
  /** Вызывается ДО выполнения инструмента. Может заблокировать или изменить args. */
  preTool?: (input: ToolCallInput) => Promise<ToolCallInput | null>
  /** Вызывается ПОСЛЕ выполнения инструмента. Может изменить результат. */
  postTool?: (input: ToolCallInput, result: ToolCallResult) => Promise<ToolCallResult>
  /** Вызывается ПЕРЕД отправкой промпта модели. */
  prePrompt?: (input: PrePromptInput) => Promise<PrePromptInput>
  /** Вызывается ПОСЛЕ получения ответа модели. */
  postPrompt?: (input: PostPromptInput) => Promise<PostPromptInput>
}

export interface Plugin {
  name: string
  hooks: PluginHooks
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

const plugins: Plugin[] = []

export function registerPlugin(plugin: Plugin): void {
  const existing = plugins.findIndex((p) => p.name === plugin.name)
  if (existing >= 0) {
    plugins[existing] = plugin
    return
  }
  plugins.push(plugin)
}

export function unregisterPlugin(name: string): void {
  const idx = plugins.findIndex((p) => p.name === name)
  if (idx >= 0) plugins.splice(idx, 1)
}

export function getPlugins(): Plugin[] {
  return [...plugins]
}

export function clearPlugins(): void {
  plugins.length = 0
}

// ---------------------------------------------------------------------------
// Hook runners (chain-of-responsibility)
// ---------------------------------------------------------------------------

export async function runPreToolHooks(
  input: ToolCallInput,
): Promise<{ input: ToolCallInput; blocked: boolean }> {
  let current = input
  for (const p of plugins) {
    if (p.hooks.preTool) {
      const result = await p.hooks.preTool(current)
      if (result === null) {
        return { input: current, blocked: true }
      }
      current = result
    }
  }
  return { input: current, blocked: false }
}

export async function runPostToolHooks(
  input: ToolCallInput,
  result: ToolCallResult,
): Promise<ToolCallResult> {
  let current = result
  for (const p of plugins) {
    if (p.hooks.postTool) {
      current = await p.hooks.postTool(input, current)
    }
  }
  return current
}

export async function runPrePromptHooks(
  input: PrePromptInput,
): Promise<PrePromptInput> {
  let current = input
  for (const p of plugins) {
    if (p.hooks.prePrompt) {
      current = await p.hooks.prePrompt(current)
    }
  }
  return current
}

export async function runPostPromptHooks(
  input: PostPromptInput,
): Promise<PostPromptInput> {
  let current = input
  for (const p of plugins) {
    if (p.hooks.postPrompt) {
      current = await p.hooks.postPrompt(current)
    }
  }
  return current
}
