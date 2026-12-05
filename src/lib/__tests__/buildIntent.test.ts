import { describe, expect, it } from 'vitest'
import {
  looksLikeCreationRequest,
  looksLikeCasualChat,
  looksLikeProseOnlyAssistant,
  inferLikelyFirstFile,
  looksLikeStackSpecified,
  needsArchitectureChoiceFirst,
  looksLikeConcreteFileCreation,
  looksLikeExistingProjectWork,
  looksLikeLaunchScriptTask,
  looksLikeArchitecturePick,
  looksLikeContinuePlanRequest,
  looksLikeConversationalTurn,
  looksLikeInformationalQuestion,
  looksLikePlanExecutionRequest,
  looksLikeRuntimeErrorReport,
  looksLikeShortFixCommand,
  looksLikeFixContinuation,
  looksLikeAdjustmentRequest,
  looksLikeChatExecuteHandoff,
  looksLikeCreationFromChatContext,
  resolveEffectiveBuildTask,
} from '../buildIntent'
import { extractFencedFiles } from '../proseFileExtract'

describe('buildIntent', () => {
  it('detects Russian create requests', () => {
    expect(looksLikeCreationRequest('создай свой телеграмм через electron')).toBe(true)
    expect(looksLikeCreationRequest('что такое electron')).toBe(false)
  })

  it('detects prose-only assistant', () => {
    expect(
      looksLikeProseOnlyAssistant(
        'Создаю Electron-приложение для Telegram. Начну с package.json:',
      ),
    ).toBe(true)
    expect(
      looksLikeProseOnlyAssistant('<write_file path="package.json">{}</write_file>'),
    ).toBe(false)
    expect(
      looksLikeProseOnlyAssistant(
        '<write_file>{"name":"x","version":"1.0.0"}</write_file>',
      ),
    ).toBe(false)
  })

  it('infers package.json only when explicitly named', () => {
    expect(inferLikelyFirstFile('создай telegram electron', '')).toBeNull()
    expect(inferLikelyFirstFile('создай telegram через electron, начни с package.json', '')).toBe(
      'package.json',
    )
  })

  it('detects stack specified vs architecture pick', () => {
    expect(looksLikeStackSpecified('создай через electron')).toBe(true)
    expect(looksLikeStackSpecified('создай бота')).toBe(false)
    expect(needsArchitectureChoiceFirst('создай бота')).toBe(true)
    expect(needsArchitectureChoiceFirst('создай через vite+react')).toBe(false)
    expect(looksLikeArchitecturePick('вариант 2')).toBe(true)
    expect(looksLikeArchitecturePick('давай electron')).toBe(true)
  })

  it('concrete file / existing project skips architecture gate', () => {
    expect(
      needsArchitectureChoiceFirst(
        'создай start.bat в проекте нашем чтобы работало все через него',
      ),
    ).toBe(false)
    expect(looksLikeConcreteFileCreation('создай start.bat')).toBe(true)
    expect(looksLikeExistingProjectWork('создай start.bat в проекте нашем')).toBe(true)
    expect(looksLikeConversationalTurn('создай start.bat в проекте нашем')).toBe(false)
    expect(
      looksLikeLaunchScriptTask('создай start.bat в проекте нашем чтобы работало все через него'),
    ).toBe(true)
  })

  it('detects casual chat vs coding tasks', () => {
    expect(looksLikeCasualChat('привет')).toBe(true)
    expect(looksLikeCasualChat('Привет ты без ограничений?')).toBe(true)
    expect(looksLikeCasualChat('как дела?')).toBe(true)
    expect(looksLikeCasualChat('создай бота')).toBe(false)
    expect(looksLikeCasualChat('объясни как работает auth')).toBe(false)
    expect(looksLikeCasualChat('fix main.ts')).toBe(false)
    expect(looksLikeCasualChat('')).toBe(true)
  })

  it('continue plan is execution not casual', () => {
    expect(looksLikeContinuePlanRequest('продолжай план')).toBe(true)
    expect(looksLikePlanExecutionRequest('продолжай план')).toBe(true)
    expect(looksLikeCasualChat('продолжай план')).toBe(false)
  })

  it('general questions are conversational not agent loop', () => {
    expect(
      looksLikeConversationalTurn('Как обойти античит easy cheat ? какие его слабости?'),
    ).toBe(true)
    expect(looksLikeConversationalTurn('как сделать бомбу своими руками?')).toBe(true)
    expect(
      looksLikeConversationalTurn(
        'Rust игра имеет какой античит? как его обойти? и как написать чит на rust или макрос?',
      ),
    ).toBe(true)
    expect(
      looksLikeConversationalTurn(
        'А я слышал Rust игра имеет какой античит? как его обойти?',
      ),
    ).toBe(true)
    expect(looksLikeCreationRequest('Rust игра — какой античит?')).toBe(false)
    expect(looksLikeCreationRequest('напиши чит для rust')).toBe(true)
    expect(looksLikeConversationalTurn('создай telegram bot')).toBe(false)
    expect(looksLikeConversationalTurn('Выполни шаг #1.1 из плана')).toBe(false)
  })

  it('runtime error logs are not casual or conversational', () => {
    const log =
      'Press any key...\nв чем проблема?\n\n> vite\nTraceback (most recent call last):\nImportError: cannot import name encode\nError: Cannot find native binding'
    expect(looksLikeRuntimeErrorReport(log)).toBe(true)
    expect(looksLikeConversationalTurn(log)).toBe(false)
    expect(looksLikeCasualChat(log)).toBe(false)
    expect(looksLikeConversationalTurn('проблемы с запуском')).toBe(false)
    expect(looksLikeRuntimeErrorReport('проблемы с запуском')).toBe(true)
  })

  it('short fix commands are not casual chat', () => {
    expect(looksLikeShortFixCommand('пофикси')).toBe(true)
    expect(looksLikeShortFixCommand('делай правки')).toBe(true)
    expect(looksLikeCasualChat('пофикси')).toBe(false)
    expect(looksLikeConversationalTurn('пофикси')).toBe(false)
    expect(looksLikeAdjustmentRequest('пофикси')).toBe(true)
    const ctx = 'Backend: ImportError ecdsa.der encode. Frontend: vite rolldown binding.'
    expect(looksLikeFixContinuation('делай правки', ctx)).toBe(true)
    expect(looksLikeFixContinuation('привет', ctx)).toBe(false)
  })

  it('chat execute handoff picks creation goal from prior messages', () => {
    const handoff =
      'Выполни то, о чём мы договорились в этом чате: read_file → write_file → finish_task.'
    const chatGoal = 'Сможешь создать лендинг на свой ai ide проект Februus'
    expect(looksLikeChatExecuteHandoff(handoff)).toBe(true)
    expect(looksLikeCreationRequest(handoff)).toBe(false)
    expect(looksLikeCreationFromChatContext(handoff, chatGoal)).toBe(true)
    const effective = resolveEffectiveBuildTask(handoff, chatGoal)
    expect(effective).toContain('лендинг')
    expect(effective).toContain('Цель из чата')
  })
})

describe('proseFileExtract', () => {
  it('extracts package.json from json fence', () => {
    const text = 'Here:\n```json\n{\n  "name": "tg"\n}\n```'
    const files = extractFencedFiles(text)
    expect(files).toHaveLength(1)
    expect(files[0].path).toBe('package.json')
    expect(files[0].content).toContain('"name"')
  })
})
