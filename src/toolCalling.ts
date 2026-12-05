/**
 * Native tool-calling protocol — Cursor/Kiro-style.
 *
 * Replaces the legacy XML-tag protocol. Models receive a JSON Schema for each
 * tool via the OpenAI `tools` parameter (Anthropic uses identical shape via
 * `tool_use` content blocks). When the model decides to call a tool, the
 * stream contains `tool_calls` deltas instead of free-form text. This is the
 * mechanism Cursor, Kiro, Continue.dev, Cline and Aider all use, and it's
 * massively more reliable than scraping XML out of plain text.
 *
 * Supported on:
 *  - OpenAI (gpt-4o, gpt-4-turbo, gpt-4o-mini, …)
 *  - Anthropic (claude-3.5-sonnet, claude-3.5-haiku, opus, …)
 *  - OpenRouter (most models route to backends that support tools)
 *  - Ollama (qwen2.5-coder, llama3.1, mistral with `--tools`)
 *
 * Models without native tool support fall back to the XML protocol via a
 * Native tool calls only. Legacy XML fallback removed — use AI SDK session loop.
 */

// ---------------------------------------------------------------------------
// Tool definitions — single source of truth for both prompt and runtime.
// ---------------------------------------------------------------------------

export interface ToolSchema {
  name: string
  description: string
  parameters: JSONSchema
  /** When true, this tool requires user confirmation before execution. */
  requiresConfirmation?: boolean
  /** When true, this tool is only available in build mode (not plan). */
  buildOnly?: boolean
}

interface JSONSchema {
  type: 'object'
  properties: Record<string, JSONProp>
  required?: string[]
  additionalProperties?: boolean
}

interface JSONProp {
  type: 'string' | 'number' | 'boolean' | 'array' | 'object'
  description?: string
  items?: JSONProp
  enum?: string[]
  properties?: Record<string, JSONProp>
  required?: string[]
}

/**
 * Tool definitions in the canonical JSON Schema form. Full set matching
 * Sharrowkin's TOOL_SCHEMAS + Februus-specific tools.
 *
 * Tool call protocol: model picks ONE tool → we execute it → real result
 * goes back → model picks next tool → ... until finish_task.
 */
