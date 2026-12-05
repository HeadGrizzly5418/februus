export interface FileNode {
  name: string
  path: string
  isDir: boolean
  children?: FileNode[]
}

export type ProviderId = 'openai' | 'anthropic' | 'ollama' | 'openai-compatible' | 'openrouter' | 'capy' | 'zen' | 'go' | 'februus'

export interface ProviderConfig {
  id: string
  providerId: ProviderId
  name: string
  baseUrl?: string
  model: string
  enabled: boolean
  /** Size of the context window in tokens. For Ollama: num_ctx. */
  contextSize?: number
  /** Sampling temperature (0..2). */
  temperature?: number
  /** Capy-specific: project ID required by /v1/threads. */
  projectId?: string
  /** Capy-specific: reasoning mode for the captain model. */
  reasoningMode?: 'off' | 'minimal' | 'low' | 'medium' | 'high'
}

/**
 * Returns `true` when the provider points at a local endpoint. Used by Router
 * (`local_only` mode, Req 6.2 / 9.3) and to decide whether RAG/audit may
 * surface raw payloads.
 *
 * Heuristic per design doc: `ollama` and `openai-compatible` providers whose
 * `baseUrl` host is one of `localhost`, `127.0.0.1`, `::1`. A missing baseUrl
 * for an `ollama` provider is treated as local (default
 * `http://localhost:11434`).
 */
export function isLocalProvider(p: Pick<ProviderConfig, 'providerId' | 'baseUrl'>): boolean {
  if (p.providerId !== 'ollama' && p.providerId !== 'openai-compatible') return false
  const url = p.baseUrl?.trim()
  if (!url) return p.providerId === 'ollama'
  let host: string
  try {
    host = new URL(url).hostname.toLowerCase()
  } catch {
    return false
  }
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]'
}

// ---------------------------------------------------------------------------
// API-key transitional shim
// ---------------------------------------------------------------------------
// Per the v1→v2 migration plan (Req 10.1, design §9.1), API keys move out of
// `ProviderConfig` and into a `safeStorage`-backed secrets store accessed via
// `window.februus.secrets.*`. That IPC channel lands in task 2.2.
//
// Until then we keep an in-memory cache backed by `localStorage` (so keys
// survive app restarts) and a deprecated reader of the legacy `apiKey` field
// so existing call sites (Settings UI, providers.ts) keep compiling without
// leaking the field back into the type. v1 state still in localStorage is
// read at boot and pushed into this shim by store.ts.
//
// The localStorage key is intentionally separate from `februus-state-v2` so
// that secrets don't round-trip through the regular state JSON export/import.
//
// TODO(secrets): replace getProviderApiKey/setProviderApiKey with calls to
// `window.februus.secrets.get/set('${providerConfigId}:apiKey', ...)` once the
// IPC handler is registered (spec task 2.2).

export {
  getProviderApiKey,
  setProviderApiKey,
  clearProviderApiKey,
  hydrateSecretsFromSafeStorage,
} from './lib/secretsShim'

export type AgentMode = 'chat' | 'plan' | 'build' | 'pentest'

export interface ChatMessage {
  id: string
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  createdAt: number
  attachments?: { path: string; name: string }[]
  /** Vision / image attachments (base64 data URLs). Sent to vision-capable models. */
  images?: { id: string; dataUrl: string; name?: string }[]
  mode?: AgentMode
  /** Shown in the chat UI instead of `content` when set. The model still
   *  receives the full `content` (e.g. «→ Build» sends a long instruction but
   *  the bubble shows a short «Продолжаем»). */
  displayContent?: string
  /** For tool messages — the agent step record. */
  step?: AgentStep
  /** When true, message is sent to the model but NOT shown in the chat UI.
   *  Used for orchestrator plan directives, internal nudges etc. */
  hidden?: boolean
  /** For native tool calling: correlates tool result with tool_call. */
  toolCallId?: string
  /** Native tool name (read_file, list_files, …) for AI SDK message history. */
  toolName?: string
  /** For assistant messages with native tool calls. */
  toolCalls?: { id: string; name: string; args: Record<string, unknown> }[]
}

