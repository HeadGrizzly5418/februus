/**
 * Hash-based embedding — deterministic 128-dim vectors from text.
 *
 * Used by all 4 memory layers for similarity search without requiring
 * a neural network. Quality is lower than real embeddings but sufficient
 * for intra-project memory recall where texts share vocabulary.
 */

const DIM = 128

/**
 * Generate a deterministic 128-dim embedding from text.
 * Uses a simple hash-based approach: split text into tokens,
 * hash each token to a dimension, normalize.
 */
export function hashEmbed(text: string): number[] {
  const vec = new Array(DIM).fill(0)
  const tokens = tokenize(text)

  for (const token of tokens) {
    const h = fnv1a(token)
    const dim = h % DIM
    const sign = (h >>> 8) % 2 === 0 ? 1 : -1
    vec[dim] += sign * (1 + (h % 100) / 100)
  }

  // L2 normalize
  let norm = 0
  for (let i = 0; i < DIM; i++) norm += vec[i] * vec[i]
  norm = Math.sqrt(norm) || 1
  for (let i = 0; i < DIM; i++) vec[i] /= norm

  return vec
}

/**
 * Cosine similarity between two vectors.
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0
  let dot = 0, normA = 0, normB = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    normA += a[i] * a[i]
    normB += b[i] * b[i]
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB)
  return denom === 0 ? 0 : dot / denom
}

/**
 * Tokenize text into lowercase words.
 */
function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9а-яё\s_-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2)
}

/**
 * FNV-1a hash → unsigned 32-bit integer.
 */
function fnv1a(str: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i)
    hash = (hash * 0x01000193) >>> 0
  }
  return hash
}

/**
 * Generate a unique ID.
 */
export function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}
