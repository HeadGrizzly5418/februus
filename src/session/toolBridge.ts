import type { ToolCall } from '../agent'

/** Map native tool names → legacy executeTool kinds. */
export function nativeToLegacyToolCall(
  name: string,
  args: Record<string, unknown>,
): ToolCall {
  const str = (v: unknown) => (v == null ? '' : String(v))
  // Weak/local models often use file/filepath instead of schema field `path`.
  const toolPath = (a: Record<string, unknown>) =>
    str(a.path ?? a.file ?? a.filename ?? a.filepath ?? a.file_path)
  switch (name) {
    case 'list_files':
      // path is OPTIONAL — empty = workspace root. Previously this dropped
      // args.path, so every call listed root and the agent could never
      // inspect a subdirectory (e.g. the project it had just created).
      {
        const path = toolPath(args)
        return path ? { kind: 'list', path } : { kind: 'list' }
      }
    case 'read_file':
      return { kind: 'read', path: toolPath(args) }
    case 'search_workspace': {
      const globRaw = args.glob ?? args.file_glob ?? args.pattern
      const glob = globRaw != null ? String(globRaw).trim() : ''
      return {
        kind: 'search',
        query: str(args.query),
        glob: glob || undefined,
      }
    }
    case 'find_files': {
      const pattern = str(args.pattern ?? args.query ?? args.glob)
      const globRaw = args.glob ?? args.file_glob
      const glob = globRaw != null ? String(globRaw).trim() : ''
      return {
        kind: 'find_files',
        pattern,
        glob: glob && glob !== pattern ? glob : undefined,
      }
    }
    case 'find_symbol':
      return { kind: 'find_symbol', name: str(args.name) }
    case 'write_file':
      return { kind: 'create', path: toolPath(args), content: str(args.content) }
    case 'str_replace': {
      // Real in-place replacement. Ollama / weak models often send `old`/`new`
      // or `count` (task id) instead of schema names — normalize here.
      const taskIdRaw = args.task_id ?? args.taskId ?? args.count
      let taskId: number | undefined
      if (typeof taskIdRaw === 'number' && Number.isFinite(taskIdRaw)) {
        taskId = taskIdRaw
      } else if (taskIdRaw != null && String(taskIdRaw).trim() !== '') {
        const n = parseInt(String(taskIdRaw), 10)
        if (Number.isFinite(n)) taskId = n
      }
      return {
        kind: 'replace',
        path: toolPath(args),
        old: str(
          args.old_string ?? args.old ?? args.from ?? args.find,
        ),
        new: str(
          args.new_string ?? args.new ?? args.to ?? args.replace,
        ),
        taskId,
      }
    }
    case 'delete_path':
      return { kind: 'delete', path: toolPath(args) }
    case 'finish_task':
      return { kind: 'finish', text: str(args.summary) || 'done' }
    case 'run_command':
      return { kind: 'shell', command: str(args.command) }
    case 'open_url':
      return { kind: 'open_url', url: str(args.url ?? args.href ?? args.link) }
    // Memory + Skills — these HAVE executors in agentTools but were never
    // bridged, so they returned "Unknown tool".
    case 'memory_save':
      return { kind: 'memory_save', key: str(args.key), content: str(args.content) }
    case 'memory_recall':
      return { kind: 'memory_recall', key: str(args.key) }
    case 'skill_save':
      return {
        kind: 'skill_save',
        name: str(args.name),
        category: str(args.category),
        tags: Array.isArray(args.tags) ? (args.tags as unknown[]).map(str) : [],
        description: str(args.description),
        body: str(args.body),
      }
    case 'skill_update':
      return {
        kind: 'skill_update',
        name: str(args.name),
        category: str(args.category),
        body: str(args.body ?? args.patch),
      }
    case 'skill_list':
      return args.category
        ? { kind: 'skill_list', category: str(args.category) }
        : { kind: 'skill_list' }
    case 'graph_query': {
      const action = str(args.action) as 'overview' | 'search' | 'neighbors' | 'path' | 'explain'
      return {
        kind: 'graph_query',
        action: action || 'overview',
        query: args.query != null ? str(args.query) : undefined,
        node: args.node != null ? str(args.node) : undefined,
        from: args.from != null ? str(args.from) : undefined,
        to: args.to != null ? str(args.to) : undefined,
      }
    }
    default:
      return { kind: 'note', text: `Unknown tool: ${name}` }
  }
}