export type AgentStep =
  | { kind: 'search'; query: string; results: { path: string; line: number; preview: string }[] }
  | { kind: 'find_files'; pattern: string; matches: string[] }
  | {
      kind: 'find_symbol'
      name: string
      hits: { path: string; line: number; preview: string }[]
    }
  | { kind: 'list'; root: string; count: number; sample: string[] }
  | { kind: 'read'; path: string; bytes: number; ok: boolean; error?: string }
  | { kind: 'read-many'; paths: string[]; ok: number; failed: number }
  | { kind: 'edit'; path: string; before: string | null; after: string; status: 'pending' | 'accepted' | 'rejected' | 'error'; error?: string }
  | { kind: 'create'; path: string; content: string; status: 'pending' | 'accepted' | 'rejected' | 'error'; error?: string }
  | { kind: 'delete'; path: string; before: string | null; status: 'pending' | 'accepted' | 'rejected' | 'error'; error?: string }
  | { kind: 'note'; text: string }
  // v0.9 — Memory + Skills + Self-Learning (additive, REQ 21.4).
  // `MemoryFile` и `SkillFrontmatter` импортируются из leaf-модулей.
  | { kind: 'memory_save'; key: string; file: import('./lib/memory/memorySection').MemoryFile; status: 'done' | 'error'; error?: string }
  | { kind: 'memory_recall'; key: string; found: boolean }
  | {
      kind: 'skill_save'
      meta: import('./lib/skills/skillFrontmatterCodec').SkillFrontmatter
      preview: string
      status: 'pending' | 'accepted' | 'rejected' | 'error'
      error?: string
    }
  | {
      kind: 'skill_update'
      category: string
      name: string
      oldBody: string
      newBody: string
      status: 'pending' | 'accepted' | 'rejected' | 'error'
      error?: string
    }
  | { kind: 'skill_list'; items: { category: string; name: string; description: string }[] }
  // v0.11 — Terminal/Shell execution.
  | {
      kind: 'terminal'
      command: string
      id?: string
      status: 'awaiting_confirmation' | 'running' | 'done' | 'user_cancelled' | 'timeout' | 'error' | 'blocked'
      output?: string
      exitCode?: number
      decision?: import('./lib/terminal/classifier').TerminalDecision
      resultMessage?: string
    }
  | { kind: 'open_url'; url: string; status: 'done' | 'error' | 'blocked'; error?: string }

export interface CheckpointFile {
  path: string
  /** Snapshot of file content BEFORE the edit. null = file did not exist. */
  before: string | null
}

export interface Checkpoint {
  id: string
  /** ID of assistant message this checkpoint was created from. */
  messageId: string
  conversationId: string
  createdAt: number
  label: string
  files: CheckpointFile[]
  /** When user has restored this checkpoint, it becomes "consumed" (not applicable again). */
  restored?: boolean
}

export interface Conversation {
  id: string
  title: string
  messages: ChatMessage[]
  providerId: string // ProviderConfig.id
  createdAt: number
  updatedAt: number
  /** Isolated chat for Pentest Lab (hidden from main chat history). */
  kind?: 'default' | 'pentest-lab'
  /** Auto-generated summary of older messages, used when context budget is exceeded. */
  summary?: string
  /** Number of oldest messages already absorbed into `summary`. */
  summarizedUpTo?: number
  /** Checkpoints created when applying assistant edits. */
  checkpoints?: Checkpoint[]
  /** Capy keeps its own server-side thread; we reuse it across turns. */
  capyThreadId?: string
}

export interface OpenTab {
  path: string
  name: string
  content: string
  originalContent: string
  dirty: boolean
}