export const TOOL_SCHEMAS: ToolSchema[] = [
  // ── Read-only tools ──────────────────────────────────────────────────
  {
    name: 'list_files',
    description:
      'List file paths in the workspace (up to 200). Shows top-level folders + project files. Skips .februus/node_modules/dist noise unless path targets them. Use path="output" to list a subfolder. For filename search use find_files.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Relative subdirectory to list (e.g. "output", "src", ".februus"). Empty = project root.',
        },
      },
    },
  },
  {
    name: 'find_files',
    description:
      'Find files by PATH or NAME: glob (*.py, output/*.json), regex (overlay\\.py|memory\\.py), or substring (client_dll). Use BEFORE read_file when you know a filename. Does NOT search inside file contents — use search_workspace for that.',
    parameters: {
      type: 'object',
      properties: {
        pattern: {
          type: 'string',
          description: 'Glob, regex, or substring to match against file paths.',
        },
        glob: {
          type: 'string',
          description: 'Optional extra filter (e.g. "*.json").',
        },
      },
      required: ['pattern'],
    },
  },
  {
    name: 'read_file',
    description:
      'Read the contents of a single file with line numbers. ALWAYS read a file before editing it with str_replace. Path is relative to project root.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description:
            'Relative path from the project root (e.g. "src/app.ts", "index.html"). Do NOT use absolute paths.',
        },
        max_lines: {
          type: 'number',
          description: 'Max lines to return (default 500).',
        },
      },
      required: ['path'],
    },
  },
  {
    name: 'search_workspace',
    description:
      'Search TEXT INSIDE file contents by regex (invalid regex falls back to literal). Returns up to 40 line matches. For filenames/paths use find_files. Optional glob filters files (e.g. "*.py").',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Regex pattern to match against each line of file content.',
        },
        glob: {
          type: 'string',
          description: 'Optional filename glob (e.g. "*.py", "src/**/*.ts").',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'find_symbol',
    description:
      'Find where a class/function/method is DEFINED by name (AST for Python, regex for TS/JS). Returns path:line kind name. Use for locating definitions — not list_files or search_workspace.',
    parameters: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Symbol name or regex to match against definitions.',
        },
      },
      required: ['name'],
    },
  },
  {
    name: 'graph_query',
    description:
      'Query the project knowledge graph (.understand-anything/knowledge-graph.json): architecture hubs, search nodes/symbols, list neighbors, explain a file/symbol (children + connections + layer), or find a dependency path. Best first step to understand «how X works». Read-only.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['overview', 'search', 'neighbors', 'path', 'explain'],
          description:
            'overview = top connected files; search = fuzzy match files/symbols; neighbors = links around a node; explain = deep dive (summary, internal symbols, connections, layer) — use for «how does X work»; path = shortest link chain.',
        },
        query: { type: 'string', description: 'Search text (for action=search; also accepted by explain).' },
        node: {
          type: 'string',
          description:
            'File path or node id (for action=neighbors/explain). Symbol ids look like `src/file.ts#funcName`.',
        },
        from: { type: 'string', description: 'Start node (for action=path).' },
        to: { type: 'string', description: 'End node (for action=path).' },
        limit: { type: 'number', description: 'Max results (default 20).' },
      },
      required: ['action'],
    },
  },

  // ── Mutating tools ───────────────────────────────────────────────────
  {
    name: 'write_file',
    description:
      'Create a new file or completely replace an existing file content. Provide the COMPLETE file content. For small edits to a large file, prefer str_replace.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description:
            'Relative path from the project root. Parent directories are created automatically.',
        },
        content: {
          type: 'string',
          description: 'The COMPLETE final content of the file. No omissions.',
        },
      },
      required: ['path', 'content'],
    },
    requiresConfirmation: true,
    buildOnly: true,
  },
  {
    name: 'str_replace',
    description:
      'Replace an exact, unique snippet in an existing file. old_string must match the current file content exactly (including whitespace) and occur exactly once. Read the file first to get the exact text. For `.februus/specs/*/tasks.md` checkboxes prefer task_id + old/new checkbox marks ([ ] → [~] → [x]) — current checkbox in file may differ.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Relative path from the project root.',
        },
        task_id: {
          type: 'number',
          description:
            'Optional. For tasks.md only: task number to update ([ ]/[~]/[x]) without exact old_string line.',
        },
        old_string: {
          type: 'string',
          description: 'Exact snippet to replace (must be unique in the file).',
        },
        new_string: {
          type: 'string',
          description: 'Replacement text.',
        },
      },
      required: ['path', 'old_string', 'new_string'],
    },
    requiresConfirmation: true,
    buildOnly: true,
  },
  {
    name: 'delete_path',
    description:
      'Delete a file or directory. The user will confirm before deletion.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Relative path of the file or directory to delete.',
        },
      },
      required: ['path'],
    },
    requiresConfirmation: true,
    buildOnly: true,
  },

  // ── Execution tools ──────────────────────────────────────────────────
  {
    name: 'run_command',
    description:
      'Run a shell command in the workspace (build, lint, install, scripts).',
    parameters: {
      type: 'object',
      properties: {
        command: {
          type: 'string',
          description: 'Command line to execute.',
        },
        timeout: {
          type: 'number',
          description: 'Timeout in seconds (default 120).',
        },
      },
      required: ['command'],
    },
    requiresConfirmation: true,
    buildOnly: true,
  },
  {
    name: 'open_url',
    description:
      'Open an http(s) URL in the user\'s default system browser. Use after starting a dev server (e.g. http://localhost:5173 from Vite, http://localhost:5000 from Flask) so the user can preview the app. Only http/https — no file:// or javascript:.',
    parameters: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'Full URL or host:port (e.g. http://localhost:5173, localhost:5000).',
        },
      },
      required: ['url'],
    },
    buildOnly: true,
  },
  {
    name: 'run_tests',
    description:
      'Run the test suite in the workspace (pytest, vitest, jest) and return the result.',
    parameters: {
      type: 'object',
      properties: {},
    },
    buildOnly: true,
  },
  {
    name: 'verify',
    description:
      'Auto-detect and run lint / typecheck / build checks (eslint, tsc, npm lint/build). Use alongside run_tests to validate changes.',
    parameters: {
      type: 'object',
      properties: {},
    },
    buildOnly: true,
  },
  {
    name: 'git',
    description:
      'Local-only git. subcommand: status, diff, log, show, add, commit, branch, checkout, init. For commit pass message. Network ops (push/pull/fetch) are NOT available.',
    parameters: {
      type: 'object',
      properties: {
        subcommand: {
          type: 'string',
          description: 'Allowed git subcommand.',
          enum: ['status', 'diff', 'log', 'show', 'add', 'commit', 'branch', 'checkout', 'init'],
        },
        args: {
          type: 'array',
          items: { type: 'string' },
          description: 'Extra args (e.g. ["README.md"] for add).',
        },
        message: {
          type: 'string',
          description: 'Commit message (for subcommand="commit").',
        },
        branch: {
          type: 'string',
          description: 'New branch name (for subcommand="checkout").',
        },
      },
      required: ['subcommand'],
    },
    buildOnly: true,
  },

  // ── Meta tools ───────────────────────────────────────────────────────
  {
    name: 'update_plan',
    description:
      'Record or update your step-by-step plan as a todo checklist. Call it early with the planned steps, then mark steps done as you go.',
    parameters: {
      type: 'object',
      properties: {
        steps: {
          type: 'array',
          description: 'Ordered steps.',
          items: {
            type: 'object',
            properties: {
              step: { type: 'string', description: 'What this step does.' },
              status: { type: 'string', description: 'pending | in_progress | done' },
            },
            required: ['step'],
          },
        },
      },
      required: ['steps'],
    },
  },
  {
    name: 'spawn_subagent',
    description:
      'Delegate a focused READ-ONLY research question to a nested sub-agent. The sub-agent cannot modify files. Use it to investigate a large area without filling your own context.',
    parameters: {
      type: 'object',
      properties: {
        task: { type: 'string', description: 'The research question / sub-task.' },
        name: { type: 'string', description: 'Short label for the sub-agent.' },
        focus: { type: 'string', description: 'Optional extra focus or constraints.' },
      },
      required: ['task'],
    },
  },
  {
    name: 'finish_task',
    description:
      'Call this ONLY when the task is fully done and verified. Provide a summary of what you did. This is the ONLY way to finish the task.',
    parameters: {
      type: 'object',
      properties: {
        summary: {
          type: 'string',
          description: 'What was accomplished, in the user\'s language.',
        },
      },
      required: ['summary'],
    },
  },

  // ── Memory tools ─────────────────────────────────────────────────────
  {
    name: 'memory_save',
    description:
      'Save a piece of information to persistent memory. Keys starting with "user." go to user preferences, "project." to project knowledge, everything else to notes.',
    parameters: {
      type: 'object',
      properties: {
        key: {
          type: 'string',
          description:
            'Memory key: latin a-z, dots, underscores only. Examples: "user.lang", "project.arch", "notes.idea". ' +
            'Invalid: Cyrillic, spaces, "Project Notes".',
        },
        content: {
          type: 'string',
          description: 'Content to remember.',
        },
      },
      required: ['key', 'content'],
    },
  },
  {
    name: 'memory_recall',
    description:
      'Recall information from persistent memory by key.',
    parameters: {
      type: 'object',
      properties: {
        key: {
          type: 'string',
          description: 'Memory key to recall.',
        },
      },
      required: ['key'],
    },
  },

  // ── Skill tools ──────────────────────────────────────────────────────
  {
    name: 'skill_save',
    description:
      'Save a new skill (reusable coding pattern) to the project. Requires user confirmation.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Skill name.' },
        category: { type: 'string', description: 'Skill category (e.g. "react", "testing").' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Tags for matching.' },
        description: { type: 'string', description: 'What this skill does.' },
        body: { type: 'string', description: 'Skill content (markdown).' },
      },
      required: ['name', 'category', 'body'],
    },
    requiresConfirmation: true,
  },
  {
    name: 'skill_update',
    description: 'Update an existing skill body.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        category: { type: 'string' },
        body: { type: 'string', description: 'New skill content.' },
      },
      required: ['name', 'category', 'body'],
    },
    requiresConfirmation: true,
  },
  {
    name: 'skill_list',
    description: 'List all saved skills, optionally filtered by category.',
    parameters: {
      type: 'object',
      properties: {
        category: { type: 'string', description: 'Filter by category.' },
      },
    },
  },
]

