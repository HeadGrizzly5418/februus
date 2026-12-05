/**
 * Layer 3: MemoryField — Hopfield-like Attractors.
 *
 * Hebbian learning strengthens associations between phase transitions.
 * Symbolic transitions track success/failure of cognitive phases.
 * Top associations queried for strategy hints.
 *
 * Ported from Sharrowkin's memory/field.py.
 */

import { hashEmbed, cosineSimilarity } from './embedding'
import type { MemoryAssociation, SymbolicTransition } from './types'

// ═══════════════════════════════════════════════════════════════════════════
// Config
// ═══════════════════════════════════════════════════════════════════════════

const MAX_ASSOCIATIONS = 200
const HEBBIAN_LEARNING_RATE = 0.1
const DECAY_RATE = 0.01

// ═══════════════════════════════════════════════════════════════════════════
// MemoryField Class
// ═══════════════════════════════════════════════════════════════════════════

export class MemoryField {
  private _associations: MemoryAssociation[] = []
  private _symbolicTransitions: SymbolicTransition[] = []
  private _storagePath: string

  constructor(storagePath: string) {
    this._storagePath = storagePath
    // Initialize default symbolic transitions
    this._initSymbolic()
  }

  get associations(): MemoryAssociation[] {
    return this._associations
  }

  get transitions(): SymbolicTransition[] {
    return this._symbolicTransitions
  }

  private _initSymbolic(): void {
    const phases = ['observe', 'recall', 'reason', 'stabilize', 'commit']
    for (let i = 0; i < phases.length - 1; i++) {
      this._symbolicTransitions.push({
        from: phases[i],
        to: phases[i + 1],
        successCount: 0,
        failureCount: 0,
        weight: 0.5,
      })
    }
  }

  /**
   * Hebbian update: strengthen association between two embeddings.
   * "Neurons that fire together wire together."
   */
  updateHebbian(zStart: number[], zEnd: number[]): void {
    // Find existing association or create new one
    const existing = this._associations.find((a) => {
      const simStart = cosineSimilarity(hashEmbed(a.source), zStart)
      const simEnd = cosineSimilarity(hashEmbed(a.target), zEnd)
      return simStart > 0.5 && simEnd > 0.5
    })

    if (existing) {
      existing.weight = Math.min(
        1.0,
        existing.weight + HEBBIAN_LEARNING_RATE,
      )
      existing.lastReinforcedAt = Date.now()
    } else {
      this._associations.push({
        source: zStart.slice(0, 10).join(','),
        target: zEnd.slice(0, 10).join(','),
        weight: 0.5,
        lastReinforcedAt: Date.now(),
      })
      this._prune()
    }
  }

  /**
   * Update symbolic transition weight based on success/failure.
   */
  updateSymbolic(from: string, to: string, success: boolean): void {
    const transition = this._symbolicTransitions.find(
      (t) => t.from === from && t.to === to,
    )
    if (!transition) return

    if (success) {
      transition.successCount++
      transition.weight = Math.min(
        1.0,
        transition.weight + HEBBIAN_LEARNING_RATE,
      )
    } else {
      transition.failureCount++
      transition.weight = Math.max(
        0.0,
        transition.weight - HEBBIAN_LEARNING_RATE,
      )
    }
  }

  /**
   * Get top associations by weight.
   */
  getTopAssociations(limit = 5): MemoryAssociation[] {
    return [...this._associations]
      .sort((a, b) => b.weight - a.weight)
      .slice(0, limit)
  }

  /**
   * Get strategy hints: high-weight symbolic transitions.
   */
  getStrategyHints(): SymbolicTransition[] {
    return this._symbolicTransitions
      .filter((t) => t.weight > 0.3)
      .sort((a, b) => b.weight - a.weight)
  }

  /**
   * Decay all associations over time.
   */
  decay(): void {
    const now = Date.now()
    for (const assoc of this._associations) {
      const age = (now - assoc.lastReinforcedAt) / (1000 * 60 * 60) // hours
      assoc.weight = Math.max(0.01, assoc.weight - DECAY_RATE * age)
    }
    // Remove very weak associations
    this._associations = this._associations.filter((a) => a.weight > 0.01)
  }

  load(json: string): void {
    try {
      const data = JSON.parse(json)
      if (data.associations) this._associations = data.associations
      if (data.transitions) this._symbolicTransitions = data.transitions
    } catch {
      this._initSymbolic()
    }
  }

  save(): string {
    return JSON.stringify({
      associations: this._associations,
      transitions: this._symbolicTransitions,
    }, null, 2)
  }

  private _prune(): void {
    if (this._associations.length > MAX_ASSOCIATIONS) {
      this._associations.sort((a, b) => b.weight - a.weight)
      this._associations = this._associations.slice(0, MAX_ASSOCIATIONS)
    }
  }
}