declare global {
  interface Window {
    februus: {
      openDirectory: () => Promise<{ root: string; tree: FileNode[] } | null>
      refreshTree: (root: string) => Promise<FileNode[]>
      readFile: (path: string) => Promise<{ ok: boolean; content?: string; error?: string }>
      writeFile: (path: string, content: string) => Promise<{ ok: boolean; error?: string }>
      deleteFile: (path: string) => Promise<{ ok: boolean; error?: string }>
      renameFile: (oldPath: string, newPath: string) => Promise<{ ok: boolean; error?: string }>
      duplicateFile: (path: string) => Promise<{ ok: boolean; newPath?: string; error?: string }>
      createFile: (path: string, content?: string) => Promise<{ ok: boolean; error?: string }>
      createFolder: (path: string) => Promise<{ ok: boolean; error?: string }>
      readFiles: (paths: string[]) => Promise<{ path: string; content: string }[]>
      searchWorkspace: (
        root: string,
        query: string,
        opts?: {
          maxResults?: number
          caseSensitive?: boolean
          rag?: boolean
          glob?: string
        },
      ) => Promise<{ path: string; line: number; preview: string }[]>
      rag?: {
        ensureIndex: (
          projectRoot: string,
        ) => Promise<
          | { ok: true; indexed: number; skipped: number }
          | { ok: false; error: string }
        >
      }
      secrets?: {
        available: () => Promise<{ ok: true; available: boolean }>
        set: (
          key: string,
          plaintext: string,
        ) => Promise<{ ok: true } | { ok: false; code: string; error?: string }>
        get: (
          key: string,
        ) => Promise<
          | { ok: true; value: string | null }
          | { ok: false; code: string; error?: string }
        >
        remove: (key: string) => Promise<{ ok: true } | { ok: false; code: string }>
        list: () => Promise<
          | { ok: true; keys: string[] }
          | { ok: false; code: string; error?: string }
        >
      }
      listFiles: (root: string) => Promise<string[]>
      net: {
        fetch: (
          url: string,
          init?: { method?: string; headers?: Record<string, string>; body?: string },
        ) => Promise<
          | {
              ok: true
              status: number
              statusText: string
              headers: Record<string, string>
              body: string
            }
          | { ok: false; error: string }
        >
        fetchSSE?: (
          url: string,
          init: { method?: string; headers?: Record<string, string>; body?: string },
          onChunk: (line: string) => void,
          onDone: () => void,
          onError: (err: string) => void,
        ) => Promise<{ ok: boolean; error?: string }>
      }
      tutorial?: {
        requestModule?: (moduleId: string) => Promise<void>
        onModuleRequest?: (cb: (moduleId: string) => void) => () => void
      }
      window: {
        minimize: () => Promise<void>
        maximize: () => Promise<void>
        close: () => Promise<void>
        /** True when Februus window is focused and not minimized (for agent notify). */
        isActive?: () => Promise<boolean>
        toggleFullscreen?: () => Promise<void>
        newWindow?: () => Promise<void>
        openGuide?: (opts?: { catId?: string; sectionId?: string }) => Promise<void>
        openImageViewer?: (payload: {
          dataUrl: string
          name?: string
        }) => Promise<{ ok: true } | { ok: false; error?: string }>
        copyImageToClipboard?: (payload: {
          dataUrl: string
        }) => Promise<{ ok: true } | { ok: false; error?: string }>
      }
      devtools?: {
        unlock: () => Promise<{ unlocked: boolean }>
        status: () => Promise<{ unlocked: boolean }>
        onStateChanged?: (cb: (state: { unlocked: boolean }) => void) => () => void
      }
      media?: {
        sendKey: (
          action: 'play-pause' | 'next' | 'prev' | 'volume-up' | 'volume-down' | 'mute',
        ) => Promise<{ ok: boolean; code?: string; error?: string }>
        status: () => Promise<{
          ok: boolean
          status?: 'playing' | 'paused' | 'stopped' | 'closed' | 'opened' | 'changing' | 'unknown' | 'none'
          title?: string
          artist?: string
          album?: string
          appId?: string
          position?: number
          duration?: number
          volume?: number | null
          muted?: boolean
          error?: string
          code?: string
        }>
        setVolume: (vol: number) => Promise<{ ok: boolean; volume?: number; error?: string }>
        seek: (seconds: number) => Promise<{ ok: boolean; position?: number; code?: string; error?: string }>
      }
      shell?: {
        openPath: (target: string) => Promise<{ ok: boolean; error?: string }>
        openExternal: (url: string) => Promise<{ ok: boolean; error?: string }>
      }
      // v0.11 — Terminal bridge for safe shell command execution.
      term?: {
        request: (
          cmd: string,
          opts?: {
            cwd?: string
            timeout?: number
            shell?: 'cmd' | 'powershell' | 'pwsh'
            elevated?: boolean
          },
        ) => Promise<
          | { ok: true; id: string; decision: any }
          | { ok: false; blocked?: true; decision: any; error: string }
          | { ok: false; error: string }
        >
        confirm: (
          id: string,
          decision: 'run' | 'cancel',
        ) => Promise<{ ok: boolean; error?: string }>
        status: (
          id: string,
        ) => Promise<
          | { ok: true; entry: { id: string; cmd: string; cwd: string; timeout: number; status: string; exitCode?: number; output: string; createdAt: number; decision: any; resultMessage?: string } }
          | { ok: false; error: string }
        >
        onStatusPush?: (cb: (data: { id: string; entry: any }) => void) => () => void
        elevatedInit?: () => Promise<{ ok: boolean; error?: string }>
        elevatedStatus?: () => Promise<{ ok: true; running: boolean; supported: boolean }>
        elevatedStop?: () => Promise<{ ok: true }>
      }
      // v0.9 — Memory_FS_API bridge (REQ 20.1). Контракт совпадает с
      // `electron/preload.ts § memory` и handler-ами в `electron/main.ts`.
      memory: {
        readFile: (
          projectRoot: string,
          name: 'user' | 'project' | 'notes',
        ) => Promise<
          { ok: true; content: string } | { ok: false; error: string }
        >
        writeFile: (
          projectRoot: string,
          name: 'user' | 'project' | 'notes',
          content: string,
        ) => Promise<{ ok: true } | { ok: false; error: string }>
        ensureDir: (
          projectRoot: string,
        ) => Promise<{ ok: true } | { ok: false; error: string }>
        // ---------------------------------------------------------------
        // Lock_File_API — служебные операции с `.consolidate-lock`. Порт
        // из claude-code/services/autoDream/consolidationLock.ts. Lock —
        // отдельный файл, не путать с user-content `*.md`.
        // ---------------------------------------------------------------
        lockStat: (
          projectRoot: string,
        ) => Promise<
          | { ok: true; mtimeMs: number; holderPid: number | null }
          | { ok: false; error: string }
        >
        lockAcquire: (
          projectRoot: string,
          expectedPriorMtime: number | null,
        ) => Promise<
          | { ok: true; priorMtime: number }
          | { ok: false; reason: 'busy'; priorMtime: number }
          | { ok: false; error: string }
        >
        lockRollback: (
          projectRoot: string,
          priorMtime: number,
        ) => Promise<{ ok: true } | { ok: false; error: string }>
      }
      // v0.9 — Skills_FS_API bridge (REQ 20.2).
      skills: {
        list: (
          projectRoot: string,
        ) => Promise<
          | { ok: true; refs: { category: string; name: string; path: string }[] }
          | { ok: false; error: string }
        >
        read: (
          projectRoot: string,
          category: string,
          name: string,
        ) => Promise<{ ok: true; content: string } | { ok: false; error: string }>
        write: (
          projectRoot: string,
          category: string,
          name: string,
          content: string,
        ) => Promise<{ ok: true } | { ok: false; error: string }>
        delete: (
          projectRoot: string,
          category: string,
          name: string,
        ) => Promise<{ ok: true } | { ok: false; error: string }>
        deleteSkill?: (
          projectRoot: string,
          category: string,
          name: string,
        ) => Promise<{ ok: true } | { ok: false; error: string }>
        bootstrap: (
          projectRoot: string,
        ) => Promise<
          | { ok: true; copied: number; skipped: number; errors: string[] }
          | { ok: false; error: string }
        >
      }
      understand?: {
        scan: (
          projectRoot: string,
        ) => Promise<
          | { ok: true; nodes: number; edges: number }
          | { ok: false; error: string }
        >
        status: (
          projectRoot: string,
        ) => Promise<
          | { ok: true; hasGraph: boolean; graphPath: string }
          | { ok: false; error: string }
        >
        read: (
          projectRoot: string,
          fileName: string,
        ) => Promise<
          | { ok: true; data: unknown | null }
          | { ok: false; error: string }
        >
        readFile: (
          projectRoot: string,
          filePath: string,
        ) => Promise<
          | {
              ok: true
              data: {
                path: string
                language: string
                content: string
                sizeBytes: number
                lineCount: number
              }
            }
          | { ok: false; error: string }
        >
      }
      // Pentest bridge — читает встроенную библиотеку Anthropic Cybersecurity
      // Skills (754 skills). Опционален: старый preload может не экспозить.
      pentest?: {
        index: () => Promise<
          | {
              ok: true
              skills: Array<{
                name: string
                description: string
                domain?: string
                path: string
              }>
            }
          | { ok: false; error: string }
        >
        readSkill: (
          skillPath: string,
        ) => Promise<
          | { ok: true; name: string; content: string }
          | { ok: false; error: string }
        >
        toolsStatus: () => Promise<{
          pentestToolsDir: string
          vol3: boolean
          winpmem: boolean
          python: boolean
          manifest?: Record<string, unknown>
          installOptions?: {
            addToPath?: boolean
            installTools?: boolean
            pentestAutopilot?: boolean
          }
        }>
        installTools: () => Promise<{
          ok: boolean
          code: number | null
          log?: string
          hint?: string
          status: {
            pentestToolsDir: string
            vol3: boolean
            winpmem: boolean
            python: boolean
          }
        }>
        installOptions: () => Promise<{
          addToPath?: boolean
          installTools?: boolean
          pentestAutopilot?: boolean
          terminalElevated?: boolean
          terminalShell?: 'powershell' | 'pwsh' | 'cmd'
          pentestToolsDir?: string
          appDir?: string
        } | null>
      }
      /** Pentest Lab — external-target testing, on-demand tools. */
      pentestLab?: {
        catalog: () => Promise<
          | { ok: true; catalog: import('./lib/pentest/pentestLabTypes').PentestLabCatalog }
          | { ok: false; error: string }
        >
        envStatus: () => Promise<
          | { ok: true; status: import('./lib/pentest/pentestLabTypes').PentestLabEnvStatus }
          | { ok: false; error: string }
        >
        checkTools: () => Promise<
          | { ok: true; installed: Record<string, boolean> }
          | { ok: false; error: string }
        >
        checkToolsIds: (
          ids: string[],
        ) => Promise<
          | { ok: true; installed: Record<string, boolean> }
          | { ok: false; error: string }
        >
        setupDocker: () => Promise<{
          ok: boolean
          code: number | null
          log: string
          status?: import('./lib/pentest/pentestLabTypes').PentestLabEnvStatus
        }>
        labDir: () => Promise<string>
        getWorkspace: () => Promise<string>
        setWorkspace: (
          dir: string,
        ) => Promise<{ ok: true; path: string } | { ok: false; error: string }>
        chooseWorkspace: () => Promise<
          | { ok: true; path: string }
          | { ok: false; error: string }
        >
        createWorkspace: (
          parentDir: string,
          folderName: string,
        ) => Promise<
          | { ok: true; path: string; created?: boolean }
          | { ok: false; error: string }
        >
        readFullLab: () => Promise<
          | { ok: true; content: string; path: string }
          | { ok: false; error: string }
        >
        openFullLab: () => Promise<
          | { ok: true; path: string }
          | { ok: false; error: string }
        >
      }
      platform: NodeJS.Platform
      // Spec_Watcher bridge (PlanSidebar live-update).
      // Опциональны — старые сборки electron preload могут их не
      // экспозить; renderer проверяет `window.februus?.spec` перед
      // использованием.
      spec?: {
        watch: (
          projectRoot: string,
        ) => Promise<{ ok: true } | { ok: false; error: string }>
        unwatch: (
          projectRoot: string,
        ) => Promise<{ ok: true } | { ok: false; error: string }>
        onChanged: (
          cb: (event: {
            projectRoot: string
            type: 'add' | 'change' | 'unlink'
            tasksPath: string
          }) => void,
        ) => () => void
      }
      // Project_Templates bridge. Опционален как и spec — старые preload
      // не экспозят это поле, NewProjectDialog проверяет наличие.
      project?: {
        createFromTemplate: (
          targetDir: string,
          files: Record<string, string>,
        ) => Promise<
          | { ok: true; written: number }
          | { ok: false; error: string; details?: string[] }
        >
      }
      // Auto-updater bridge (electron-updater из приватного GitHub-репо).
      // Опционален: dev-сборка без installer не подключает auto-updater.
      updater?: {
        check: () => Promise<UpdaterStatus>
        download: () => Promise<UpdaterStatus>
        install: () => Promise<{ ok: boolean }>
        state: () => Promise<UpdaterStatus>
        onState: (cb: (state: UpdaterStatus) => void) => () => void
      }
      // Audit log bridge — full trace of agent activity to audit.jsonl.
      audit?: {
        append: (
          event: unknown,
        ) => Promise<{ ok: true } | { ok: false; code: string; error?: string }>
        tail: (
          n?: number,
        ) => Promise<{ ok: true; lines: string[] } | { ok: false; code: string; error?: string }>
        path: () => Promise<{ ok: true; path: string } | { ok: false; error: string }>
        open: () => Promise<{ ok: true; path: string } | { ok: false; error: string }>
      }
      notify?: {
        show: (
          title: string,
          body: string,
        ) => Promise<{ ok: true } | { ok: false; error?: string }>
      }
      auth?: {
        getConfig: () => Promise<{
          required: boolean
          enabled: boolean
          apiUrl: string
          landingUrl: string
        }>
        getDeviceId: () => Promise<
          { ok: true; deviceId: string; hostname?: string } | { ok: false; error?: string }
        >
        executeRemoteCommand?: (payload: {
          command: string
          message?: string
        }) => Promise<
          | { ok: true; command: string; message?: string; logout?: boolean; quitting?: boolean }
          | { ok: false; error?: string }
        >
      }
    }
  }
}

/**
 * Snapshot статуса auto-updater. Полностью реплицируется из main-процесса
 * (`electron/lib/updater.ts § UpdaterState`).
 */
export interface UpdaterStatus {
  status:
    | 'idle'
    | 'checking'
    | 'available'
    | 'not-available'
    | 'downloading'
    | 'downloaded'
    | 'error'
  version?: string
  releaseDate?: string
  releaseNotes?: string
  /** Ссылка на установщик из update.json (manifest-провайдер). */
  downloadUrl?: string
  progress?: {
    percent: number
    bytesPerSecond: number
    transferred: number
    total: number
  }
  error?: string
  /**
   * Машинно-читаемый код ошибки (см. `electron/lib/updater.ts`). Renderer
   * может различать `no_token`, `no_config`, `auth`, `not_found`, `network`,
   * `other` и показывать дружелюбный fix-up.
   */
  errorCode?: 'no_token' | 'no_config' | 'auth' | 'not_found' | 'network' | 'other'
  /** manifest | drive | github | generic */
  provider?: string
}