// ---------------------------------------------------------------------------
// Provider-specific schema serialisation
// ---------------------------------------------------------------------------

/**
 * OpenAI / OpenRouter / Ollama format: `{ type: 'function', function: {...} }`.
 */
export function toolsForOpenAI(model?: string): unknown[] {
  const schemas = model && isWeakModel(model, undefined)
    ? TOOL_SCHEMAS.filter((t) => CORE_TOOL_NAMES.has(t.name))
    : TOOL_SCHEMAS
  return schemas.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }))
}

/**
 * Anthropic format: `{ name, description, input_schema }`.
 */
export function toolsForAnthropic(model?: string): unknown[] {
  const schemas = model && isWeakModel(model, undefined)
    ? TOOL_SCHEMAS.filter((t) => CORE_TOOL_NAMES.has(t.name))
    : TOOL_SCHEMAS
  return schemas.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.parameters,
  }))
}

// ---------------------------------------------------------------------------
// Tool call result types
// ---------------------------------------------------------------------------

export interface ToolCallRequest {
  /** Provider-issued id, used to correlate the response. */
  id: string
  name: string
  /** Parsed arguments — already JSON-decoded. */
  args: Record<string, unknown>
}

export interface ToolCallResult {
  toolCallId: string
  /** Plain-text result fed back to the model in the next turn. */
  content: string
}

