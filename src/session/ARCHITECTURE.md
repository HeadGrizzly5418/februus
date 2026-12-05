# Agent Architecture v2 — Design

## Problem

`runAiSession.ts` (1720 lines) is a God-file mixing:
- System prompt assembly
- Nudge selection (200 lines of if/else)
- Loop guard detection
- Recovery passes
- Store operations throughout
- Build/Chat/Plan/Pentest mode branching

DeepSeek v4/r1/reasoner models reject `toolChoice:'required'` (API 400),
so `forceTools=false` → `toolChoice:'auto'` → model outputs prose instead of tool calls.

## Solution: 7 Pure Modules

```
runAgent.ts (orchestrator, ~300 lines)
  │
  ├─ PromptAssembler    — composable system prompt builder
  ├─ ContextBuilder     — pure function: messages → CoreMessage[]
  ├─ AgentLoop          — LLM call + tool execution loop (pure)
  ├─ ToolCallEnforcer   — retry loop for models that avoid tools
  ├─ NudgeEngine        — rule table: state → nudge string
  ├─ GuardSystem        — multi-level loop guard detection
  └─ RecoveryManager    — session recovery passes
```

## Key Principle

**Business logic = pure functions. Store read/write ONLY at orchestrator level.**

Before: `executeTool()` calls `useStore.getState().appendMessage()` directly
After: Tool execution returns `AgentAction[]` — orchestrator applies them to store

## Module Details

### 1. ToolCallEnforcer

Problem: DeepSeek v4 returns text instead of tool calls in Build mode.

Solution: Retry loop inside a single round:
  1. Call LLM with toolChoice:'auto' + strong system prompt nudge
  2. If model returned tools → pass
  3. If model returned text only → inject "CALL A TOOL NOW" message → retry
  4. MAX_RETRIES = 3, escalating nudge each time
  5. After exhaust → pass to NudgeEngine for loop-level intervention

### 2. GuardSystem

Replaces scattered guard logic in runAiSession.ts (multiple guard types):
  - DoomLoopGuard: 3+ identical tool calls → stop
  - ReadLoopGuard: same file read > 2 times → stop
  - ExploreLoopGuard: 6+ consecutive explore tools → stop
  - EmptyRoundGuard: 3 empty rounds in Build mode → stop

### 3. NudgeEngine

Replaces 200 lines of if/else in `pickContinueNudge`:
  - Rule table: { condition: AgentState → boolean, nudge: string }[]
  - Evaluated in priority order
  - Return first matching nudge

### 4. PromptAssembler

Replaces scattered prompt assembly in runAiSession.ts:
  - .addIdentity()
  - .addModePrompt()
  - .addProviderHint()
  - .addContextSections()
  - .addTaskSection()
  - .build() → string

### 5. AgentLoop

Pure loop, no store access:
  - Takes: model, system prompt, messages, tools, config
  - Returns: AgentLoopResult { messages, finishReason, toolCalls, ... }
  - Orchestrator applies messages to store

### 6. RecoveryManager

Replaces inline recovery passes:
  - shouldRecover(state) → boolean
  - getRecoveryNudge(state) → string
  - runRecoveryPass(loop, nudge, maxRounds)

## Migration Plan

1. [DONE] Design doc
2. [NOW] Create ToolCallEnforcer → fix DeepSeek tool calling
3. Create GuardSystem
4. Create NudgeEngine
5. Create PromptAssembler
6. Create AgentLoop (using above)
7. Refactor runAiSession.ts → runAgent.ts
8. Test all modes
