/**
 * MemoryBridge — Integration layer for all 4 memory systems.
 *
 * Ported from Sharrowkin's memory/bridge.py. Provides:
 *  - recall(): build context from all 4 layers
 *  - learnSuccess(): record successful solution
 *  - learnFailure(): record failed attempt
 *  - crystallizeSkill(): compress repeated solutions
 *  - recordArchitecturalDecision(): persist design choices
 *
 * Storage: `.februus/memory/{dsm,rld,field,trace}.json`
 */

import { DynamicSegmentedMemory } from './dsm'
import { RecursiveLatentDNA } from './rld'
import { MemoryField } from './field'
import { TraceMemory } from './trace'
import { hashEmbed } from './embedding'
import type { RecallContext } from './types'

// ═══════════════════════════════════════════════════════════════════════════
// MemoryBridge
// ═══════════════════════════════════════════════════════════════════════════

export class MemoryBridge {
  private _projectRoot: string
  private _dsm: DynamicSegmentedMemory
  private _rld: RecursiveLatentDNA
  private _field: MemoryField
  private _trace: TraceMemory
  private _loaded = false

  constructor(projectRoot: string) {
    this._projectRoot = projectRoot
    const memDir = `${projectRoot}/.februus/memory`
    this._dsm = new DynamicSegmentedMemory(`${memDir}/dsm.json`)
    this._rld = new RecursiveLatentDNA(`${memDir}/rld.json`)
    this._field = new MemoryField(`${memDir}/field.json`)
    this._trace = new TraceMemory(`${memDir}/trace.json`)
  }

  get dsm(): DynamicSegmentedMemory { return this._dsm }
  get rld(): RecursiveLatentDNA { return this._rld }
  get field(): MemoryField { return this._field }
  get trace(): TraceMemory { return this._trace }

  /**
   * Load all memory layers from disk.
   */
  async load(): Promise<void> {
    if (this._loaded) return

    const loadJson = async (path: string): Promise<string> => {
      try {
        const res = await window.februus.readFile(path)
        return res.ok ? (res.content ?? '') : ''
      } catch {
        return ''
      }
    }

    const [dsmJson, rldJson, fieldJson, traceJson] = await Promise.all([
      loadJson(`${this._projectRoot}/.februus/memory/dsm.json`),
      loadJson(`${this._projectRoot}/.februus/memory/rld.json`),
      loadJson(`${this._projectRoot}/.februus/memory/field.json`),
      loadJson(`${this._projectRoot}/.februus/memory/trace.json`),
    ])

    if (dsmJson) this._dsm.load(dsmJson)
    if (rldJson) this._rld.load(rldJson)
    if (fieldJson) this._field.load(fieldJson)
    if (traceJson) this._trace.load(traceJson)

    this._loaded = true
  }

  /**
   * Save all memory layers to disk.
   */
  async save(): Promise<void> {
    const saveJson = async (path: string, content: string) => {
      try {
        await window.februus.writeFile(path, content)
      } catch {
        // best-effort
      }
    }

    await Promise.all([
      saveJson(`${this._projectRoot}/.februus/memory/dsm.json`, this._dsm.save()),
      saveJson(`${this._projectRoot}/.februus/memory/rld.json`, this._rld.save()),
      saveJson(`${this._projectRoot}/.februus/memory/field.json`, this._field.save()),
      saveJson(`${this._projectRoot}/.februus/memory/trace.json`, this._trace.save()),
    ])
  }

  /**
   * Recall: build combined context from all 4 layers.
   */
  async recall(task: string, conversationContext?: string): Promise<RecallContext> {
    await this.load()

    const embedding = hashEmbed(task)

    // 1. TraceMemory: find similar solutions
    const traces = this._trace.findSimilarTraces(task, embedding, 3)
    const similarSolutions = traces.map((t) => ({
      task: t.episode.task,
      similarity: t.similarity,
      toolsUsed: t.episode.toolsUsed,
      actions: t.episode.actions,
      result: t.episode.finalAnswer,
    }))

    // 2. MemoryField: strategy hints
    const associations = this._field.getTopAssociations(3)
    const strategyHints = associations.map((a) => ({
      from: a.source,
      to: a.target,
      strength: a.weight,
    }))

    // 3. RLD: active reasoning genes
    const rldCtx = this._rld.activeContext(task)
    const rldGenes = rldCtx.activated.map((a) => ({
      pattern: a.gene.taskContext,
      successRate: a.gene.successRate,
      tools: a.gene.toolsUsed,
      weight: a.weight,
    }))

    // 4. DSM: active segments
    const dsmCtx = this._dsm.activeContext(task, 5)
    const dsmSegments = dsmCtx.selected.map((s) => ({
      description: s.segment.description,
      category: s.segment.categoryPath.join('/'),
      importance: s.segment.importance,
      textPreview: s.segment.text.slice(0, 150),
    }))

    // Build combined context
    const parts: string[] = []

    if (conversationContext) {
      parts.push(`=== RECENT CONVERSATION ===\n${conversationContext}`)
    }
    if (rldCtx.contextText) {
      parts.push(`=== REASONING PATTERNS ===\n${rldCtx.contextText}`)
    }
    if (dsmCtx.contextText) {
      parts.push(`=== PROJECT KNOWLEDGE ===\n${dsmCtx.contextText}`)
    }
    if (similarSolutions.length > 0) {
      const lines = similarSolutions.map((s) =>
        `- ${s.task.slice(0, 80)} (sim: ${s.similarity.toFixed(2)})\n  Tools: ${s.toolsUsed.slice(0, 3).join(', ')}`,
      )
      parts.push(`=== SIMILAR PAST SOLUTIONS ===\n${lines.join('\n')}`)
    }
    if (strategyHints.length > 0) {
      const lines = strategyHints.map((h) =>
        `- ${h.from} → ${h.to} (${h.strength.toFixed(2)})`,
      )
      parts.push(`=== STRATEGY HINTS ===\n${lines.join('\n')}`)
    }

    if (parts.length === 0) {
      parts.push('No memory context available.')
    }

    return {
      fullContext: parts.join('\n\n'),
      similarSolutions,
      strategyHints,
      rldGenes,
      dsmSegments,
      hasMemory: rldGenes.length > 0 || dsmSegments.length > 0 || similarSolutions.length > 0,
    }
  }