/**
 * Get a tool schema by name. Returns undefined for unknown tools.
 */
export function getToolSchema(name: string): ToolSchema | undefined {
  return TOOL_SCHEMAS.find((t) => t.name === name)
}

/**
 * Check if a tool requires user confirmation before execution.
 */
export function toolRequiresConfirmation(name: string): boolean {
  return getToolSchema(name)?.requiresConfirmation ?? false
}

/**
 * Check if a tool is only available in build mode.
 */
export function toolIsBuildOnly(name: string): boolean {
  return getToolSchema(name)?.buildOnly ?? false
}

/**
 * Capability check — does the given provider+model support native tool
 * calling? Used by agentLoop to decide whether to use the JSON protocol or
 * fall back to XML.
 *
 * Permissive approach: enable for ALL providers except capy (which has its
 * own protocol). Most modern models support tool calling via the OpenAI-
 * compatible API. If a model doesn't actually support tools, the API will
 * ignore the tools parameter and the model will output text — which is
 * handled by the nudge mechanism in the agent loop.
 */
export function supportsNativeTools(provider: { providerId: string; model: string }): boolean {
  // Capy has its own autonomous protocol — never use tool calling.
  if (provider.providerId === 'capy') return false
  // Weak models (mimo, llama, phi, etc.) can't handle JSON Schema tool calling.
  // They work better with the XML protocol (<read path="..."/>).
  if (isWeakModel(provider.model, provider.providerId)) return false
  return true
}

