import { describe, expect, it } from 'vitest'
import {
  evaluateContinueAfterStop,
  MAX_EMPTY_AGENT_ROUNDS,
  shouldStopConsecutiveExplore,
  MAX_CONSECUTIVE_EXPLORE,
} from '../agentLoopPolicy'

describe('agentLoopPolicy', () => {
  const base = {
    mode: 'build' as const,
    casualChat: false,
    toolFinished: false,
    round: 1,
    maxRounds: 200,
    text: '',
    toolCallsInRound: 0,
    emptyRounds: 0,
  }

  it('stops casual chat after one text round (no continue nudge)', () => {
    expect(
      evaluateContinueAfterStop({
        ...base,
        casualChat: true,
        text: 'Привет! Да, я Februus.',
      }).shouldContinue,
    ).toBe(false)
  })

  it('stops when finish_task already ran', () => {
    expect(
      evaluateContinueAfterStop({ ...base, toolFinished: true, text: 'done' }).shouldContinue,
    ).toBe(false)
  })

  it('stops in plan mode without nudging', () => {
    expect(
      evaluateContinueAfterStop({ ...base, mode: 'plan', text: 'Here is the plan.' })
        .shouldContinue,
    ).toBe(false)
  })

  it('stops on prose-only without tools (no archive loop hang)', () => {
    const proseOnly = evaluateContinueAfterStop({
      ...base,
      textOnlyTurn: true,
      text: 'Вот ответ на ваш вопрос…',
      toolCallsInRound: 0,
    })
    expect(proseOnly.shouldContinue).toBe(false)
    expect(proseOnly.shouldArchiveProse).toBe(false)
  })

  it('stops pentest-lab style text-only delivery (simulated textOnlyTurn)', () => {
    const gate = evaluateContinueAfterStop({
      ...base,
      mode: 'pentest',
      textOnlyTurn: true,
      text: 'Вот три варианта…',
      toolCallsInRound: 0,
    })
    expect(gate.shouldContinue).toBe(false)
    expect(gate.shouldArchiveProse).toBe(false)
  })

  it('nudges agentic prose-only toward tools', () => {
    const proseOnly = evaluateContinueAfterStop({
      ...base,
      text: 'Создаю package.json…',
      toolCallsInRound: 0,
    })
    expect(proseOnly.shouldContinue).toBe(true)
    expect(proseOnly.shouldArchiveProse).toBe(true)
  })

  it('does not treat LLM steps alone as work — only tool calls or text', () => {
    const empty = evaluateContinueAfterStop({
      ...base,
      text: '',
      toolCallsInRound: 0,
    })
    expect(empty.shouldContinue).toBe(true)
    expect(empty.emptyRounds).toBe(1)
  })

  it('resets empty round counter when tools ran', () => {
    expect(
      evaluateContinueAfterStop({
        ...base,
        emptyRounds: 3,
        toolCallsInRound: 2,
        text: '',
      }).emptyRounds,
    ).toBe(0)
  })

  it(`stops after ${MAX_EMPTY_AGENT_ROUNDS} empty rounds`, () => {
    const gate = evaluateContinueAfterStop({
      ...base,
      emptyRounds: MAX_EMPTY_AGENT_ROUNDS - 1,
      text: '',
      toolCallsInRound: 0,
    })
    expect(gate.shouldContinue).toBe(false)
    expect(gate.emptyRounds).toBe(MAX_EMPTY_AGENT_ROUNDS)
  })

  it('counts broken tool xml as empty round (no infinite prose loop)', () => {
    const gate = evaluateContinueAfterStop({
      ...base,
      text: '<read_file>missing path</read_file>',
      toolCallsInRound: 0,
    })
    expect(gate.emptyRounds).toBe(1)
    expect(gate.shouldArchiveProse).toBe(false)
  })
})

describe('shouldStopConsecutiveExplore (doom-loop guard)', () => {
  it('does not stop on first explore round', () => {
    const r = shouldStopConsecutiveExplore(0, ['list_files'])
    expect(r.stop).toBe(false)
    expect(r.next).toBe(1)
  })

  it('resets counter on mutate tools', () => {
    const r = shouldStopConsecutiveExplore(3, ['write_file', 'str_replace'])
    expect(r.stop).toBe(false)
    expect(r.next).toBe(0)
  })

  it('resets counter on finish_task', () => {
    const r = shouldStopConsecutiveExplore(4, ['finish_task'])
    expect(r.stop).toBe(false)
    expect(r.next).toBe(0)
  })

  it(`stops after ${MAX_CONSECUTIVE_EXPLORE} consecutive explore rounds`, () => {
    let counter = 0
    for (let i = 0; i < MAX_CONSECUTIVE_EXPLORE - 1; i++) {
      const r = shouldStopConsecutiveExplore(counter, ['read_file'])
      expect(r.stop).toBe(false)
      counter = r.next
    }
    const final = shouldStopConsecutiveExplore(counter, ['list_files'])
    expect(final.stop).toBe(true)
    expect(final.next).toBe(MAX_CONSECUTIVE_EXPLORE)
  })

  it('counts mixed explore tools (list+read+find) as consecutive', () => {
    const r1 = shouldStopConsecutiveExplore(0, ['list_files'])
    const r2 = shouldStopConsecutiveExplore(r1.next, ['read_file'])
    const r3 = shouldStopConsecutiveExplore(r2.next, ['find_files'])
    expect(r3.stop).toBe(false)
    expect(r3.next).toBe(3)
  })

  it('does not count a mixed round (explore + mutate) as explore', () => {
    const r = shouldStopConsecutiveExplore(2, ['read_file', 'write_file'])
    expect(r.stop).toBe(false)
    expect(r.next).toBe(0)
  })

  it('returns stop=false and next=0 for empty tool list', () => {
    const r = shouldStopConsecutiveExplore(5, [])
    expect(r.stop).toBe(false)
    expect(r.next).toBe(0)
  })
})