  /**
   * Learn from a successful execution.
   */
  async learnSuccess(opts: {
    task: string
    states: string[]
    actions: string[]
    finalAnswer: string
    toolsUsed: string[]
    changedFiles?: string[]
  }): Promise<void> {
    await this.load()

    const embedding = hashEmbed(opts.task)

    // Record in TraceMemory
    this._trace.addTrace({
      task: opts.task,
      states: opts.states,
      actions: opts.actions,
      finalAnswer: opts.finalAnswer,
      success: true,
      toolsUsed: opts.toolsUsed,
      embedding,
    })

    // Record in RLD
    this._rld.observe(opts.task, {
      states: opts.states,
      actions: opts.actions,
      finalAnswer: opts.finalAnswer,
      success: true,
      toolsUsed: opts.toolsUsed,
      utility: 0.9,
    })

    // Update MemoryField symbolic transitions
    const phases = ['observe', 'recall', 'reason', 'stabilize', 'commit']
    for (let i = 0; i < phases.length - 1; i++) {
      this._field.updateSymbolic(phases[i], phases[i + 1], true)
    }

    // Write solution to DSM
    const solutionText = `Task: ${opts.task}\n\nTools: ${opts.toolsUsed.join(', ')}\n\nResult: ${opts.finalAnswer.slice(0, 500)}`
    this._dsm.write(solutionText, {
      description: `Solution: ${opts.task.slice(0, 100)}`,
      categoryPath: ['Solutions', 'General'],
      importance: Math.min(0.8, 0.5 + opts.actions.length * 0.05),
      metadata: {
        source: 'memory_bridge',
        toolsUsed: opts.toolsUsed,
        changedFiles: opts.changedFiles ?? [],
      },
    })

    // Periodic save
    await this.save()
  }

  /**
   * Learn from a failure.
   */
  async learnFailure(opts: {
    task: string
    error: string
    toolsUsed: string[]
  }): Promise<void> {
    await this.load()

    const embedding = hashEmbed(opts.task)

    this._trace.addTrace({
      task: opts.task,
      states: [],
      actions: [],
      finalAnswer: `FAILED: ${opts.error}`,
      success: false,
      toolsUsed: opts.toolsUsed,
      embedding,
    })

    // Negative reinforcement on symbolic transitions
    this._field.updateSymbolic('reason', 'stabilize', false)
    this._field.updateSymbolic('stabilize', 'commit', false)

    await this.save()
  }

  /**
   * Crystallize a skill pattern.
   */
  async crystallizeSkill(opts: {
    taskPattern: string
    solutionApproach: string
    tools: string[]
    files: string[]
  }): Promise<void> {
    await this.load()

    const crystalText = (
      `SKILL CRYSTAL — Pattern: ${opts.taskPattern}\n\n` +
      `Approach: ${opts.solutionApproach}\n\n` +
      `Tools: ${opts.tools.join(', ')}\n` +
      `Typically affects: ${opts.files.join(', ')}`
    )

    this._dsm.write(crystalText, {
      description: `Skill: ${opts.taskPattern.slice(0, 80)}`,
      categoryPath: ['Skills', 'Crystallized'],
      importance: 0.9,
      metadata: { source: 'skill_crystal', tools: opts.tools },
    })

    this._trace.crystallizeSkill(opts)
    await this.save()
  }

  /**
   * Record an architectural decision.
   */
  async recordArchitecturalDecision(opts: {
    decision: string
    rationale: string
    affectedFiles: string[]
  }): Promise<void> {
    await this.load()

    const text = (
      `ARCHITECTURAL DECISION: ${opts.decision}\n\n` +
      `Rationale: ${opts.rationale}\n\n` +
      `Affects: ${opts.affectedFiles.join(', ')}`
    )

    this._dsm.write(text, {
      description: `Arch decision: ${opts.decision.slice(0, 80)}`,
      categoryPath: ['Architecture', 'Decisions'],
      importance: 0.92,
      metadata: { source: 'arch_decision', files: opts.affectedFiles },
    })

    this._field.updateSymbolic('reason', 'commit', true)
    await this.save()
  }
}
