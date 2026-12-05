import fs from 'node:fs'
import path from 'node:path'
import { ipcMain } from 'electron'
import { assertInsideRoot, PathSandboxError } from '../../../src/lib/sandbox/pathSandbox'

const MAX_SOURCE_FILE_BYTES = 1024 * 1024
const UNDERSTAND_DIR = '.understand-anything'

function graphFilePath(projectRoot: string, fileName: string): string {
  return path.join(projectRoot, UNDERSTAND_DIR, fileName)
}

function projectRootFromGraphFile(candidate: string): string {
  return path.dirname(path.dirname(candidate))
}

function normalizeGraphPath(filePath: string, projectRoot: string): string | null {
  const rawPath = path.isAbsolute(filePath)
    ? filePath.startsWith(projectRoot)
      ? path.relative(projectRoot, filePath)
      : null
    : filePath
  if (rawPath === null) return null
  const normalized = path.normalize(rawPath)
  if (
    !normalized ||
    normalized === '.' ||
    normalized.includes('\0') ||
    normalized === '..' ||
    normalized.startsWith(`..${path.sep}`) ||
    path.isAbsolute(normalized)
  ) {
    return null
  }
  return normalized.split(path.sep).join('/')
}

function graphFilePathSet(graphFile: string, projectRoot: string): Set<string> {
  const allowed = new Set<string>()
  try {
    const raw = JSON.parse(fs.readFileSync(graphFile, 'utf-8')) as {
      nodes?: Array<Record<string, unknown>>
    }
    for (const node of raw.nodes ?? []) {
      if (typeof node.filePath !== 'string') continue
      const normalized = normalizeGraphPath(node.filePath, projectRoot)
      if (normalized) allowed.add(normalized)
    }
  } catch {
    return allowed
  }
  return allowed
}

function detectLanguage(filePath: string): string {
  const ext = path.extname(filePath).slice(1).toLowerCase()
  const byExt: Record<string, string> = {
    bash: 'bash',
    c: 'c',
    cc: 'cpp',
    cpp: 'cpp',
    cs: 'csharp',
    css: 'css',
    gd: 'gdscript',
    gdshader: 'gdshader',
    glsl: 'glsl',
    go: 'go',
    h: 'c',
    hlsl: 'hlsl',
    hpp: 'cpp',
    html: 'markup',
    java: 'java',
    js: 'javascript',
    jsx: 'jsx',
    json: 'json',
    lua: 'lua',
    md: 'markdown',
    mjs: 'javascript',
    py: 'python',
    rb: 'ruby',
    rs: 'rust',
    shader: 'shader',
    sh: 'bash',
    ts: 'typescript',
    tsx: 'tsx',
    txt: 'text',
    yaml: 'yaml',
    yml: 'yaml',
  }
  return byExt[ext] ?? 'text'
}

function sanitizeGraphNodes(raw: Record<string, unknown>, projectRoot: string): Record<string, unknown> {
  if (!Array.isArray(raw.nodes)) return raw
  raw.nodes = raw.nodes.map((node) => {
    if (typeof node !== 'object' || node === null) return node
    const n = node as Record<string, unknown>
    if (typeof n.filePath !== 'string') return node
    const abs = n.filePath
    const rel = abs.startsWith(projectRoot)
      ? abs.slice(projectRoot.length).replace(/^[\\/]/, '')
      : path.isAbsolute(abs)
        ? path.basename(abs)
        : abs
    return { ...n, filePath: rel }
  })
  return raw
}

function readGraphFile(projectRoot: string, fileName: string): unknown | null {
  const candidate = graphFilePath(projectRoot, fileName)
  if (!fs.existsSync(candidate)) return null
  try {
    const raw = JSON.parse(fs.readFileSync(candidate, 'utf-8')) as Record<string, unknown>
    const root = projectRootFromGraphFile(candidate)
    return ensureGraphLayers(sanitizeGraphNodes(raw, root))
  } catch {
    return null
  }
}

