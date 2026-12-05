/**
 * Orchestrator types — Requirements 5.13, 5.14
 */

export type Role = 'classifier' | 'planner' | 'coder' | 'reviewer'

export interface Subtask {
  id: string
  title: string
  description: string
  language: string
  files: string[]
  dependsOn: string[]
}

export interface Plan {
  id: string
  goal: string
  subtasks: Subtask[]
}

export type PipelineStatus = 'idle' | 'running' | 'done' | 'failed'

export interface PipelineRoleState {
  role: Role
  status: PipelineStatus
  model?: string
  tokensIn?: number
  tokensOut?: number
  error?: string
}

export interface PipelineState {
  pipelineId: string
  roles: PipelineRoleState[]
  totalTokensIn: number
  totalTokensOut: number
}
