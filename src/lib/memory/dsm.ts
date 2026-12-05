/**
 * Layer 1: DSM — Dynamic Segmented Memory.
 *
 * Vector-based semantic memory stored in `.februus/memory/dsm.json`.
 * Segments have text, description, category, importance, and embedding.
 * Supports hybrid search via cosine similarity.
 *
 * Ported from Sharrowkin's memory/dsm/core/memory.py.
 */

import { hashEmbed, cosineSimilarity, generateId } from './embedding'
import type { DSMSegment, DSMQueryResult } from './types'

// ═══════════════════════════════════════════════════════════════════════════
// Config
// ═══════════════════════════════════════════════════════════════════════════

const MAX_SEGMENTS = 1000
const DECAY_RATE = 0.05
const MIN_PRIORITY = 0.1
const COMPRESS_SIMILARITY = 0.78

// ═══════════════════════════════════════════════════════════════════════════
// DSM Class
// ═══════════════════════════════════════════════════════════════════════════

export class DynamicSegmentedMemory {
  private _segments: DSMSegment[] = []
  private _storagePath: string

  constructor(storagePath: string) {
    this._storagePath = storagePath
  }

  get segments(): DSMSegment[] {
    return this._segments
  }

  /**
   * Write a new segment to memory.
   */
  write(
    text: string,
    opts: {
      description?: string
      categoryPath?: string[]
      importance?: number
      metadata?: Record<string, unknown>
    } = {},
  ): DSMSegment {
    const segment: DSMSegment = {
      id: generateId(),
      text,
      description: opts.description ?? text.slice(0, 100),
      categoryPath: opts.categoryPath ?? ['General'],
      importance: opts.importance ?? 0.5,
      embedding: hashEmbed(text),
      metadata: opts.metadata ?? {},
      createdAt: Date.now(),
      lastAccessedAt: Date.now(),
      accessCount: 0,
      decayFactor: 1.0,
    }

    this._segments.push(segment)
    this._prune()
    return segment
  }

  /**
   * Query memory by text similarity. Returns top-k results.
   */
  query(text: string, k = 5): DSMQueryResult[] {
    const embedding = hashEmbed(text)
    const results: DSMQueryResult[] = []

    for (const seg of this._segments) {
      const score = cosineSimilarity(embedding, seg.embedding) * seg.importance * seg.decayFactor
      if (score > 0.01) {
        results.push({ segment: seg, score })
        // Update access stats
        seg.lastAccessedAt = Date.now()
        seg.accessCount++
      }
    }

    results.sort((a, b) => b.score - a.score)
    return results.slice(0, k)
  }

  /**
   * Active context: query + build context text for LLM.
   */
  activeContext(text: string, k = 5): { contextText: string; selected: DSMQueryResult[] } {
    const results = this.query(text, k)
    if (results.length === 0) {
      return { contextText: 'No active memory segments.', selected: [] }
    }

    const lines = results.map((r) => {
      const preview = r.segment.text.slice(0, 150)
      return `- [${r.segment.categoryPath.join('/')}] ${r.segment.description} (score: ${r.score.toFixed(2)})\n  ${preview}`
    })

    return {
      contextText: lines.join('\n'),
      selected: results,
    }
  }

  /**
   * Maintenance: prune low-priority and compress similar segments.
   */
  maintain(): { pruned: number; compressed: number } {
    let pruned = 0
    let compressed = 0

    // Decay all segments
    const now = Date.now()
    for (const seg of this._segments) {
      const age = (now - seg.lastAccessedAt) / (1000 * 60 * 60) // hours
      seg.decayFactor = Math.max(MIN_PRIORITY, 1.0 - DECAY_RATE * age)
    }

    // Remove low-priority segments
    const before = this._segments.length
    this._segments = this._segments.filter(
      (s) => s.importance * s.decayFactor >= MIN_PRIORITY,
    )
    pruned = before - this._segments.length

    // Compress similar segments
    for (let i = 0; i < this._segments.length; i++) {
      for (let j = i + 1; j < this._segments.length; j++) {
        const sim = cosineSimilarity(
          this._segments[i].embedding,
          this._segments[j].embedding,
        )
        if (sim > COMPRESS_SIMILARITY) {
          // Merge: keep the more important one, boost its importance
          const [keep, remove] = this._segments[i].importance >= this._segments[j].importance
            ? [i, j]
            : [j, i]
          this._segments[keep].importance = Math.min(
            1.0,
            this._segments[keep].importance + 0.1,
          )
          this._segments.splice(remove, 1)
          compressed++
          if (remove < i) i--
          break
        }
      }
    }

    this._prune()
    return { pruned, compressed }
  }

  /**
   * Load from JSON.
   */
  load(json: string): void {
    try {
      const data = JSON.parse(json)
      if (Array.isArray(data)) {
        this._segments = data
      }
    } catch {
      this._segments = []
    }
  }

  /**
   * Serialize to JSON.
   */
  save(): string {
    return JSON.stringify(this._segments, null, 2)
  }

  private _prune(): void {
    if (this._segments.length > MAX_SEGMENTS) {
      // Sort by importance * decay, keep top N
      this._segments.sort(
        (a, b) => (b.importance * b.decayFactor) - (a.importance * a.decayFactor),
      )
      this._segments = this._segments.slice(0, MAX_SEGMENTS)
    }
  }
}