function readSourceFile(projectRoot: string, requestedPath: string) {
  if (!requestedPath || requestedPath.includes('\0')) {
    return { ok: false as const, error: 'Invalid path' }
  }
  if (path.isAbsolute(requestedPath)) {
    return { ok: false as const, error: 'Absolute paths are not allowed' }
  }

  const normalizedPath = path.normalize(requestedPath)
  if (
    normalizedPath === '.' ||
    normalizedPath.startsWith(`..${path.sep}`) ||
    normalizedPath === '..' ||
    path.isAbsolute(normalizedPath)
  ) {
    return { ok: false as const, error: 'Path must stay inside the project' }
  }

  const graphFile = graphFilePath(projectRoot, 'knowledge-graph.json')
  if (!fs.existsSync(graphFile)) {
    return { ok: false as const, error: 'No knowledge graph found. Run /understand first.' }
  }

  const root = projectRootFromGraphFile(graphFile)
  const absoluteFile = path.resolve(root, normalizedPath)
  try {
    assertInsideRoot(absoluteFile, root)
  } catch (e) {
    const msg = e instanceof PathSandboxError ? e.message : 'Path must stay inside the project'
    return { ok: false as const, error: msg }
  }

  const safeRelativePath = path.relative(root, absoluteFile).split(path.sep).join('/')
  if (!graphFilePathSet(graphFile, root).has(safeRelativePath)) {
    return { ok: false as const, error: 'File is not in the knowledge graph' }
  }

  let stat: fs.Stats
  try {
    stat = fs.statSync(absoluteFile)
  } catch {
    return { ok: false as const, error: 'File not found' }
  }

  if (!stat.isFile()) return { ok: false as const, error: 'Path is not a file' }
  if (stat.size > MAX_SOURCE_FILE_BYTES) {
    return { ok: false as const, error: 'File is too large to preview' }
  }

  const buffer = fs.readFileSync(absoluteFile)
  if (buffer.includes(0)) return { ok: false as const, error: 'Binary files cannot be previewed' }

  const content = buffer.toString('utf8')
  return {
    ok: true as const,
    data: {
      path: safeRelativePath,
      language: detectLanguage(path.relative(root, absoluteFile)),
      content,
      sizeBytes: buffer.byteLength,
      lineCount: content.length === 0 ? 0 : content.split(/\r\n|\n|\r/).length,
    },
  }
}

// ───────────────────────────────────────────────────────────────────────
// Deterministic structural scan — builds a real knowledge-graph.json without
// any LLM: files become nodes, import/require statements become "imports"
// edges. Lets the embedded dashboard render a working graph immediately.
// (The richer semantic graph still comes from the external /understand
// pipeline; this is the always-available baseline.)
// ───────────────────────────────────────────────────────────────────────

const SCAN_SKIP_DIRS = new Set([
  'node_modules', '.git', '.svn', '.hg', '__pycache__', 'dist', 'dist-electron',
  'build', 'out', '.next', '.nuxt', 'coverage', 'vendor', '.cache', '.understand-anything',
  '.venv', 'venv', 'target', '.idea', '.vscode',
  // Game engines — кэш и артефакты сборки (исходники в Assets/, Source/, scripts/)
  'Library', 'Temp', 'Logs', 'UserSettings', 'obj', 'Binaries', 'Intermediate',
  'DerivedDataCache', 'Saved', 'Build', '.godot', 'android', 'ios', 'export',
  'StreamingAssets',
])
const SCAN_CODE_EXT = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '.py',
  '.go', '.rs', '.java', '.kt', '.cs', '.rb', '.php', '.c', '.h', '.cpp', '.hpp',
  '.css', '.scss', '.html', '.json', '.yaml', '.yml', '.md', '.sql', '.sh',
  // Godot / Lua / шейдеры
  '.gd', '.gdshader', '.lua', '.shader', '.hlsl', '.glsl', '.cginc', '.usf', '.ush',
])
const SCAN_IMPORT_EXT = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.cs', '.cpp', '.h', '.hpp', '.gd', '.lua',
])
const SCAN_MAX_NODES = 5000
const SCAN_MAX_FILE_BYTES = 512 * 1024

