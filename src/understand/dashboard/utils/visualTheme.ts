/**
 * Визуальная тема графа — рёбра по типу, hub-размер, иконки, подписи.
 */

import type { CSSProperties } from 'react'

export const UA_GOLD = '#d4a54a'
export const UA_GOLD_BRIGHT = '#f0c96e'
export const UA_GOLD_DIM = 'rgba(212, 165, 74, 0.45)'

const EDGE_COLORS: Record<string, { stroke: string; dash?: string }> = {
  imports: { stroke: '#5b8fd9' },
  exports: { stroke: '#6b9fd9' },
  contains: { stroke: 'rgba(163, 151, 135, 0.35)', dash: '4 6' },
  calls: { stroke: '#5a9e6f' },
  subscribes: { stroke: '#4db88a' },
  publishes: { stroke: '#4db88a' },
  depends_on: { stroke: '#9b7ec8' },
  tested_by: { stroke: '#7ec89b' },
  cross_domain: { stroke: UA_GOLD },
  cross_layer: { stroke: UA_GOLD },
  related: { stroke: 'rgba(212, 165, 74, 0.5)' },
}

/** Стабильные объекты стилей — не создавать новые при каждом overlay-проходе. */
export const EDGE_STYLE_HIGHLIGHTED: CSSProperties = {
  stroke: UA_GOLD_BRIGHT,
  strokeWidth: 2.5,
  filter: 'drop-shadow(0 0 4px rgba(240, 201, 110, 0.6))',
}
export const EDGE_STYLE_DIMMED: CSSProperties = {
  stroke: 'var(--ua-edge-stroke-dim)',
  strokeWidth: 1,
}
export const EDGE_LABEL_HIGHLIGHTED = { fill: '#f0c96e', fontSize: 11, fontWeight: 600 as const }
export const EDGE_LABEL_SELECTED = { fill: 'var(--ua-edge-label)', fontSize: 11, fontWeight: 600 as const }
export const EDGE_LABEL_DIMMED = { fill: 'var(--ua-edge-label-muted)', fontSize: 10 }

export function edgeStyleForType(
  type?: string,
  opts?: { dimmed?: boolean; highlighted?: boolean; count?: number },
): CSSProperties {
  if (opts?.highlighted) return EDGE_STYLE_HIGHLIGHTED
  if (opts?.dimmed) return EDGE_STYLE_DIMMED
  const spec = EDGE_COLORS[type ?? ''] ?? { stroke: 'var(--ua-edge-stroke)' }
  const width = opts?.count
    ? Math.min(1 + Math.log2(opts.count + 1), 5)
    : type === 'contains'
      ? 1
      : 1.5
  return {
    stroke: spec.stroke,
    strokeWidth: width,
    ...(spec.dash ? { strokeDasharray: spec.dash } : {}),
  }
}

export const NODE_TYPE_ICONS: Record<string, string> = {
  file: '📄',
  function: 'ƒ',
  class: '◆',
  module: '▣',
  concept: '◎',
  config: '⚙',
  document: '📋',
  service: '⬡',
  table: '▤',
  endpoint: '⇌',
  pipeline: '⟿',
  schema: '◇',
  resource: '☁',
  domain: '◉',
  flow: '→',
  step: '•',
  article: '📰',
  entity: '👤',
  topic: '#',
  claim: '!',
  source: '🔗',
}

export type HubTier = 'normal' | 'medium' | 'hub'

export function hubTier(connectionCount: number): HubTier {
  if (connectionCount >= 15) return 'hub'
  if (connectionCount >= 6) return 'medium'
  return 'normal'
}

export function hubScale(tier: HubTier): number {
  if (tier === 'hub') return 1.12
  if (tier === 'medium') return 1.05
  return 1
}

export function formatNodeLabel(
  id: string,
  name?: string,
  filePath?: string,
): { primary: string; secondary?: string } {
  const path = filePath ?? (id.includes('/') || id.includes('\\') ? id : undefined)
  const baseName = name ?? path?.split(/[/\\]/).pop() ?? id
  if (!path || path === baseName) return { primary: baseName }
  const parts = path.replace(/\\/g, '/').split('/')
  if (parts.length <= 1) return { primary: baseName }
  const secondary = parts.slice(0, -1).slice(-2).join('/')
  return { primary: baseName, secondary }
}

export function minimapColorForType(nodeType?: string): string {
  const map: Record<string, string> = {
    file: '#5b8fb9',
    function: '#5a9e6f',
    class: '#9b7ec8',
    module: '#c9a06c',
    config: '#5eead4',
    document: '#7dd3fc',
    service: '#a78bfa',
    domain: '#c48a9a',
    article: UA_GOLD,
  }
  return map[nodeType ?? ''] ?? '#6b7280'
}

export function buildEdgesByAtomPair<T extends { source: string; target: string }>(
  edges: T[],
  nodeToContainer: Map<string, string>,
): Map<string, T[]> {
  const map = new Map<string, T[]>()
  for (const fe of edges) {
    const key = `${nodeToContainer.get(fe.source) ?? fe.source}|${nodeToContainer.get(fe.target) ?? fe.target}`
    const arr = map.get(key)
    if (arr) arr.push(fe)
    else map.set(key, [fe])
  }
  return map
}

export function computeEdgeCounts(
  edges: Array<{ source: string; target: string; type?: string }>,
): Map<string, { in: number; out: number }> {
  const counts = new Map<string, { in: number; out: number }>()
  for (const e of edges) {
    if (e.type === 'contains') continue
    const s = counts.get(e.source) ?? { in: 0, out: 0 }
    s.out++
    counts.set(e.source, s)
    const t = counts.get(e.target) ?? { in: 0, out: 0 }
    t.in++
    counts.set(e.target, t)
  }
  return counts
}
