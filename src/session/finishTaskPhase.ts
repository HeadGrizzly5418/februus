import type { AgentMode } from '../types'
import type { ToolContext } from '../agentTools'
import { stabilize } from '../lib/agentPhases/stabilize'
import { commit } from '../lib/agentPhases/commit'
import { analyzeFailure, failureFeedbackBlock } from '../lib/sharrowkin/failureAnalyzer'
import {
  creationFinishBlockReason,
  noFileToolsFinishBlockReason,
  planOnlyFinishAllowed,
  planRunAllFinishBlockReason,
  planRunStepFinishBlockReason,
} from '../lib/buildFinishGate'
import { auditNote } from '../lib/agent/agentAudit'

export interface FinishTaskInput {
  mode: AgentMode
  ctx: ToolContext
  summary: string
  userTask: string
  changedFiles: Set<string>
  toolsUsed: string[]
  conversationId: string
  appendToolMessage: (content: string) => void
}

export interface FinishTaskOutcome {
  proceed: boolean
  summary: string
}

/** Stabilize + commit after finish_task (Build only). */
export async function runFinishTaskPhase(input: FinishTaskInput): Promise<FinishTaskOutcome> {
  const summary = input.summary.trim() || 'Done'

  if (input.mode !== 'build') {
    return { proceed: true, summary }
  }

  if (planOnlyFinishAllowed(input.userTask, input.changedFiles, input.toolsUsed)) {
    return { proceed: true, summary }
  }

  const noFilesBlock = noFileToolsFinishBlockReason(
    input.userTask,
    input.toolsUsed,
    input.changedFiles,
  )
  if (noFilesBlock) {
    input.appendToolMessage(noFilesBlock)
    void auditNote({
      conversationId: input.conversationId,
      mode: 'build',
      message: `[finish_gate] blocked: no write_file/str_replace toolsUsed=[${input.toolsUsed.join(',')}]`,
    })
    return { proceed: false, summary: noFilesBlock }
  }

  const root = input.ctx.projectRoot
  if (root) {
    const planAllBlock = await planRunAllFinishBlockReason({
      userTask: input.userTask,
      projectRoot: root,
      changedFiles: input.changedFiles,
      toolsUsed: input.toolsUsed,
    })
    if (planAllBlock) {
      input.appendToolMessage(planAllBlock)
      void auditNote({
        conversationId: input.conversationId,
        mode: 'build',
        message: '[finish_gate] blocked: plan run all incomplete',
      })
      return { proceed: false, summary: planAllBlock }
    }

    const creationBlock = await creationFinishBlockReason({
      userTask: input.userTask,
      projectRoot: root,
      changedFiles: input.changedFiles,
      toolsUsed: input.toolsUsed,
    })
    if (creationBlock) {
      input.appendToolMessage(creationBlock)
      void auditNote({
        conversationId: input.conversationId,
        mode: 'build',
        message: '[finish_gate] blocked: creation scaffold',
      })
      return { proceed: false, summary: creationBlock }
    }

    const planStepBlock = planRunStepFinishBlockReason(
      input.userTask,
      input.changedFiles,
      input.toolsUsed,
    )
    if (planStepBlock) {
      input.appendToolMessage(planStepBlock)
      return { proceed: false, summary: planStepBlock }
    }
  } else {
    void auditNote({
      conversationId: input.conversationId,
      mode: 'build',
      message: '[finish_gate] warn: no projectRoot — gates partial only',
    })
  }

  if (!root) {
    return { proceed: true, summary }
  }

  const projectRoot = root
  const files = [...input.changedFiles]

  if (files.length > 0) {
    const stab = await stabilize(projectRoot, files, input.ctx.tree)
    if (!stab.passed) {
      const analysis = analyzeFailure({
        iteration: 1,
        changedFiles: files,
        errorOutput: stab.feedback,
        testFailures: stab.checks.filter((c) => !c.passed).length,
        workspaceSummary: '',
      })
      const feedback = failureFeedbackBlock(
        {
          iteration: 1,
          changedFiles: files,
          errorOutput: stab.feedback,
          testFailures: stab.checks.filter((c) => !c.passed).length,
          workspaceSummary: '',
        },
        analysis,
      )
      input.appendToolMessage(
        `🔧 ✗\n${stab.feedback}\n\n${feedback}`,
      )
      return { proceed: false, summary }
    }
    input.appendToolMessage(`🔧 ✓ ${stab.feedback.split('\n')[0]}`)
  }

  if (files.length > 0) {
    const commitResult = await commit(
      projectRoot,
      files,
      input.userTask,
      summary,
      input.toolsUsed,
    )
    if (commitResult.summary) {
      input.appendToolMessage(`💾 ${commitResult.summary}`)
    }
  }

  return { proceed: true, summary }
}
