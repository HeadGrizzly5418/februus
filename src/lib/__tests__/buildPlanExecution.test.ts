import { describe, expect, it } from 'vitest'
import {
  buildExecutionSnippet,
  suggestExecutePaths,
  getActivePlanTask,
} from '../buildPlan'
import type { SpecTask } from '../spec/specRunner'

describe('buildPlan execution', () => {
  it('suggestExecutePaths picks cmake/vcpkg from task title', () => {
    const task: SpecTask = {
      id: 1.1,
      title: 'Настроить CMake и vcpkg',
      status: 'in_progress',
    }
    const paths = suggestExecutePaths(task)
    expect(paths).toContain('CMakeLists.txt')
    expect(paths).toContain('vcpkg.json')
  })

  it('execution snippet tells agent to write code not replan', () => {
    const md = [
      '# Tasks',
      '',
      '- [~] 1.1 Настроить CMake',
      '- [ ] 2. Core',
    ].join('\n')
    const snippet = buildExecutionSnippet('.februus/specs/x/tasks.md', md, getActivePlanTask(md)!)
    expect(snippet).toContain('СЛЕДУЮЩИЙ tool')
    expect(snippet).toContain('НЕ read_file')
    expect(snippet).toContain('артефакты текущей задачи')
  })
})
