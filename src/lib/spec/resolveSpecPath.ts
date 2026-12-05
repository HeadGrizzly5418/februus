/**
 * Resolve `.februus/specs/<id>/tasks.md` when the model typo'd the folder name
 * (e.g. `создай-свой-вк-с` vs `создай-свой-vk-с`).
 */

import { discoverSpecs, type SpecRef } from './specDiscovery'

function norm(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '')
}

/** Normalize spec id for fuzzy match (vk/вк, punctuation). */
export function normalizeSpecKey(id: string): string {
  return id
    .toLowerCase()
    .replace(/вк/g, 'vk')
    .replace(/[^a-z0-9\u0400-\u04ff-]/g, '')
}

export function extractSpecIdFromTasksPath(path: string): string | null {
  const m = norm(path).match(/\.februus\/specs\/([^/]+)\/tasks\.md$/i)
  return m?.[1] ?? null
}

export async function resolveSpecFolderRel(
  projectRoot: string,
  hintedSub: string,
): Promise<string> {
  const hinted = norm(hintedSub)
  const m = hinted.match(/\.februus\/specs\/([^/]+)/i)
  const hintId = m?.[1] ?? null
  const specs = await discoverSpecs(projectRoot)
  if (specs.length === 0) return hinted

  if (hintId) {
    const exact = specs.find((s) => s.id === hintId)
    if (exact) return `.februus/specs/${exact.id}`

    const want = normalizeSpecKey(hintId)
    const fuzzy = specs.find((s) => normalizeSpecKey(s.id) === want)
    if (fuzzy) return `.februus/specs/${fuzzy.id}`
  }

  if (specs.length === 1) return `.februus/specs/${specs[0].id}`
  return hinted
}

export async function resolveSpecTasksRelPath(
  projectRoot: string,
  hintedRel: string,
): Promise<string> {
  const hinted = norm(hintedRel)
  const hintId = extractSpecIdFromTasksPath(hinted)
  const specs = await discoverSpecs(projectRoot)
  if (specs.length === 0) return hinted

  if (hintId) {
    const exact = specs.find((s) => s.id === hintId)
    if (exact) return relFromSpec(exact)

    const want = normalizeSpecKey(hintId)
    const fuzzy = specs.find((s) => normalizeSpecKey(s.id) === want)
    if (fuzzy) return relFromSpec(fuzzy)
  }

  if (specs.length === 1) return relFromSpec(specs[0])
  return hinted
}

function relFromSpec(ref: SpecRef): string {
  const p = norm(ref.tasksPath)
  const idx = p.indexOf('.februus/specs/')
  if (idx >= 0) return p.slice(idx)
  return `.februus/specs/${ref.id}/tasks.md`
}
