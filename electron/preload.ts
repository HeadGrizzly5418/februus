import { contextBridge, ipcRenderer } from 'electron'

export interface FileNode {
  name: string
  path: string
  isDir: boolean
  children?: FileNode[]
}

export interface UpdaterState {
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
  downloadUrl?: string
  progress?: {
    percent: number
    bytesPerSecond: number
    transferred: number
    total: number
  }
  error?: string
}

const api = {
  openDirectory: (): Promise<{ root: string; tree: FileNode[] } | null> =>
    ipcRenderer.invoke('dialog:open-directory'),
  refreshTree: (root: string): Promise<FileNode[]> =>
    ipcRenderer.invoke('fs:refresh-tree', root),
  readFile: (path: string): Promise<{ ok: boolean; content?: string; error?: string }> =>
    ipcRenderer.invoke('fs:read-file', path),
  writeFile: (path: string, content: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('fs:write-file', path, content),
  deleteFile: (path: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('fs:delete-file', path),
  renameFile: (
    oldPath: string,
    newPath: string,
  ): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('fs:rename', oldPath, newPath),
  duplicateFile: (
    path: string,
  ): Promise<{ ok: boolean; newPath?: string; error?: string }> =>
    ipcRenderer.invoke('fs:duplicate', path),
  createFile: (
    path: string,
    content?: string,
  ): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('fs:create-file', path, content ?? ''),
  createFolder: (path: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('fs:create-folder', path),
  readFiles: (paths: string[]): Promise<{ path: string; content: string }[]> =>
    ipcRenderer.invoke('fs:read-files', paths),
  searchWorkspace: (
    root: string,
    query: string,
    opts?: {
      maxResults?: number
      caseSensitive?: boolean
      rag?: boolean
      glob?: string
    },
  ): Promise<{ path: string; line: number; preview: string }[]> =>
    ipcRenderer.invoke('fs:search', root, query, opts ?? {}),
  rag: {
    ensureIndex: (
      projectRoot: string,
    ): Promise<
      | { ok: true; indexed: number; skipped: number }
      | { ok: false; error: string }
    > => ipcRenderer.invoke('rag:ensure-index', projectRoot),
  },
  secrets: {
    available: (): Promise<{ ok: true; available: boolean }> =>
      ipcRenderer.invoke('secrets:available'),
    set: (
      key: string,
      plaintext: string,
    ): Promise<{ ok: true } | { ok: false; code: string; error?: string }> =>
      ipcRenderer.invoke('secrets:set', key, plaintext),
    get: (
      key: string,
    ): Promise<
      | { ok: true; value: string | null }
      | { ok: false; code: string; error?: string }
    > => ipcRenderer.invoke('secrets:get', key),
    remove: (key: string): Promise<{ ok: true } | { ok: false; code: string }> =>
      ipcRenderer.invoke('secrets:remove', key),
    list: (): Promise<
      | { ok: true; keys: string[] }
      | { ok: false; code: string; error?: string }
    > => ipcRenderer.invoke('secrets:list'),
  },
  listFiles: (root: string): Promise<string[]> => ipcRenderer.invoke('fs:list-files', root),
  net: {
    fetch: (
      url: string,
      init?: { method?: string; headers?: Record<string, string>; body?: string },
    ): Promise<
      | {
          ok: true
          status: number
          statusText: string
          headers: Record<string, string>
          body: string
        }
      | {
          ok: false
          error: string
          status?: number
          statusText?: string
          headers?: Record<string, string>
          body?: string
        }
    > => ipcRenderer.invoke('net:fetch', url, init),
    fetchSSE: (
      url: string,
      init: { method?: string; headers?: Record<string, string>; body?: string },
      onChunk: (line: string) => void,
      onDone: () => void,
      onError: (err: string) => void,
    ): Promise<{ ok: boolean; error?: string }> => {
      const reqId = `sse_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
      const channel = `net:sse:${reqId}`
      let cleaned = false
      const cleanup = () => {
        if (cleaned) return
        cleaned = true
        ipcRenderer.removeAllListeners(channel)
      }
      ipcRenderer.on(channel, (_e: unknown, msg: any) => {
        if (msg.type === 'chunk') {
          // Main batches multiple SSE lines per IPC message (msg.lines).
          // Legacy single-line shape (msg.data) kept for safety.
          if (Array.isArray(msg.lines)) {
            for (const line of msg.lines) onChunk(line)
          } else if (typeof msg.data === 'string') {
            onChunk(msg.data)
          }
        }
        else if (msg.type === 'done') { cleanup(); onDone() }
        else if (msg.type === 'error') { cleanup(); onError(msg.error ?? msg.status ?? 'unknown') }
      })
      return ipcRenderer.invoke('net:fetchSSE', url, init, reqId).then((res: any) => {
        if (!res.ok) { cleanup(); return { ok: false, error: res.error } }
        return { ok: true }
      }).catch((err: any) => { cleanup(); return { ok: false, error: err?.message ?? String(err) } })
    },
  },
  tutorial: {
    requestModule: (moduleId: string) => ipcRenderer.invoke('tutorial:request-module', moduleId),
    onModuleRequest: (cb: (moduleId: string) => void): (() => void) => {
      const handler = (_e: unknown, moduleId: string) => cb(moduleId)
      ipcRenderer.on('tutorial:module-request', handler)
      return () => ipcRenderer.removeListener('tutorial:module-request', handler)
    },
  },
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    maximize: () => ipcRenderer.invoke('window:maximize'),
    close: () => ipcRenderer.invoke('window:close'),
    isActive: (): Promise<boolean> => ipcRenderer.invoke('window:is-active'),
    toggleFullscreen: () => ipcRenderer.invoke('window:toggle-fullscreen'),
    newWindow: () => ipcRenderer.invoke('window:new-window'),
    openGuide: (opts?: { catId?: string; sectionId?: string }) =>
      ipcRenderer.invoke('window:open-guide', opts),
    openImageViewer: (payload: { dataUrl: string; name?: string }) =>
      ipcRenderer.invoke('window:open-image', payload),
    copyImageToClipboard: (payload: { dataUrl: string }) =>
      ipcRenderer.invoke('window:copy-image', payload),
  },
  devtools: {
    unlock: (): Promise<{ unlocked: boolean }> =>
      ipcRenderer.invoke('devtools:unlock'),
    status: (): Promise<{ unlocked: boolean }> =>
      ipcRenderer.invoke('devtools:status'),
    /**
     * Подписка на изменение статуса. Главное использование — будущая
     * developer-панель. Когда пользователь введёт Konami и main снимет
     * блокировку, на все окна прилетит `devtools:state-changed` с
     * `{ unlocked: true }`. Возвращаемая функция — отписаться.
     */
    onStateChanged: (cb: (state: { unlocked: boolean }) => void): (() => void) => {
      const handler = (_e: unknown, state: { unlocked: boolean }) => cb(state)
      ipcRenderer.on('devtools:state-changed', handler)
      return () => ipcRenderer.removeListener('devtools:state-changed', handler)
    },
  },
  media: {
    sendKey: (
      action: 'play-pause' | 'next' | 'prev' | 'volume-up' | 'volume-down' | 'mute',
    ): Promise<{ ok: boolean; code?: string; error?: string }> =>
      ipcRenderer.invoke('media:key', action),
    status: (): Promise<{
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
    }> => ipcRenderer.invoke('media:status'),
    setVolume: (vol: number): Promise<{ ok: boolean; volume?: number; error?: string }> =>
      ipcRenderer.invoke('media:set-volume', vol),
    seek: (
      seconds: number,
    ): Promise<{ ok: boolean; position?: number; code?: string; error?: string }> =>
      ipcRenderer.invoke('media:seek', seconds),
  },
  shell: {
    openPath: (target: string): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('shell:open-path', target),
    openExternal: (url: string): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('shell:open-external', url),
  },
  // Auto-updater bridge.
  //
  // Renderer вызывает `updater.check()` для проверки, `updater.download()`
  // чтобы скачать в фоне, и `updater.install()` для применения и перезапуска.
  // События стрима живут через `updater.onState(cb)` — main-процесс шлёт
  // полный snapshot статуса при каждом изменении, так что renderer просто
  // рисует UI по последнему пришедшему state.
  updater: {
    check: (): Promise<UpdaterState> => ipcRenderer.invoke('updater:check'),
    download: (): Promise<UpdaterState> => ipcRenderer.invoke('updater:download'),
    install: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('updater:install'),
    state: (): Promise<UpdaterState> => ipcRenderer.invoke('updater:state'),
    onState: (cb: (state: UpdaterState) => void): (() => void) => {
      const handler = (_e: unknown, s: UpdaterState) => cb(s)
      ipcRenderer.on('updater:state', handler)
      return () => ipcRenderer.removeListener('updater:state', handler)
    },
  },
  // Project_Templates bridge — NewProjectDialog вызывает один метод,
  // отправляет map путей и контента, main валидирует через path-sandbox.
  project: {
    createFromTemplate: (
      targetDir: string,
      files: Record<string, string>,
    ): Promise<
      | { ok: true; written: number }
      | { ok: false; error: string; details?: string[] }
    > => ipcRenderer.invoke('project:create-from-template', targetDir, files),
  },
  // Spec_Watcher bridge (Plan-панель live-update).
  //
  // Renderer вызывает `watch(root)` ровно один раз на каждый проект, ловит
  // события через `onChanged(callback)` и не забывает отписаться через
  // unsubscribe-функцию + `unwatch(root)` при размонтировании.
  //
  // Контракт `onChanged`:
  //   - возвращает unsubscribe-функцию;
  //   - listener получает только события для подписанных проектов
  //     (renderer всё равно фильтрует по root, чтобы быть на 100%
  //     уверенным).
  spec: {
    watch: (
      projectRoot: string,
    ): Promise<{ ok: true } | { ok: false; error: string }> =>
      ipcRenderer.invoke('spec:watch-start', projectRoot),
    unwatch: (
      projectRoot: string,
    ): Promise<{ ok: true } | { ok: false; error: string }> =>
      ipcRenderer.invoke('spec:watch-stop', projectRoot),
    onChanged: (
      cb: (event: {
        projectRoot: string
        type: 'add' | 'change' | 'unlink'
        tasksPath: string
      }) => void,
    ): (() => void) => {
      const handler = (
        _e: unknown,
        event: {
          projectRoot: string
          type: 'add' | 'change' | 'unlink'
          tasksPath: string
        },
      ) => {
        cb(event)
      }
      ipcRenderer.on('spec:changed', handler)
      return () => ipcRenderer.removeListener('spec:changed', handler)
    },
  },
  memory: {
    readFile: (
      projectRoot: string,
      name: 'user' | 'project' | 'notes',
    ): Promise<{ ok: true; content: string } | { ok: false; error: string }> =>
      ipcRenderer.invoke('memory:read-file', projectRoot, name),
    writeFile: (
      projectRoot: string,
      name: 'user' | 'project' | 'notes',
      content: string,
    ): Promise<{ ok: true } | { ok: false; error: string }> =>
      ipcRenderer.invoke('memory:write-file', projectRoot, name, content),
    ensureDir: (
      projectRoot: string,
    ): Promise<{ ok: true } | { ok: false; error: string }> =>
      ipcRenderer.invoke('memory:ensure-dir', projectRoot),
    /**
     * Lock_File_API — служебные операции с `.consolidate-lock` для
     * фоновой консолидации памяти. Порт из claude-code/services/autoDream.
     * mtime файла = последний успешный stamp; body = PID удерживающего.
     */
    lockStat: (
      projectRoot: string,
    ): Promise<
      | { ok: true; mtimeMs: number; holderPid: number | null }
      | { ok: false; error: string }
    > => ipcRenderer.invoke('memory:lock-stat', projectRoot),
    lockAcquire: (
      projectRoot: string,
      expectedPriorMtime: number | null,
    ): Promise<
      | { ok: true; priorMtime: number }
      | { ok: false; reason: 'busy'; priorMtime: number }
      | { ok: false; error: string }
    > =>
      ipcRenderer.invoke(
        'memory:lock-acquire',
        projectRoot,
        expectedPriorMtime,
      ),
    lockRollback: (
      projectRoot: string,
      priorMtime: number,
    ): Promise<{ ok: true } | { ok: false; error: string }> =>
      ipcRenderer.invoke('memory:lock-rollback', projectRoot, priorMtime),
  },
  // Skills bridge (v0.9). Метод удаления экспонируется как `delete` (для
  // совместимости с design-контрактом `skills.delete(...)`) и под alias-ом
  // `deleteSkill` — на случай если потребители захотят избежать reserved-
  // word-friction в TS-узких контекстах.
  skills: {
    list: (
      projectRoot: string,
    ): Promise<
      | { ok: true; refs: { category: string; name: string; path: string }[] }
      | { ok: false; error: string }
    > => ipcRenderer.invoke('skills:list', projectRoot),
    read: (
      projectRoot: string,
      category: string,
      name: string,
    ): Promise<{ ok: true; content: string } | { ok: false; error: string }> =>
      ipcRenderer.invoke('skills:read', projectRoot, category, name),
    write: (
      projectRoot: string,
      category: string,
      name: string,
      content: string,
    ): Promise<{ ok: true } | { ok: false; error: string }> =>
      ipcRenderer.invoke('skills:write', projectRoot, category, name, content),
    delete: (
      projectRoot: string,
      category: string,
      name: string,
    ): Promise<{ ok: true } | { ok: false; error: string }> =>
      ipcRenderer.invoke('skills:delete', projectRoot, category, name),
    deleteSkill: (
      projectRoot: string,
      category: string,
      name: string,
    ): Promise<{ ok: true } | { ok: false; error: string }> =>
      ipcRenderer.invoke('skills:delete', projectRoot, category, name),
    bootstrap: (
      projectRoot: string,
    ): Promise<
      | { ok: true; copied: number; skipped: number; errors: string[] }
      | { ok: false; error: string }
    > => ipcRenderer.invoke('skills:bootstrap', projectRoot),
  },
  // Generic project-asset bridge for ECC-style rule + command packs.
  // `kind` is 'rules' | 'commands'. Mirrors the skills bridge: bundled
  // templates are copied into `<projectRoot>/.februus/<kind>/` on bootstrap,
  // then listed/read flat (recursively) for prompt injection / slash use.
  assets: {
    list: (
      projectRoot: string,
      kind: string,
    ): Promise<
      | { ok: true; refs: { rel: string; path: string }[] }
      | { ok: false; error: string }
    > => ipcRenderer.invoke('assets:list', projectRoot, kind),
    read: (
      projectRoot: string,
      kind: string,
      rel: string,
    ): Promise<{ ok: true; content: string } | { ok: false; error: string }> =>
      ipcRenderer.invoke('assets:read', projectRoot, kind, rel),
    bootstrap: (
      projectRoot: string,
      kind: string,
    ): Promise<
      | { ok: true; copied: number; skipped: number; errors: string[] }
      | { ok: false; error: string }
    > => ipcRenderer.invoke('assets:bootstrap', projectRoot, kind),
  },
  // Terminal bridge — безопасное выполнение shell-команд через classifier + confirmation.
  term: {
    request: (
      cmd: string,
      opts?: {
        cwd?: string
        timeout?: number
        shell?: 'cmd' | 'powershell' | 'pwsh'
        elevated?: boolean
      },
    ): Promise<
      | { ok: true; id: string; decision: any }
      | { ok: false; blocked?: true; decision: any; error: string }
      | { ok: false; error: string }
    > => ipcRenderer.invoke('term:request', cmd, opts),
    confirm: (
      id: string,
      decision: 'run' | 'cancel',
    ): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('term:confirm', id, decision),
    status: (
      id: string,
    ): Promise<
      | { ok: true; entry: { id: string; cmd: string; cwd: string; timeout: number; status: string; exitCode?: number; output: string; createdAt: number; decision: any; resultMessage?: string } }
      | { ok: false; error: string }
    > => ipcRenderer.invoke('term:status', id),
    onStatusPush: (cb: (data: { id: string; entry: any }) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, data: { id: string; entry: any }) => cb(data)
      ipcRenderer.on('term:status:push', handler)
      return () => ipcRenderer.removeListener('term:status:push', handler)
    },
    elevatedInit: (): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('term:elevated-init'),
    elevatedStatus: (): Promise<{ ok: true; running: boolean; supported: boolean }> =>
      ipcRenderer.invoke('term:elevated-status'),
    elevatedStop: (): Promise<{ ok: true }> => ipcRenderer.invoke('term:elevated-stop'),
  },
  understand: {
    scan: (
      projectRoot: string,
    ): Promise<
      | { ok: true; nodes: number; edges: number }
      | { ok: false; error: string }
    > => ipcRenderer.invoke('understand:scan', projectRoot),
    status: (
      projectRoot: string,
    ): Promise<
      | { ok: true; hasGraph: boolean; graphPath: string }
      | { ok: false; error: string }
    > => ipcRenderer.invoke('understand:status', projectRoot),
    read: (
      projectRoot: string,
      fileName: string,
    ): Promise<
      | { ok: true; data: unknown | null }
      | { ok: false; error: string }
    > => ipcRenderer.invoke('understand:read', projectRoot, fileName),
    readFile: (
      projectRoot: string,
      filePath: string,
    ): Promise<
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
    > => ipcRenderer.invoke('understand:read-file', projectRoot, filePath),
  },
  pentest: {
    index: (): Promise<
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
    > => ipcRenderer.invoke('pentest:index'),
    readSkill: (
      skillPath: string,
    ): Promise<
      | { ok: true; name: string; content: string }
      | { ok: false; error: string }
    > => ipcRenderer.invoke('pentest:read-skill', skillPath),
    toolsStatus: (): Promise<{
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
    }> => ipcRenderer.invoke('pentest:tools-status'),
    installTools: (): Promise<{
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
    }> => ipcRenderer.invoke('pentest:install-tools'),
    installOptions: (): Promise<{
      addToPath?: boolean
      installTools?: boolean
      pentestAutopilot?: boolean
      pentestToolsDir?: string
      appDir?: string
    } | null> => ipcRenderer.invoke('pentest:install-options'),
  },
  pentestLab: {
    catalog: (): Promise<
      | { ok: true; catalog: unknown }
      | { ok: false; error: string }
    > => ipcRenderer.invoke('pentest-lab:catalog'),
    envStatus: (): Promise<
      | { ok: true; status: unknown }
      | { ok: false; error: string }
    > => ipcRenderer.invoke('pentest-lab:env-status'),
    checkTools: (): Promise<
      | { ok: true; installed: Record<string, boolean> }
      | { ok: false; error: string }
    > => ipcRenderer.invoke('pentest-lab:check-tools'),
    checkToolsIds: (
      ids: string[],
    ): Promise<
      | { ok: true; installed: Record<string, boolean> }
      | { ok: false; error: string }
    > => ipcRenderer.invoke('pentest-lab:check-tools-ids', ids),
    setupDocker: (): Promise<{
      ok: boolean
      code: number | null
      log: string
      status?: unknown
    }> => ipcRenderer.invoke('pentest-lab:setup-docker'),
    labDir: (): Promise<string> => ipcRenderer.invoke('pentest-lab:lab-dir'),
    getWorkspace: (): Promise<string> => ipcRenderer.invoke('pentest-lab:get-workspace'),
    setWorkspace: (
      dir: string,
    ): Promise<{ ok: true; path: string } | { ok: false; error: string }> =>
      ipcRenderer.invoke('pentest-lab:set-workspace', dir),
    chooseWorkspace: (): Promise<
      | { ok: true; path: string }
      | { ok: false; error: string }
    > => ipcRenderer.invoke('pentest-lab:choose-workspace'),
    createWorkspace: (
      parentDir: string,
      folderName: string,
    ): Promise<
      | { ok: true; path: string; created?: boolean }
      | { ok: false; error: string }
    > => ipcRenderer.invoke('pentest-lab:create-workspace', parentDir, folderName),
    readFullLab: (): Promise<
      | { ok: true; content: string; path: string }
      | { ok: false; error: string }
    > => ipcRenderer.invoke('pentest-lab:read-fulllab'),
    openFullLab: (): Promise<
      | { ok: true; path: string }
      | { ok: false; error: string }
    > => ipcRenderer.invoke('pentest-lab:open-fulllab'),
  },
  platform: process.platform,
  audit: {
    append: (event: unknown): Promise<{ ok: true } | { ok: false; code: string; error?: string }> =>
      ipcRenderer.invoke('audit:append', event),
    tail: (n = 200): Promise<{ ok: true; lines: string[] } | { ok: false; code: string; error?: string }> =>
      ipcRenderer.invoke('audit:tail', n),
    path: (): Promise<{ ok: true; path: string } | { ok: false; error: string }> =>
      ipcRenderer.invoke('audit:path'),
    open: (): Promise<{ ok: true; path: string } | { ok: false; error: string }> =>
      ipcRenderer.invoke('audit:open'),
  },
  notify: {
    show: (
      title: string,
      body: string,
    ): Promise<{ ok: true } | { ok: false; error?: string }> =>
      ipcRenderer.invoke('notify:show', { title, body }),
  },
  auth: {
    getConfig: (): Promise<{
      required: boolean
      enabled: boolean
      apiUrl: string
      landingUrl: string
    }> => ipcRenderer.invoke('auth:getConfig'),
    getDeviceId: (): Promise<
      { ok: true; deviceId: string; hostname?: string } | { ok: false; error?: string }
    > => ipcRenderer.invoke('auth:getDeviceId'),
    executeRemoteCommand: (payload: {
      command: string
      message?: string
    }): Promise<
      | { ok: true; command: string; message?: string; logout?: boolean; quitting?: boolean }
      | { ok: false; error?: string }
    > => ipcRenderer.invoke('auth:executeRemoteCommand', payload),
  },
}

contextBridge.exposeInMainWorld('februus', api)

export type FebruusAPI = typeof api
