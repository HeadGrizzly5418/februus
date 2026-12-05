import { describe, expect, it } from 'vitest'
import {
  changedPathsIncludeAppCode,
  changedPathsIncludePackageJson,
  creationFinishBlockReason,
  launchScriptFinishAllowed,
  noFileToolsFinishBlockReason,
  packageJsonHasElectron,
  planRunStepFinishBlockReason,
  planOnlyFinishAllowed,
  tasksMdHasOpenSteps,
} from '../buildFinishGate'

describe('buildFinishGate', () => {
  it('detects package.json in changed paths', () => {
    expect(changedPathsIncludePackageJson(['package.json'])).toBe(true)
    expect(changedPathsIncludePackageJson(['start.bat'])).toBe(false)
  })

  it('detects app code vs docs only', () => {
    expect(changedPathsIncludeAppCode(['main.js', 'index.html'])).toBe(true)
    expect(changedPathsIncludeAppCode(['start.bat', 'project.md'])).toBe(false)
  })

  it('blocks finish after memory_save only on create request', () => {
    const msg = noFileToolsFinishBlockReason(
      'Создай vk на electron',
      ['memory_save'],
    )
    expect(msg).toMatch(/memory_save/)
    expect(msg).toMatch(/write_file/)
  })

  it('detects open tasks in tasks.md', () => {
    expect(tasksMdHasOpenSteps('- [ ] 1. Task\n- [x] 2. Done')).toBe(true)
    expect(tasksMdHasOpenSteps('- [x] 1. Done\n- [x] 2. Done')).toBe(false)
  })

  it('blocks finish when only start.bat for electron create', async () => {
    const msg = await creationFinishBlockReason({
      userTask: 'Создай vk на electron и start.bat',
      projectRoot: null,
      changedFiles: ['start.bat'],
      toolsUsed: ['write_file'],
    })
    expect(msg).toContain('finish_task')
    expect(msg).toMatch(/исходник|архитектур/i)
  })

  it('allows finish for launch script task after run_command verify', async () => {
    expect(
      launchScriptFinishAllowed({
        userTask: 'создай start.bat в проекте нашем',
        changedFiles: ['start.bat'],
        toolsUsed: ['write_file', 'run_command'],
      }),
    ).toBe(true)
    const msg = await creationFinishBlockReason({
      userTask: 'создай start.bat в проекте нашем',
      projectRoot: 'C:/test',
      changedFiles: ['start.bat'],
      toolsUsed: ['write_file', 'run_command'],
    })
    expect(msg).toBeNull()
  })

  it('blocks finish for launch script without run_command', () => {
    expect(
      launchScriptFinishAllowed({
        userTask: 'создай start.bat в проекте',
        changedFiles: ['start.bat'],
        toolsUsed: ['write_file'],
      }),
    ).toBe(false)
  })

  it('allows verify-only launch script after read + run_command', () => {
    expect(
      launchScriptFinishAllowed({
        userTask: 'создай start.bat в проекте нашем, если он есть проверь его',
        changedFiles: [],
        toolsUsed: ['find_files', 'read_file', 'run_command'],
      }),
    ).toBe(true)
    expect(
      noFileToolsFinishBlockReason(
        'создай start.bat в проекте нашем, если он есть проверь его',
        ['find_files', 'read_file', 'run_command'],
        [],
      ),
    ).toBeNull()
  })

  it('blocks plan run step 2 finish without scaffold files', () => {
    const msg = planRunStepFinishBlockReason(
      'Выполни шаг #2 — Согласовать архитектуру и scaffold',
      ['.februus/specs/x/tasks.md'],
      ['write_file'],
    )
    expect(msg).toMatch(/шаг #2/i)
    expect(msg).toMatch(/scaffold|архитектур/i)
  })

  it('allows plan run step 2 when scaffold files changed', () => {
    const msg = planRunStepFinishBlockReason(
      'шаг #2 архитектура scaffold',
      ['src/main.py', 'app.py'],
      ['write_file'],
    )
    expect(msg).toBeNull()
  })

  it('blocks plan run step 2 without write_file in session', () => {
    const msg = planRunStepFinishBlockReason(
      'Выполни шаг #2 — package.json',
      ['.februus/specs/x/tasks.md'],
      ['read_file'],
    )
    expect(msg).toMatch(/write_file/)
  })

  it('planOnlyFinishAllowed after tasks.md only', () => {
    expect(
      planOnlyFinishAllowed('составь план улучшений', ['.februus/specs/x/tasks.md'], ['write_file']),
    ).toBe(true)
  })

  it('packageJsonHasElectron', () => {
    expect(
      packageJsonHasElectron({
        dependencies: { electron: '^30.0.0' },
      }),
    ).toBe(true)
    expect(packageJsonHasElectron({ name: 'x' })).toBe(false)
  })
})
