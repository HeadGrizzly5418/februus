/**
 * Knowledge graph loader + compact context + agent query helpers.
 * Data: `.understand-anything/knowledge-graph.json` via IPC.
 */

export interface GraphNode {
  id: string
  type: string
  name?: string
  filePath?: string
  summary?: string
  tags?: string[]
}

export interface GraphEdge {
  source: string
  target: string
  type?: string
}

export interface KnowledgeGraphLite {
  project: {
    name?: string
    description?: string
    languages?: string[]
    frameworks?: string[]
    analyzedAt?: string
  }
  nodes: GraphNode[]
  edges: GraphEdge[]
  layers?: Array<{ id: string; name: string; description?: string; nodeIds: string[] }>
}

export type GraphQueryAction = 'overview' | 'search' | 'neighbors' | 'path' | 'explain'

export interface GraphQueryArgs {
  action: GraphQueryAction
  query?: string
  node?: string
  from?: string
  to?: string
  limit?: number
}

export async function loadProjectGraph(projectRoot: string): Promise<KnowledgeGraphLite | null> {
  const api = window.februus?.understand
  if (!api || !projectRoot) return null
  try {
    const res = await api.read(projectRoot, 'knowledge-graph.json')
    if (!res.ok || !res.data) return null
    const raw = res.data as Record<string, unknown>
    const nodes = Array.isArray(raw.nodes) ? (raw.nodes as GraphNode[]) : []
    const edges = Array.isArray(raw.edges) ? (raw.edges as GraphEdge[]) : []
    const project = (raw.project as KnowledgeGraphLite['project']) ?? {}
    const layers = Array.isArray(raw.layers)
      ? (raw.layers as KnowledgeGraphLite['layers'])
      : undefined
    if (nodes.length === 0) return null
    return { project, nodes, edges, layers }
  } catch {
    return null
  }
}

function normPath(s: string): string {
  return s.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase()
}

export function resolveNodeId(graph: KnowledgeGraphLite, hint: string): string | null {
  const q = hint.trim()
  if (!q) return null
  const nq = normPath(q)
  for (const n of graph.nodes) {
    if (n.id === q || n.id.toLowerCase() === nq) return n.id
    if (n.filePath && normPath(n.filePath) === nq) return n.id
    if (n.name && n.name.toLowerCase() === nq) return n.id
    if (n.id.toLowerCase().endsWith('/' + nq) || n.id.toLowerCase().endsWith(nq)) return n.id
  }
  return null
}

function nodeLabel(n: GraphNode): string {
  const isFile = n.type === 'file' || !n.name || n.id === n.filePath
  // Symbol nodes share their file's filePath, so include the symbol name and
  // its kind — otherwise search/explain results would only show the file path.
  const head = isFile
    ? (n.filePath ?? n.id)
    : `${n.name} [${n.type}] · ${n.filePath ?? n.id}`
  const sum = n.summary?.trim()
  return sum ? `${head} — ${sum}` : head
}

function topConnected(graph: KnowledgeGraphLite, limit: number): Array<{ id: string; degree: number }> {
  const deg = new Map<string, number>()
  for (const e of graph.edges) {
    // Skip structural `contains` edges — otherwise symbol-heavy files dominate
    // the hub list instead of real dependency hubs.
    if (e.type === 'contains') continue
    deg.set(e.source, (deg.get(e.source) ?? 0) + 1)
    deg.set(e.target, (deg.get(e.target) ?? 0) + 1)
  }
  return [...deg.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([id, degree]) => ({ id, degree }))
}

