/**
 * Layer 2: RLD — Recursive Latent DNA.
 *
 * Reasoning gene storage. Genes capture task context, transformation
 * delta, reasoning steps, tools used, and success/stability scores.
 * Active context activation based on task similarity.
 *
 * Ported from Sharrowkin's memory/rld/core.py.
 */

import { hashEmbed, cosineSimilarity, generateId } from './embedding'
import type { ReasoningGene, RLDContext } from './types'

// ═══════════════════════════════════════════════════════════════════════════
// Config
// ═══════════════════════════════════════════════════════════════════════════

const MAX_GENES = 500
const ACTIVATION_THRESHOLD = 0.3
const MAX_ACTIVATED = 5

// ═══════════════════════════════════════════════════════════════════════════
// RLD Class
// ═══════════════════════════════════════════════════════════════════════════

export class RecursiveLatentDNA {
  private _genes: ReasoningGene[] = []
  private _storagePath: string

  constructor(storagePath: string) {
    this._storagePath = storagePath
  }

  get genes(): ReasoningGene[] {
    return this._genes
  }

  /**
   * Observe a trajectory: record a reasoning gene from task execution.
   */
  observe(
    task: string,
    opts: {
      states: string[]
      actions: string[]
      finalAnswer: string
      success: boolean
      toolsUsed: string[]
      utility?: number
      metadata?: Record<string, unknown>
    },
  ): ReasoningGene {
    const gene: ReasoningGene = {
      id: generateId(),
      taskContext: task.slice(0, 300),
      delta: opts.finalAnswer.slice(0, 500),
      reasoningSteps: opts.states.map((s) => s.slice(0, 200)),
      toolsUsed: opts.toolsUsed,
      successRate: opts.success ? 1.0 : 0.0,
      stability: 0.5,
      weight: opts.utility ?? 0.5,
      createdAt: Date.now(),
      lastActivatedAt: Date.now(),
      activationCount: 0,
    }

    this._genes.push(gene)
    this._prune()
    return gene
  }

  /**
   * Get active context: find genes relevant to the current task.
   */
  activeContext(task: string): RLDContext {
    const embedding = hashEmbed(task)
    const activated: RLDContext['activated'] = []

    for (const gene of this._genes) {
      const geneEmbed = hashEmbed(gene.taskContext)
      const similarity = cosineSimilarity(embedding, geneEmbed)

      if (similarity > ACTIVATION_THRESHOLD) {
        const weight = similarity * gene.successRate * gene.weight
        activated.push({ gene, weight })
        gene.lastActivatedAt = Date.now()
        gene.activationCount++
      }
    }

    activated.sort((a, b) => b.weight - a.weight)
    const top = activated.slice(0, MAX_ACTIVATED)

    const contextText = top.length === 0
      ? 'No reasoning genes activated for this task.'
      : top.map((a) => {
          const preview = a.gene.taskContext.slice(0, 80)
          return `- [${a.gene.toolsUsed.slice(0, 3).join(',')}] ${preview} (success: ${(a.gene.successRate * 100).toFixed(0)}%)`
        }).join('\n')

    return { contextText, activated: top }
  }

  /**
   * Sleep cycle: compress trajectories into compressed patterns.
   * Called periodically (every 5 interactions).
   */
  sleep(): void {
    // Group genes by similar task context
    const groups: ReasoningGene[][] = []
    const used = new Set<string>()

    for (const gene of this._genes) {
      if (used.has(gene.id)) continue
      const group: ReasoningGene[] = [gene]
      used.add(gene.id)

      for (const other of this._genes) {
        if (used.has(other.id)) continue
        const sim = cosineSimilarity(
          hashEmbed(gene.taskContext),
          hashEmbed(other.taskContext),
        )
        if (sim > 0.6) {
          group.push(other)
          used.add(other.id)
        }
      }

      if (group.length > 1) groups.push(group)
    }

    // Compress groups: merge into a single gene with averaged stats
    for (const group of groups) {
      const merged: ReasoningGene = {
        id: generateId(),
        taskContext: group[0].taskContext,
        delta: group[0].delta,
        reasoningSteps: [...new Set(group.flatMap((g) => g.reasoningSteps))].slice(0, 5),
        toolsUsed: [...new Set(group.flatMap((g) => g.toolsUsed))],
        successRate: group.reduce((s, g) => s + g.successRate, 0) / group.length,
        stability: Math.min(1.0, group.length * 0.1 + 0.5),
        weight: Math.max(...group.map((g) => g.weight)),
        createdAt: Math.min(...group.map((g) => g.createdAt)),
        lastActivatedAt: Date.now(),
        activationCount: group.reduce((s, g) => s + g.activationCount, 0),
      }

      // Remove old genes from group, add merged
      for (const g of group) {
        const idx = this._genes.findIndex((x) => x.id === g.id)
        if (idx >= 0) this._genes.splice(idx, 1)
      }
      this._genes.push(merged)
    }

    this._prune()
  }

  load(json: string): void {
    try {
      const data = JSON.parse(json)
      if (Array.isArray(data)) this._genes = data
    } catch {
      this._genes = []
    }
  }

  save(): string {
    return JSON.stringify(this._genes, null, 2)
  }

  private _prune(): void {
    if (this._genes.length > MAX_GENES) {
      this._genes.sort(
        (a, b) => (b.successRate * b.weight) - (a.successRate * a.weight),
      )
      this._genes = this._genes.slice(0, MAX_GENES)
    }
  }
}
