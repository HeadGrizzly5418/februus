/**
 * Memory System Types — 4-layer architecture ported from Sharrowkin.
 *
 * Layers:
 *  1. DSM (Dynamic Segmented Memory) — vector-based semantic memory
 *  2. RLD (Recursive Latent DNA) — reasoning gene patterns
 *  3. MemoryField — Hopfield-like attractors for strategy hints
 *  4. TraceMemory — episode replay for solution reuse
 *
 * All layers persist to JSON files in `.februus/memory/` and are
 * queried by the MemoryBridge during the Recall phase.
 */

// ═══════════════════════════════════════════════════════════════════════════
// Layer 1: DSM — Dynamic Segmented Memory
// ═══════════════════════════════════════════════════════════════════════════

export interface DSMSegment {
  id: string
  text: string
  description: string
  categoryPath: string[]
  importance: number
  /** Hash-based embedding vector (128-dim). */
  embedding: number[]
  metadata: Record<string, unknown>
  createdAt: number
  lastAccessedAt: number
  accessCount: number
  /** Thermodynamic decay factor. */
  decayFactor: number
}

export interface DSMQueryResult {
  segment: DSMSegment
  score: number
}

// ═══════════════════════════════════════════════════════════════════════════
// Layer 2: RLD — Recursive Latent DNA
// ═══════════════════════════════════════════════════════════════════════════

export interface ReasoningGene {
  id: string
  /** Task context that activated this gene. */
  taskContext: string
  /** Transformation delta (what changed). */
  delta: string
  /** Reasoning steps taken. */
  reasoningSteps: string[]
  /** Tools used during this trajectory. */
  toolsUsed: string[]
  /** Success rate (0-1). */
  successRate: number
  /** Stability score (0-1). */
  stability: number
  /** Activation weight when recalled. */
  weight: number
  createdAt: number
  lastActivatedAt: number
  activationCount: number
}

export interface RLDContext {
  contextText: string
  activated: Array<{
    gene: ReasoningGene
    weight: number
  }>
}

// ═══════════════════════════════════════════════════════════════════════════
// Layer 3: MemoryField — Hopfield-like Attractors
// ═══════════════════════════════════════════════════════════════════════════

export interface MemoryAssociation {
  source: string
  target: string
  weight: number
  lastReinforcedAt: number
}

export interface SymbolicTransition {
  from: string
  to: string
  successCount: number
  failureCount: number
  weight: number
}

// ═══════════════════════════════════════════════════════════════════════════
// Layer 4: TraceMemory — Episode Replay
// ═══════════════════════════════════════════════════════════════════════════

export interface TraceEpisode {
  id: string
  task: string
  states: string[]
  actions: string[]
  finalAnswer: string
  success: boolean
  toolsUsed: string[]
  energyUsed: number
  /** Hash-based embedding for similarity search. */
  embedding: number[]
  createdAt: number
}

export interface TraceQueryResult {
  episode: TraceEpisode
  similarity: number
}

// ═══════════════════════════════════════════════════════════════════════════
// MemoryBridge result
// ═══════════════════════════════════════════════════════════════════════════

export interface RecallContext {
  /** Combined context string for LLM injection. */
  fullContext: string
  /** Similar solutions found in TraceMemory. */
  similarSolutions: Array<{
    task: string
    similarity: number
    toolsUsed: string[]
    actions: string[]
    result: string
  }>
  /** Strategy hints from MemoryField. */
  strategyHints: Array<{
    from: string
    to: string
    strength: number
  }>
  /** Activated RLD genes. */
  rldGenes: Array<{
    pattern: string
    successRate: number
    tools: string[]
    weight: number
  }>
  /** Active DSM segments. */
  dsmSegments: Array<{
    description: string
    category: string
    importance: number
    textPreview: string
  }>
  /** Whether any memory was found. */
  hasMemory: boolean
}