/** Compact graph summary for system prompt (~2k chars). */
export function formatGraphContextSummary(graph: KnowledgeGraphLite, maxChars = 2400): string {
  const p = graph.project
  const lines: string[] = [
    '## Карта проекта (knowledge graph)',
    `Проект: ${p.name ?? 'unknown'} · узлов: ${graph.nodes.length} · связей: ${graph.edges.length}`,
  ]
  if (p.description?.trim()) lines.push(p.description.trim())
  if (p.languages?.length) lines.push(`Языки: ${p.languages.join(', ')}`)
  if (p.frameworks?.length) lines.push(`Фреймворки: ${p.frameworks.join(', ')}`)
  lines.push('')
  lines.push('Самые связанные файлы (hub):')
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]))
  for (const { id, degree } of topConnected(graph, 12)) {
    const n = nodeById.get(id)
    if (!n) continue
    lines.push(`- [${degree}] ${nodeLabel(n)}`)
  }
  if (graph.layers?.length) {
    lines.push('')
    lines.push('Слои:')
    for (const layer of graph.layers.slice(0, 8)) {
      lines.push(`- ${layer.name} (${layer.nodeIds.length} узлов)`)
    }
  }
  lines.push('')
  lines.push(
    'Используй tool `graph_query` (overview / search / neighbors / explain / path) для деталей. ' +
      'Для «как работает X» — `explain` по файлу или символу (`file.ts#name`). ' +
      'Файл: `.understand-anything/knowledge-graph.json`.',
  )
  let text = lines.join('\n')
  if (text.length > maxChars) text = text.slice(0, maxChars - 20) + '\n… (обрезано)'
  return text
}

function bfsPath(graph: KnowledgeGraphLite, fromId: string, toId: string): string[] | null {
  if (fromId === toId) return [fromId]
  const adj = new Map<string, string[]>()
  for (const e of graph.edges) {
    if (!adj.has(e.source)) adj.set(e.source, [])
    adj.get(e.source)!.push(e.target)
    if (!adj.has(e.target)) adj.set(e.target, [])
    adj.get(e.target)!.push(e.source)
  }
  const queue: Array<{ id: string; path: string[] }> = [{ id: fromId, path: [fromId] }]
  const seen = new Set<string>([fromId])
  while (queue.length > 0) {
    const { id, path } = queue.shift()!
    if (id === toId) return path
    for (const nb of adj.get(id) ?? []) {
      if (seen.has(nb)) continue
      seen.add(nb)
      queue.push({ id: nb, path: [...path, nb] })
    }
  }
  return null
}

