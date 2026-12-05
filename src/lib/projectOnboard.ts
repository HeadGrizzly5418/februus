/**
 * Onboarding ECC (skills, rules, memory) при первом открытии проекта.
 */

import { useStore } from '../store'
import { skillsLibrary } from './skills/skillsLibrary'
import { bootstrapAssets } from './assets/assets'

const ONBOARD_MARKER = '.februus/.onboard-v1'

/**
 * Первое открытие проекта: bootstrap assets, включить memory/skills/rules,
 * перестроить skill index. Идемпотентно (маркер на диске).
 */
export async function onboardProjectIfNeeded(projectRoot: string): Promise<void> {
  if (!projectRoot) return

  try {
    const marker = await window.februus.readFile(`${projectRoot}/${ONBOARD_MARKER}`)
    if (marker.ok && marker.content?.trim()) return
  } catch {
    /* continue */
  }

  const store = useStore.getState()

  try {
    await bootstrapAssets(projectRoot, 'rules')
    await bootstrapAssets(projectRoot, 'commands')
    await window.februus.skills.bootstrap(projectRoot)
  } catch (e) {
    console.warn('[onboard] bootstrap failed:', e instanceof Error ? e.message : e)
  }

  if (!store.flags.memory) store.setSubsystemFlag('memory', true)
  if (!store.flags.skills) store.setSubsystemFlag('skills', true)
  if (!store.flags.rules) store.setSubsystemFlag('rules', true)

  try {
    await store.rebuildSkillIndex()
  } catch {
    /* ignore */
  }

  if (store.flags.rag && window.februus.rag) {
    void window.februus.rag.ensureIndex(projectRoot).catch(() => {})
  }

  try {
    await window.februus.writeFile(
      `${projectRoot}/${ONBOARD_MARKER}`,
      `onboarded ${new Date().toISOString()}\n`,
    )
  } catch {
    /* ignore */
  }

  // Первый скан графа для уже существующих проектов (Unity/Godot/web и т.д.)
  void ensureProjectGraph(projectRoot)
}

/** Построить структурный граф, если его ещё нет — тихо, в фоне. */
export async function ensureProjectGraph(projectRoot: string): Promise<void> {
  const api = window.februus?.understand
  if (!api?.scan || !projectRoot) return
  try {
    const status = await api.status(projectRoot)
    if (status?.ok && status.hasGraph) return
    await api.scan(projectRoot)
  } catch {
    /* ignore — пользователь может запустить скан вручную (Ctrl+Shift+G) */
  }
}