function scanLanguage(ext: string): string {
  return detectLanguage(`x${ext}`)
}

function scanComplexity(lines: number): 'simple' | 'moderate' | 'complex' {
  if (lines < 120) return 'simple'
  if (lines < 450) return 'moderate'
  return 'complex'
}

function walkSourceFiles(projectRoot: string): string[] {
  const out: string[] = []
  const walk = (absDir: string): void => {
    if (out.length >= SCAN_MAX_NODES) return
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true })
    } catch {
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const ent of entries) {
      if (out.length >= SCAN_MAX_NODES) return
      if (ent.isDirectory()) {
        if (SCAN_SKIP_DIRS.has(ent.name)) continue
        walk(path.join(absDir, ent.name))
      } else if (ent.isFile()) {
        const ext = path.extname(ent.name).toLowerCase()
        if (!SCAN_CODE_EXT.has(ext)) continue
        out.push(path.join(absDir, ent.name))
      }
    }
  }
  walk(projectRoot)
  return out
}

function resolveImport(fromAbs: string, spec: string, nodeSet: Set<string>, projectRoot: string): string | null {
  let normalized = spec.trim()
  // Godot: res://path/to/file.gd
  if (normalized.startsWith('res://')) {
    const rel = normalized.slice('res://'.length).split(path.sep).join('/')
    if (nodeSet.has(rel)) return rel
    for (const ext of ['', '.gd', '.tscn', '.cs']) {
      if (nodeSet.has(rel + ext)) return rel + ext
    }
    return null
  }
  // HTML often uses src="js/app.js" without a leading ./
  if (!normalized.startsWith('.') && !normalized.startsWith('/') && !normalized.includes(':')) {
    normalized = './' + normalized
  }
  if (!normalized.startsWith('.')) return null
  const baseDir = path.dirname(fromAbs)
  const candidates: string[] = []
  const exts = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '.html', '.css', '.cs', '.gd', '.cpp', '.h']
  for (const e of exts) candidates.push(path.resolve(baseDir, normalized + e))
  for (const e of exts.filter(Boolean)) candidates.push(path.resolve(baseDir, normalized, 'index' + e))
  for (const abs of candidates) {
    const rel = path.relative(projectRoot, abs).split(path.sep).join('/')
    if (nodeSet.has(rel)) return rel
  }
  return null
}

function extractHtmlRefs(content: string): string[] {
  const specs = new Set<string>()
  const patterns = [
    /<script[^>]+src=["']([^"']+)["']/gi,
    /<link[^>]+href=["']([^"']+)["']/gi,
  ]
  for (const re of patterns) {
    let m: RegExpExecArray | null
    while ((m = re.exec(content)) !== null) specs.add(m[1])
  }
  return [...specs]
}

function addEdge(
  edges: Array<Record<string, unknown>>,
  seenEdge: Set<string>,
  source: string,
  target: string,
  type: 'imports' | 'calls' | 'extends' | 'contains' = 'imports',
): void {
  if (!target || target === source) return
  const key = `${source}->${target}`
  if (seenEdge.has(key)) return
  seenEdge.add(key)
  const weight = type === 'contains' ? 0.3 : type === 'calls' ? 0.8 : type === 'extends' ? 0.9 : 0.5
  edges.push({ source, target, type, direction: 'forward', weight })
}

