import { describe, expect, it } from 'vitest'
import {
  looksLikeTasksMdCheckboxEdit,
  parseTaskLineSuffix,
  replaceTasksMdCheckbox,
  replaceTasksMdCheckboxResult,
} from '../tasksMdReplace'
import { nativeToLegacyToolCall } from '../../session/toolBridge'
import { parseTasksMd } from '../spec/specRunner'

const TASKS = `# Tasks

- [ ] 1. First task
- [ ] 2. Second task
`

const NESTED = `# Чит для Dota 2 — план разработки

## 1. Подготовка окружения
- [~] 1.1 Настроить проект: папки, система сборки (CMake/MSVC), зависимости
- [ ] 1.2 Определить таргет: External (RPM) или Internal (DLL injection)
`

describe('replaceTasksMdCheckboxResult noop', () => {
  it('detects already [x]', () => {
    const md = `- [x] 1.1 Setup`
    const r = replaceTasksMdCheckboxResult(md, { old: '[~]', new: '[x]', taskId: 1.1 })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.changed).toBe(false)
      if (!r.changed) expect(r.status).toBe('done')
    }
  })
})

describe('parseTaskLineSuffix', () => {
  it('parses integer id with dot', () => {
    expect(parseTaskLineSuffix('1. First task')).toEqual({
      id: 1,
      idLabel: '1',
      title: 'First task',
    })
  })

  it('parses decimal id 1.1', () => {
    expect(parseTaskLineSuffix('1.1 Настроить проект')).toEqual({
      id: 1.1,
      idLabel: '1.1',
      title: 'Настроить проект',
    })
  })
})

describe('parseTasksMd nested ids', () => {
  it('assigns distinct ids for 1.1 and 1.2', () => {
    const { tasks } = parseTasksMd(NESTED)
    expect(tasks).toHaveLength(2)
    expect(tasks[0].id).toBe(1.1)
    expect(tasks[0].title).toBe('Настроить проект: папки, система сборки (CMake/MSVC), зависимости')
    expect(tasks[1].id).toBe(1.2)
  })
})

describe('replaceTasksMdCheckbox', () => {
  it('marks task 1 in progress by taskId', () => {
    const out = replaceTasksMdCheckbox(TASKS, { old: '[ ]', new: '[~]', taskId: 1 })
    expect(out).toContain('- [~] 1. First task')
    expect(out).toContain('- [ ] 2. Second task')
  })

  it('marks first open task when no taskId', () => {
    const out = replaceTasksMdCheckbox(TASKS, { old: '[ ]', new: '[x]' })
    expect(out).toContain('- [x] 1. First task')
    expect(out).toContain('- [ ] 2. Second task')
  })

  it('updates checkbox when old_string has [ ] but file has [~]', () => {
    const out = replaceTasksMdCheckbox(NESTED, {
      old: '- [ ] 1.1 Настроить проект: папки, система сборки (CMake/MSVC), зависимости',
      new: '- [x] 1.1 Настроить проект: папки, система сборки (CMake/MSVC), зависимости',
    })
    expect(out).toContain('- [x] 1.1 Настроить проект')
    expect(out).toContain('- [ ] 1.2 Определить таргет')
  })

  it('marks 1.2 in progress via task_id even if old checkbox wrong', () => {
    const out = replaceTasksMdCheckbox(NESTED, {
      old: '[ ]',
      new: '[~]',
      taskId: 1.2,
    })
    expect(out).toContain('- [~] 1.2 Определить таргет')
    expect(out).toContain('- [~] 1.1 Настроить')
  })

  it('does not revert [x] back to [~]', () => {
    const md = `- [x] 1.1 Done task\n- [ ] 1.2 Next`
    const out = replaceTasksMdCheckbox(md, {
      old: '- [ ] 1.1 Done task',
      new: '- [~] 1.1 Done task',
      taskId: 1.1,
    })
    expect(out).toBe(md)
  })
})

describe('looksLikeTasksMdCheckboxEdit', () => {
  it('detects full task line', () => {
    expect(looksLikeTasksMdCheckboxEdit('- [ ] 1. Foo', '- [x] 1. Foo')).toBe(true)
  })

  it('detects task_id path', () => {
    expect(looksLikeTasksMdCheckboxEdit('', '[x]', 2)).toBe(true)
  })
})

describe('toolBridge str_replace aliases', () => {
  it('maps file/filepath aliases for path', () => {
    expect(
      nativeToLegacyToolCall('str_replace', {
        filepath: 'src/app.ts',
        old: 'a',
        new: 'b',
      }),
    ).toMatchObject({ kind: 'replace', path: 'src/app.ts' })

    expect(
      nativeToLegacyToolCall('list_files', { file: 'output' }),
    ).toMatchObject({ kind: 'list', path: 'output' })
  })

  it('maps find/replace aliases from weak models', () => {
    const call = nativeToLegacyToolCall('str_replace', {
      path: 'tasks.md',
      find: '[~]',
      replace: '[x]',
    })
    expect(call).toMatchObject({ kind: 'replace', old: '[~]', new: '[x]' })
  })

  it('maps old/new and count as task id', () => {
    const call = nativeToLegacyToolCall('str_replace', {
      path: '.februus/specs/x/tasks.md',
      old: '[ ]',
      new: '[~]',
      count: 1,
    })
    expect(call).toMatchObject({
      kind: 'replace',
      old: '[ ]',
      new: '[~]',
      taskId: 1,
    })
  })

  it('maps task_id field', () => {
    const call = nativeToLegacyToolCall('str_replace', {
      path: '.februus/specs/x/tasks.md',
      task_id: 1.1,
      old: '[ ]',
      new: '[x]',
    })
    expect(call).toMatchObject({ taskId: 1.1 })
  })
})
