/**
 * Router types — Requirements 6.6, 6.7, 6.8
 */

export type RouterMode = 'auto' | 'free_only' | 'paid_only' | 'local_only'

export interface ModelRef {
  provider: string
  model: string
  daily_limit?: number
}

export interface RoutingConfig {
  mode: RouterMode
  free_models: ModelRef[]
  paid_models: ModelRef[]
  local_fallback: ModelRef[]
  limits: {
    on_limit: 'switch_to_paid' | 'switch_to_local'
  }
}

export interface RoutingConfigError {
  line: number
  message: string
}