/** Dashboard requires non-empty `layers` — without them the graph canvas stays blank. */
function buildScanLayers(nodes: Array<{ id: string; type: string; filePath?: string }>): Array<Record<string, unknown>> {
  const layerMap = new Map<string, string[]>()

  for (const node of nodes) {
    if (node.type !== 'file') continue
    const fp = (node.filePath ?? node.id).replace(/\\/g, '/')
    const segments = fp.split('/').filter(Boolean)
    const layerName = segments.length > 1 ? segments[0] : 'Root'
    const arr = layerMap.get(layerName) ?? []
    arr.push(node.id)
    layerMap.set(layerName, arr)
  }

  if (layerMap.size === 0) {
    const ids = nodes.filter((n) => n.type === 'file').map((n) => n.id)
    if (ids.length) layerMap.set('Project', ids)
  }

  return [...layerMap.entries()].map(([name, nodeIds]) => ({
    id: `layer:${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    name,
    description: `${name} — ${nodeIds.length} files`,
    nodeIds,
  }))
}

function ensureGraphLayers(raw: Record<string, unknown>): Record<string, unknown> {
  const layers = raw.layers
  if (Array.isArray(layers) && layers.length > 0) return raw
  const nodes = raw.nodes
  if (!Array.isArray(nodes) || nodes.length === 0) return raw
  return { ...raw, layers: buildScanLayers(nodes as Array<{ id: string; type: string; filePath?: string }>) }
}

function extractImports(content: string): string[] {
  const specs = new Set<string>()
  const patterns = [
    /import\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /export\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /require\(\s*['"]([^'"]+)['"]\s*\)/g,
    /import\(\s*['"]([^'"]+)['"]\s*\)/g,
    /#include\s+[<"]([^>"]+)[>"]/g,
    /(?:extends|preload|load)\s*\(\s*["']([^"']+)["']\s*\)/g,
    /extends\s+["']([^"']+)["']/g,
  ]
  for (const re of patterns) {
    let m: RegExpExecArray | null
    while ((m = re.exec(content)) !== null) specs.add(m[1])
  }
  return [...specs]
}

// ───────────────────────────────────────────────────────────────────────
// Semantic enrichment (still no LLM): symbols, doc summaries, role tags and
// typed edges (contains / calls / extends) so `graph_query search/explain`
// can answer «как работает X» from the graph instead of re-reading files.
// ───────────────────────────────────────────────────────────────────────

type SymbolKind = 'function' | 'class' | 'interface' | 'type' | 'constant' | 'component'
interface SymbolInfo {
  name: string
  kind: SymbolKind
  extendsNames: string[]
}

const SCAN_SYMBOL_EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.cs', '.gd'])
const MAX_SYMBOLS_PER_FILE = 12
const MAX_SYMBOL_NODES = 3000

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Первая осмысленная строка из шапки файла: JSDoc / // / # / python docstring. */
function firstDocSummary(content: string): string {
  const block = content.match(/^\s*\/\*\*?([\s\S]*?)\*\//)
  if (block) {
    const text = block[1]
      .split('\n')
      .map((l) => l.replace(/^\s*\*?\s?/, '').trim())
      .filter((l) => l && !l.startsWith('@'))
      .join(' ')
      .trim()
    if (text) return text.slice(0, 200)
  }
  const head = content.split(/\r?\n/).slice(0, 6)
  const line = head.find((l) => /^\s*(\/\/|#)\s*\S/.test(l) && !/^\s*(\/\/|#)!/.test(l))
  if (line) return line.replace(/^\s*(\/\/|#)\s?/, '').trim().slice(0, 200)
  const py = content.match(/^\s*(?:"""|''')([\s\S]*?)(?:"""|''')/)
  if (py) {
    const first = py[1].trim().split('\n')[0].trim()
    if (first) return first.slice(0, 200)
  }
  return ''
}

function extractSymbols(content: string, ext: string): SymbolInfo[] {
  const out: SymbolInfo[] = []
  const seen = new Set<string>()
  const add = (name: string, kind: SymbolKind, extendsNames: string[] = []) => {
    if (!name || seen.has(name) || out.length >= MAX_SYMBOLS_PER_FILE) return
    seen.add(name)
    out.push({ name, kind, extendsNames })
  }

  if (ext === '.py') {
    const re = /^[ \t]*(?:async[ \t]+)?(def|class)[ \t]+([A-Za-z_]\w*)/gm
    let m: RegExpExecArray | null
    while ((m = re.exec(content)) !== null) add(m[2], m[1] === 'class' ? 'class' : 'function')
    return out
  }

  if (ext === '.cs') {
    const re =
      /(?:^|\s)(?:public|private|protected|internal|static|partial|abstract|sealed|\s)*\s*(?:class|struct|interface|enum)\s+([A-Za-z_]\w*)(?:\s*:\s*([A-Za-z_][\w.,\s]*))?/gm
    let m: RegExpExecArray | null
    while ((m = re.exec(content)) !== null) {
      const kind = /interface/.test(m[0]) ? 'interface' : /enum/.test(m[0]) ? 'type' : 'class'
      const extendsNames = m[2]
        ? m[2]
            .split(',')
            .map((s) => s.trim().split('.').pop() ?? s.trim())
            .filter(Boolean)
        : []
      add(m[1], kind, extendsNames)
    }
    return out
  }

  if (ext === '.gd') {
    const re = /^(?:func|class_name)\s+([A-Za-z_]\w*)/gm
    let m: RegExpExecArray | null
    while ((m = re.exec(content)) !== null) add(m[1], m[0].startsWith('class_name') ? 'class' : 'function')
    return out
  }

  const isComponentName = (name: string) =>
    (ext === '.tsx' || ext === '.jsx') && /^[A-Z][A-Za-z0-9]*$/.test(name) && /[a-z]/.test(name)

  const patterns: Array<[RegExp, SymbolKind]> = [
    [/export\s+(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/g, 'function'],
    [/export\s+(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)(?:\s+extends\s+([A-Za-z_$][\w$.]*))?/g, 'class'],
    [/export\s+interface\s+([A-Za-z_$][\w$]*)/g, 'interface'],
    [/export\s+type\s+([A-Za-z_$][\w$]*)/g, 'type'],
    [/export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g, 'constant'],
  ]
  for (const [re, kind] of patterns) {
    let m: RegExpExecArray | null
    while ((m = re.exec(content)) !== null) {
      const name = m[1]
      const extendsNames = kind === 'class' && m[2] ? [m[2]] : []
      const k: SymbolKind =
        (kind === 'constant' || kind === 'function') && isComponentName(name) ? 'component' : kind
      add(name, k, extendsNames)
    }
  }
  return out
}

function inferRoleTags(rel: string, symbols: SymbolInfo[]): string[] {
  const tags = new Set<string>()
  const p = rel.toLowerCase()
  if (/\.test\.|\.spec\.|__tests__\//.test(p)) tags.add('test')
  if (/\.d\.ts$/.test(p) || /(?:^|\/)types?(?:\/|\.|$)/.test(p)) tags.add('types')
  if (/(?:^|\/)hooks?\//.test(p) || symbols.some((s) => /^use[A-Z]/.test(s.name))) tags.add('hook')
  if (/store|zustand|redux|(?:^|\/)context\//.test(p)) tags.add('state')
  if (/(?:^|\/)electron\/|(?:^|\/)main\.(ts|js)$|preload\./.test(p)) tags.add('electron')
  if (/ipc|bridge/.test(p)) tags.add('ipc')
  if (/(?:^|\/)(?:utils?|helpers?|lib)\//.test(p)) tags.add('util')
  if (/config|\.json$|\.ya?ml$/.test(p)) tags.add('config')
  if (/(?:^|\/)(?:routes?|api|server)(?:\/|\.)/.test(p)) tags.add('api')
  if (/\.css$|\.scss$|style/.test(p)) tags.add('style')
  if (/(?:^|\/)assets\//i.test(p) || /(?:^|\/)scripts?\//i.test(p)) tags.add('game')
  if (/\.cs$|(?:^|\/)source\//i.test(p)) tags.add('game')
  if (/\.gd$|project\.godot$/i.test(p)) tags.add('godot')
  if (symbols.some((s) => s.kind === 'component') || /components?\//.test(p)) tags.add('ui')
  return [...tags]
}

const SYMBOL_KIND_LABEL: Record<SymbolKind, string> = {
  function: 'функция',
  class: 'класс',
  interface: 'интерфейс',
  type: 'тип',
  constant: 'константа/значение',
  component: 'React-компонент',
}

/** Symbol kinds from the scanner → valid KnowledgeGraph NodeType (schema.ts). */
const SYMBOL_KIND_TO_NODE_TYPE: Record<SymbolKind, string> = {
  function: 'function',
  class: 'class',
  interface: 'class',
  type: 'concept',
  constant: 'concept',
  component: 'function',
}

function buildFileSummary(
  lang: string,
  lines: number,
  doc: string,
  symbols: SymbolInfo[],
): string {
  const parts: string[] = []
  if (doc) parts.push(doc)
  if (symbols.length) {
    const names = symbols.slice(0, 6).map((s) => s.name).join(', ')
    parts.push(`Экспортирует: ${names}${symbols.length > 6 ? '…' : ''}`)
  }
  parts.push(`${lang} • ${lines} строк`)
  return parts.join(' — ').slice(0, 300)
}

interface ImportBinding {
  spec: string
  names: string[]
}

function extractImportBindings(content: string): ImportBinding[] {
  const out: ImportBinding[] = []
  const re = /import\s+([^'";]+?)\s+from\s+['"]([^'"]+)['"]/g
  let m: RegExpExecArray | null
  while ((m = re.exec(content)) !== null) {
    const clause = m[1].trim()
    const spec = m[2]
    const names: string[] = []
    if (!clause.startsWith('{') && !clause.startsWith('*')) {
      const def = clause.match(/^([A-Za-z_$][\w$]*)/)
      if (def) names.push(def[1])
    }
    const braces = clause.match(/\{([^}]*)\}/)
    if (braces) {
      for (const part of braces[1].split(',')) {
        const name = part.trim().split(/\s+as\s+/).pop()?.trim()
        if (name && /^[A-Za-z_$][\w$]*$/.test(name)) names.push(name)
      }
    }
    const star = clause.match(/\*\s+as\s+([A-Za-z_$][\w$]*)/)
    if (star) names.push(star[1])
    out.push({ spec, names })
  }
  return out
}

/** imports → calls (вызов/JSX) или extends (наследование), если видно по коду. */
function classifyEdgeType(content: string, names: string[]): 'imports' | 'calls' | 'extends' {
  for (const n of names) {
    if (new RegExp(`\\bextends\\s+${escapeRe(n)}\\b`).test(content)) return 'extends'
  }
  for (const n of names) {
    if (new RegExp(`(?:^|[^.\\w])${escapeRe(n)}\\s*\\(`).test(content)) return 'calls'
    if (new RegExp(`<${escapeRe(n)}[\\s/>]`).test(content)) return 'calls'
  }
  return 'imports'
}

function detectFrameworks(projectRoot: string): string[] {
  const fw = new Set<string>()
  try {
    if (fs.existsSync(path.join(projectRoot, 'ProjectSettings', 'ProjectVersion.txt'))) {
      fw.add('Unity')
    }
    if (fs.existsSync(path.join(projectRoot, 'project.godot'))) {
      fw.add('Godot')
    }
    const entries = fs.readdirSync(projectRoot)
    if (entries.some((e) => e.endsWith('.uproject'))) fw.add('Unreal Engine')
  } catch {
    /* ignore */
  }
  try {
    const pkgPath = path.join(projectRoot, 'package.json')
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as {
        dependencies?: Record<string, string>
        devDependencies?: Record<string, string>
      }
      const deps = { ...pkg.dependencies, ...pkg.devDependencies }
      const map: Record<string, string> = {
        react: 'React', vue: 'Vue', svelte: 'Svelte', next: 'Next.js',
        '@angular/core': 'Angular', electron: 'Electron', express: 'Express',
        vite: 'Vite', tailwindcss: 'Tailwind', phaser: 'Phaser', pixi: 'PixiJS',
      }
      for (const [dep, label] of Object.entries(map)) if (deps[dep]) fw.add(label)
    }
  } catch {
    /* ignore */
  }
  return [...fw]
}

function scanProject(projectRoot: string): { ok: true; nodes: number; edges: number } | { ok: false; error: string } {
  if (!projectRoot || !fs.existsSync(projectRoot)) {
    return { ok: false as const, error: 'Project not found' }
  }
  const absFiles = walkSourceFiles(projectRoot)
  if (absFiles.length === 0) {
    const hints: string[] = []
    try {
      if (fs.existsSync(path.join(projectRoot, 'ProjectSettings'))) {
        hints.push('Unity: открой корень проекта (где Assets/ и ProjectSettings/), не папку build/')
      }
      if (fs.existsSync(path.join(projectRoot, 'project.godot'))) {
        hints.push('Godot: скрипты .gd в папке проекта будут включены')
      }
      if (fs.readdirSync(projectRoot).some((e) => e.endsWith('.uproject'))) {
        hints.push('Unreal: исходники обычно в Source/ (*.cpp, *.h)')
      }
    } catch {
      /* ignore */
    }
    const hint = hints.length ? ` ${hints.join('. ')}.` : ''
    return {
      ok: false as const,
      error:
        `No source files found to scan.${hint} Поддерживаются: .cs, .gd, .cpp, .ts, .js, .py и др. — не бинарные ассеты.`,
    }
  }

  const relOf = (abs: string) => path.relative(projectRoot, abs).split(path.sep).join('/')
  const nodeSet = new Set(absFiles.map(relOf))

  const languages = new Set<string>()
  const nodes: Array<Record<string, unknown>> = []
  const edges: Array<Record<string, unknown>> = []
  const seenEdge = new Set<string>()
  let symbolNodeCount = 0

  for (const abs of absFiles) {
    const rel = relOf(abs)
    const ext = path.extname(abs).toLowerCase()
    const lang = scanLanguage(ext)
    languages.add(lang)

    let content = ''
    let tooBig = false
    try {
      const st = fs.statSync(abs)
      if (st.size > SCAN_MAX_FILE_BYTES) tooBig = true
      else content = fs.readFileSync(abs, 'utf-8')
    } catch {
      /* ignore */
    }

    let lines = 0
    for (let i = 0; i < content.length; i++) if (content.charCodeAt(i) === 0x0a) lines++

    const symbols = !tooBig && SCAN_SYMBOL_EXT.has(ext) ? extractSymbols(content, ext) : []
    const doc = !tooBig ? firstDocSummary(content) : ''
    const tags = [lang, ...inferRoleTags(rel, symbols)]

    nodes.push({
      id: rel,
      type: 'file',
      name: path.basename(rel),
      filePath: rel,
      summary: buildFileSummary(lang, lines, doc, symbols),
      tags: [...new Set(tags)],
      complexity: scanComplexity(lines),
    })

    // Symbol child nodes + `contains` edges (capped to keep the graph light).
    for (const sym of symbols) {
      if (symbolNodeCount >= MAX_SYMBOL_NODES) break
      const symId = `${rel}#${sym.name}`
      const extendsNote = sym.extendsNames.length ? ` extends ${sym.extendsNames.join(', ')}` : ''
      const nodeType = SYMBOL_KIND_TO_NODE_TYPE[sym.kind]
      const symTags = new Set([lang, sym.kind])
      if (sym.kind === 'component') symTags.add('ui')
      nodes.push({
        id: symId,
        type: nodeType,
        name: sym.name,
        filePath: rel,
        summary: `${SYMBOL_KIND_LABEL[sym.kind]} в ${path.basename(rel)}${extendsNote}`,
        tags: [...symTags],
        complexity: 'simple',
      })
      addEdge(edges, seenEdge, rel, symId, 'contains')
      symbolNodeCount++
    }

    // File→file edges, typed by how the import is actually used.
    if (ext === '.html' || ext === '.htm') {
      for (const spec of extractHtmlRefs(content)) {
        const target = resolveImport(abs, spec, nodeSet, projectRoot)
        if (target) addEdge(edges, seenEdge, rel, target, 'imports')
      }
    } else if (SCAN_IMPORT_EXT.has(ext) && !tooBig) {
      const bindings = extractImportBindings(content)
      const handled = new Set(bindings.map((b) => b.spec))
      for (const { spec, names } of bindings) {
        const target = resolveImport(abs, spec, nodeSet, projectRoot)
        if (!target) continue
        addEdge(edges, seenEdge, rel, target, classifyEdgeType(content, names))
      }
      // Side-effect / require / dynamic imports without named bindings.
      for (const spec of extractImports(content)) {
        if (handled.has(spec)) continue
        const target = resolveImport(abs, spec, nodeSet, projectRoot)
        if (target) addEdge(edges, seenEdge, rel, target, 'imports')
      }
    }
  }

  const layers = buildScanLayers(nodes as Array<{ id: string; type: string; filePath?: string }>)
  const fileCount = nodes.filter((n) => n.type === 'file').length
  const symbolCount = nodes.length - fileCount

  let projectName = path.basename(projectRoot)
  try {
    const pkgPath = path.join(projectRoot, 'package.json')
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as { name?: string }
      if (pkg.name) projectName = pkg.name
    }
  } catch {
    /* ignore */
  }

  const graph = {
    version: '1.0.0',
    kind: 'codebase' as const,
    project: {
      name: projectName,
      languages: [...languages],
      frameworks: detectFrameworks(projectRoot),
      description: `Структурный граф (${fileCount} файлов, ${symbolCount} символов, ${edges.length} связей, ${layers.length} слоёв) — построен Februus без LLM.`,
      analyzedAt: new Date().toISOString(),
      gitCommitHash: '',
    },
    nodes,
    edges,
    layers,
    tour: [],
  }

  const dir = path.join(projectRoot, UNDERSTAND_DIR)
  try {
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'knowledge-graph.json'), JSON.stringify(graph, null, 2), 'utf-8')
  } catch (e) {
    return { ok: false as const, error: e instanceof Error ? e.message : String(e) }
  }
  return { ok: true as const, nodes: nodes.length, edges: edges.length }
}