export function executeGraphQuery(graph: KnowledgeGraphLite, args: GraphQueryArgs): string {
  const limit = Math.min(Math.max(args.limit ?? 20, 1), 40)
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]))

  switch (args.action) {
    case 'overview': {
      const lines = [
        `[graph_query overview] ${graph.project.name ?? 'project'}: ${graph.nodes.length} nodes, ${graph.edges.length} edges`,
      ]
      if (graph.project.description) lines.push(graph.project.description)
      for (const { id, degree } of topConnected(graph, limit)) {
        const n = nodeById.get(id)
        if (n) lines.push(`  hub ${degree}× ${nodeLabel(n)}`)
      }
      return lines.join('\n')
    }
    case 'search': {
      const q = (args.query ?? '').trim().toLowerCase()
      if (!q) return '[graph_query search] Укажите query.'
      const hits = graph.nodes
        .filter((n) => {
          const hay = [n.id, n.name, n.filePath, n.summary, ...(n.tags ?? [])]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
          return hay.includes(q)
        })
        .slice(0, limit)
      if (hits.length === 0) return `[graph_query search] "${args.query}" — совпадений нет.`
      return `[graph_query search] ${hits.length} hit(s):\n${hits.map((n) => `  • ${nodeLabel(n)}`).join('\n')}`
    }
    case 'neighbors': {
      const nodeId = resolveNodeId(graph, args.node ?? args.query ?? '')
      if (!nodeId) return `[graph_query neighbors] Узел не найден: ${args.node ?? args.query ?? ''}`
      const n = nodeById.get(nodeId)
      const out = graph.edges.filter((e) => e.source === nodeId)
      const inc = graph.edges.filter((e) => e.target === nodeId)
      const lines = [`[graph_query neighbors] ${nodeLabel(n ?? { id: nodeId, type: 'file' })}`]
      for (const e of out.slice(0, limit)) {
        const t = nodeById.get(e.target)
        lines.push(`  → ${e.type ?? 'link'} → ${t ? nodeLabel(t) : e.target}`)
      }
      for (const e of inc.slice(0, limit)) {
        const s = nodeById.get(e.source)
        lines.push(`  ← ${e.type ?? 'link'} ← ${s ? nodeLabel(s) : e.source}`)
      }
      if (out.length + inc.length > limit * 2) lines.push(`  … (показано ${limit} на направление)`)
      return lines.join('\n')
    }
    case 'explain': {
      const nodeId = resolveNodeId(graph, args.node ?? args.query ?? '')
      if (!nodeId) return `[graph_query explain] Узел не найден: ${args.node ?? args.query ?? ''}`
      const target = nodeById.get(nodeId)!

      const children = graph.edges
        .filter((e) => e.source === nodeId && e.type === 'contains')
        .map((e) => nodeById.get(e.target))
        .filter((n): n is GraphNode => !!n)

      const insideIds = new Set<string>([nodeId, ...children.map((c) => c.id)])
      const connectedIds = new Set<string>()
      const rels: GraphEdge[] = []
      for (const e of graph.edges) {
        if (e.type === 'contains') continue
        const srcIn = insideIds.has(e.source)
        const tgtIn = insideIds.has(e.target)
        if (srcIn && !tgtIn) {
          connectedIds.add(e.target)
          rels.push(e)
        } else if (tgtIn && !srcIn) {
          connectedIds.add(e.source)
          rels.push(e)
        }
      }
      const connected = [...connectedIds]
        .map((id) => nodeById.get(id))
        .filter((n): n is GraphNode => !!n)
        .slice(0, limit)
      const layer = graph.layers?.find((l) => l.nodeIds.includes(nodeId))

      const lines: string[] = [
        `[graph_query explain] ${target.name ?? target.id} (${target.type})`,
        `файл: ${target.filePath ?? target.id}`,
      ]
      if (target.summary?.trim()) lines.push(`суть: ${target.summary.trim()}`)
      if (target.tags?.length) lines.push(`теги: ${target.tags.join(', ')}`)
      if (layer) lines.push(`слой: ${layer.name}${layer.description ? ` — ${layer.description}` : ''}`)
      if (children.length) {
        lines.push('', `внутри (${children.length}):`)
        for (const c of children.slice(0, limit)) lines.push(`  • ${c.name ?? c.id} (${c.type})`)
      }
      if (connected.length) {
        lines.push('', `связано с (${connectedIds.size}):`)
        for (const c of connected) lines.push(`  • ${nodeLabel(c)}`)
      }
      if (rels.length) {
        lines.push('', 'связи:')
        for (const e of rels.slice(0, limit)) {
          const s = nodeById.get(e.source)
          const t = nodeById.get(e.target)
          lines.push(`  ${s?.name ?? e.source} --[${e.type ?? 'link'}]--> ${t?.name ?? e.target}`)
        }
      }
      lines.push(
        '',
        'Объясни словами: назначение, поток данных (вход → обработка → выход), как взаимодействует со связанными узлами. Ссылайся на файлы.',
      )
      return lines.join('\n')
    }
    case 'path': {
      const fromId = resolveNodeId(graph, args.from ?? '')
      const toId = resolveNodeId(graph, args.to ?? '')
      if (!fromId || !toId) {
        return `[graph_query path] Узлы не найдены (from=${args.from ?? ''}, to=${args.to ?? ''})`
      }
      const path = bfsPath(graph, fromId, toId)
      if (!path?.length) return `[graph_query path] Путь не найден.`
      return `[graph_query path] ${path.length} hop(s):\n${path
        .map((id, i) => `  ${i + 1}. ${nodeById.get(id) ? nodeLabel(nodeById.get(id)!) : id}`)
        .join('\n')}`
    }
    default:
      return `[graph_query] Неизвестное действие: ${args.action}`
  }
}
