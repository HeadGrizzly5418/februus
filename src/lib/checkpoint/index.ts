/**
 * Checkpoint System — crash recovery and session persistence.
 *
 * Components:
 *  - CheckpointStore: save/load/prune checkpoint files
 *  - EventLog: append-only JSONL for cold resume
 *  - SessionRegistry: manages event logs across sessions
 */

export {
  CHECKPOINT_SCHEMA_VERSION,
  serializeCheckpoint,
  deserializeCheckpoint,
  createCheckpoint,
  defaultPhases,
  isCheckpointRecoverable,
  type Checkpoint,
  type CheckpointPhase,
  type ToolCallSnapshot,
} from './types'

export { CheckpointStore } from './store'
export { EventLog, SessionRegistry } from './eventLog'