// ---------------------------------------------------------------------------
// Tool name mapping (XML → native) for transition period
// ---------------------------------------------------------------------------

/**
 * Map legacy XML tool names to native tool names. Used during the transition
 * period when some code paths still reference the old names.
 */
export const TOOL_NAME_MAP: Record<string, string> = {
  list: 'list_files',
  read: 'read_file',
  search: 'search_workspace',
  find_files: 'find_files',
  find_symbol: 'find_symbol',
  graph_query: 'graph_query',
  create: 'write_file',
  edit: 'str_replace',
  delete: 'delete_path',
  finish: 'finish_task',
  note: 'finish_task', // note is no longer a separate tool
  task: 'spawn_subagent',
}

// ---------------------------------------------------------------------------
// Core-only toolset for weak models (mimo, llama-3b, etc.)
// 19 tools overwhelm small models — they forget required args.
// ---------------------------------------------------------------------------

const CORE_TOOL_NAMES = new Set([
  'find_files',
  'list_files',
  'read_file',
  'search_workspace',
  'find_symbol',
  'graph_query',
  'write_file',
  'str_replace',
  'finish_task',
  'run_command',
  'open_url',
])

/**
 * Determine if the model is "weak" and should receive fewer tools.
 */
const sessionWeakModels = new Set<string>()

/** Пометить модель как «слабую» до конца сессии (после сбоев tool calling). */
export function markModelWeakForSession(providerId: string, model: string): void {
  sessionWeakModels.add(`${providerId}:${model.toLowerCase()}`)
}

export function isWeakModel(model: string, providerId?: string): boolean {
  const m = model.toLowerCase()
  if (providerId && sessionWeakModels.has(`${providerId}:${m}`)) return true
  // Coder-tuned models handle JSON tool calling even at 7B+.
  if (
    /qwen.*coder/i.test(m) ||
    /deepseek.*coder/i.test(m) ||
    /codestral/i.test(m) ||
    /starcoder/i.test(m) ||
    /codegemma/i.test(m) ||
    /codeqwen/i.test(m) ||
    /devstral/i.test(m) ||
    /granite.*code/i.test(m)
  ) {
    return false
  }
  // Llama 3.1 8B+ instruct — обычно тянет Ollama tool calls (аргументы чиним в toolBridge).
  if (/llama/i.test(m) && /(?:8b|13b|70b|instruct)/i.test(m)) return false

  // OpenAI mini / codex routes on OpenRouter often stop mid tool-loop.
  if (/gpt-5|codex/i.test(m) && /mini|nano|micro/i.test(m)) return true

  // Command R / Command R+ support native tool calling — not weak.
  return (
    /mimo/i.test(m) ||
    /llama/i.test(m) ||
    /gemma/i.test(m) ||
    /phi[23]?/i.test(m) ||
    /nano/i.test(m) ||
    /mini/i.test(m) ||
    /small/i.test(m) ||
    /lite/i.test(m) ||
    /1b\b|1\.5b|2b\b|3b\b|7b\b/i.test(m) ||
    /qwen[^/]*?(?:0\.5|1\.5|1b|3b|7b)/i.test(m) ||
    /deepseek.*lite/i.test(m)
  )
}

/**
 * DeepSeek thinking/reasoning models (v4, r1, reasoner via Zen) reject
 * `tool_choice: required` — API returns 400. Use `auto` instead.
 */
export function modelRejectsRequiredToolChoice(model: string): boolean {
  const m = model.toLowerCase()
  return (
    /deepseek.*(?:v4|r1|reasoner)/i.test(m) ||
    /deepseek.*thinking/i.test(m) ||
    /^deepseek-v4/i.test(m)
  )
}

/**
 * Get reduced tool schemas for weak models.
 */
export function toolsForWeakModel(): unknown[] {
  return TOOL_SCHEMAS.filter((t) => CORE_TOOL_NAMES.has(t.name)).map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }))
}
