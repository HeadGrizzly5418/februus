/**
 * Layer 4: TraceMemory — Episode Replay.
 *
 * Records full task episodes: task, states, actions, tools, result,
 * embedding. Similar-trace search for solution reuse.
 *
 * Ported from Sharrowkin's memory/trace.py.
 */

import { hashEmbed, cosineSimilarity, generateId } from './embedding'
import type { TraceEpisode, TraceQueryResult } from './types'

// ═══════════════════════════════════════════════════════════════════════════
// Config
// ═══════════════════════════════════════════════════════════════════════════

const MAX_TRACES = 200

// ═══════════════════════════════════════════════════════════════════════════
// TraceMemory Class
// ═══════════════════════════════════════════════════════════════════════════

export class TraceMemory {
  private _traces: TraceEpisode[] = []
  private _storagePath: string

  constructor(storagePath: string) {
    this._storagePath = storagePath
  }

  get traces(): TraceEpisode[] {
    return this._traces
  }

  /**
   * Record a task episode.
   */
  addTrace(opts: {
    task: string
    states: string[]
    actions: string[]
    finalAnswer: string
    success: boolean
    toolsUsed: string[]
    energyUsed?: number
    embedding?: number[]
  }): TraceEpisode {
    const episode: TraceEpisode = {
      id: generateId(),
      task: opts.task.slice(0, 500),
      states: opts.states.map((s) => s.slice(0, 300)),
      actions: opts.actions.map((a) => a.slice(0, 200)),
      finalAnswer: opts.finalAnswer.slice(0, 1000),
      success: opts.success,
      toolsUsed: opts.toolsUsed,
      energyUsed: opts.energyUsed ?? 1.0 + opts.states.length * 0.15 + opts.actions.length * 0.35,
      embedding: opts.embedding ?? hashEmbed(opts.task),
      createdAt: Date.now(),
    }

    this._traces.push(episode)
    this._prune()
    return episode
  }

  /**
   * Find similar traces by embedding similarity.
   */
  findSimilarTraces(
    task: string,
    embedding: number[],
    limit = 3,
  ): TraceQueryResult[] {
    const results: TraceQueryResult[] = []

    for (const trace of this._traces) {
      const similarity = cosineSimilarity(embedding, trace.embedding)
      if (similarity > 0.1) {
        results.push({ episode: trace, similarity })
      }
    }

    results.sort((a, b) => b.similarity - a.similarity)
    return results.slice(0, limit)
  }

  /**
   * Crystallize a skill: compress repeated solutions into a pattern.
   */
  crystallizeSkill(opts: {
    taskPattern: string
    solutionApproach: string
    tools: string[]
    files: string[]
  }): void {
    // Record as a high-importance trace
    this.addTrace({
      task: `[SKILL] ${opts.taskPattern}`,
      states: [opts.solutionApproach],
      actions: opts.tools,
      finalAnswer: `Skill crystal: ${opts.solutionApproach}`,
      success: true,
      toolsUsed: opts.tools,
      energyUsed: 0.5, // Skills are low-energy
    })
  }

  load(json: string): void {
    try {
      const data = JSON.parse(json)
      if (Array.isArray(data)) this._traces = data
    } catch {
      this._traces = []
    }
  }

  save(): string {
    return JSON.stringify(this._traces, null, 2)
  }

  private _prune(): void {
    if (this._traces.length > MAX_TRACES) {
      // Keep most recent + most successful
      this._traces.sort((a, b) => {
        if (a.success !== b.success) return b.success ? 1 : -1
        return b.createdAt - a.createdAt
      })
      this._traces = this._traces.slice(0, MAX_TRACES)
    }
  }
}
