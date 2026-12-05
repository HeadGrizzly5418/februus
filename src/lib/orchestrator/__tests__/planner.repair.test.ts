// Regression tests for `repairJson` and `parsePlannerResponse` JSON repair.
//
// User-reported bug: «Planner failed: Expected ',' or '}' after property
// value in JSON at position 10127». Слабые модели (gpt-5.4-nano) часто
// возвращают JSON с сырыми переводами строк внутри строк, smart-quotes
// и trailing-запятыми. `repairJson` должен ремонтировать эти три класса
// артефактов.

import { describe, it, expect } from 'vitest'
import { repairJson, parsePlannerResponse, PlannerRefusalError } from '../roles/planner'

describe('repairJson — best-effort JSON repair for weak-model output', () => {
  it('replaces smart double quotes with ASCII quotes', () => {
    const broken = '{ \u201Ckey\u201D: \u201Cvalue\u201D }'
    const repaired = repairJson(broken)
    expect(JSON.parse(repaired)).toEqual({ key: 'value' })
  })

  it('escapes raw newlines inside strings', () => {
    const broken = '{ "k": "line1\nline2" }'
    const repaired = repairJson(broken)
    expect(JSON.parse(repaired)).toEqual({ k: 'line1\nline2' })
  })

  it('removes trailing commas before } and ]', () => {
    const broken = '{ "a": 1, "b": [1, 2, 3,], }'
    const repaired = repairJson(broken)
    expect(JSON.parse(repaired)).toEqual({ a: 1, b: [1, 2, 3] })
  })

  it('combines all three fixes in a single pass', () => {
    const broken =
      '{ \u201Cname\u201D: \u201Cmini\nchat\u201D, \u201Carr\u201D: [1, 2, 3,], }'
    const repaired = repairJson(broken)
    expect(JSON.parse(repaired)).toEqual({ name: 'mini\nchat', arr: [1, 2, 3] })
  })

  it('is idempotent on already-valid JSON', () => {
    const valid = '{"a":1,"b":"x\\ny","c":[1,2,3]}'
    expect(repairJson(valid)).toBe(valid)
  })

  it('does not eat backslash escapes already in the string', () => {
    const valid = '{"path":"C:\\\\Users\\\\test"}'
    const repaired = repairJson(valid)
    expect(JSON.parse(repaired)).toEqual({ path: 'C:\\Users\\test' })
  })
})

describe('parsePlannerResponse — auto-repair on parse failure', () => {
  it('parses a valid plan as before', () => {
    const valid = JSON.stringify({
      id: 'demo',
      goal: 'demo plan',
      subtasks: [
        {
          id: 'task-1',
          title: 'first',
          description: 'do thing',
          language: 'ts',
          files: ['a.ts'],
          dependsOn: [],
        },
      ],
    })
    const plan = parsePlannerResponse(valid)
    expect(plan.id).toBe('demo')
    expect(plan.subtasks).toHaveLength(1)
  })

  it('repairs a plan with raw newlines in description (regression)', () => {
    // Имитирует то что выдаёт gpt-5.4-nano: description с literal '\n'.
    const broken =
      '{\n' +
      '  "id": "mini-chat",\n' +
      '  "goal": "build mini chat",\n' +
      '  "subtasks": [\n' +
      '    {\n' +
      '      "id": "task-1",\n' +
      '      "title": "scaffold",\n' +
      '      "description": "create files\nincluding package.json\nand vite.config",\n' +
      '      "language": "js",\n' +
      '      "files": ["package.json"],\n' +
      '      "dependsOn": []\n' +
      '    }\n' +
      '  ]\n' +
      '}'
    const plan = parsePlannerResponse(broken)
    expect(plan.id).toBe('mini-chat')
    expect(plan.subtasks[0].description).toContain('package.json')
  })

  it('repairs a plan wrapped in ```json fences with smart quotes', () => {
    const broken =
      '```json\n' +
      '{\n' +
      '  \u201Cid\u201D: \u201Cdemo\u201D,\n' +
      '  \u201Cgoal\u201D: \u201Cbuild it\u201D,\n' +
      '  \u201Csubtasks\u201D: [\n' +
      '    { \u201Cid\u201D: \u201Ctask-1\u201D, \u201Ctitle\u201D: \u201Cstep\u201D, \u201Cdescription\u201D: \u201Cdo\u201D, \u201Clanguage\u201D: \u201Cts\u201D, \u201Cfiles\u201D: [\u201Ca.ts\u201D], \u201CdependsOn\u201D: [] }\n' +
      '  ]\n' +
      '}\n' +
      '```'
    const plan = parsePlannerResponse(broken)
    expect(plan.id).toBe('demo')
  })
})


describe('parsePlannerResponse — refusal detection', () => {
  it('throws PlannerRefusalError for "I\'m sorry" prefix', () => {
    const refusal = "I'm sorry, but I can't help with that request."
    expect(() => parsePlannerResponse(refusal)).toThrow(PlannerRefusalError)
  })

  it('throws PlannerRefusalError for "Я не могу" (Russian)', () => {
    const refusal = 'Я не могу составить план для этой задачи.'
    expect(() => parsePlannerResponse(refusal)).toThrow(PlannerRefusalError)
  })

  it('throws PlannerRefusalError when response has no `{` at all', () => {
    expect(() => parsePlannerResponse('hello world, no json here')).toThrow(
      PlannerRefusalError,
    )
  })

  it('does not throw refusal for valid JSON that happens to start with prose word', () => {
    // Edge-case: response starts with prose, then has valid JSON.
    const mixed =
      'Here is the plan:\n' +
      JSON.stringify({
        id: 'demo',
        goal: 'demo',
        subtasks: [
          {
            id: 'task-1',
            title: 'do',
            description: 'do',
            language: 'ts',
            files: ['a.ts'],
            dependsOn: [],
          },
        ],
      })
    const plan = parsePlannerResponse(mixed)
    expect(plan.id).toBe('demo')
  })
})
