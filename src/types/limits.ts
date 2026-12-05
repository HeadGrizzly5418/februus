/**
 * Limit_Tracker types — Requirements 7.1, 7.2
 */

export interface ModelLimitEntry {
  /** Local date YYYY-MM-DD when this counter was last reset. */
  date: string
  /** Number of requests made today. */
  count: number
  /** Whether the model is considered exhausted for today. */
  exhausted: boolean
}

export interface LimitsSnapshot {
  version: 1
  models: Record<string, ModelLimitEntry>
}