export function registerUnderstandIPC(): void {
  ipcMain.handle('understand:scan', async (_e, projectRoot: string) => {
    if (!projectRoot) return { ok: false as const, error: 'No project open' }
    try {
      return scanProject(projectRoot)
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : String(e) }
    }
  })

  ipcMain.handle('understand:status', async (_e, projectRoot: string) => {
    if (!projectRoot) return { ok: false as const, error: 'No project open' }
    const graphPath = graphFilePath(projectRoot, 'knowledge-graph.json')
    return {
      ok: true as const,
      hasGraph: fs.existsSync(graphPath),
      graphPath,
    }
  })

  ipcMain.handle(
    'understand:read',
    async (_e, projectRoot: string, fileName: string) => {
      if (!projectRoot) return { ok: false as const, error: 'No project open' }
      const allowed = [
        'knowledge-graph.json',
        'domain-graph.json',
        'diff-overlay.json',
        'meta.json',
        'config.json',
      ]
      if (!allowed.includes(fileName)) {
        return { ok: false as const, error: 'Unknown file' }
      }

      if (fileName === 'config.json') {
        const data = readGraphFile(projectRoot, fileName)
        return { ok: true as const, data: data ?? { autoUpdate: false, outputLanguage: 'en' } }
      }

      const data = readGraphFile(projectRoot, fileName)
      if (data === null) {
        if (fileName === 'knowledge-graph.json') {
          return { ok: false as const, error: 'No knowledge graph found. Run /understand first.' }
        }
        return { ok: true as const, data: null }
      }
      return { ok: true as const, data }
    },
  )

  ipcMain.handle(
    'understand:read-file',
    async (_e, projectRoot: string, filePath: string) => {
      if (!projectRoot) return { ok: false as const, error: 'No project open' }
      const result = readSourceFile(projectRoot, filePath)
      if (!result.ok) return result
      return { ok: true as const, data: result.data }
    },
  )
}
