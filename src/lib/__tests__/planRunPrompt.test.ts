import { describe, expect, it } from 'vitest'
import { buildPlanRunAllUserPrompt, buildPlanRunUserPrompt } from '../planRunPrompt'
import type { SpecTask } from '../spec/specRunner'

describe('planRunPrompt', () => {
  it('step prompt is short and domain-agnostic', () => {
    const text = buildPlanRunUserPrompt({
      specId: 'my-api',
      task: { id: 2, title: 'REST handlers', status: 'pending' },
    })
    expect(text).toContain('шаг #2')
    expect(text).toContain('REST handlers')
    expect(text).toContain('tasks.md) уже в контексте')
    expect(text).toContain('task_id=2')
    expect(text).toContain('Сначала: write_file')
    expect(text).not.toMatch(/CMake|aimbot|ESP|vcpkg/i)
  })

  it('includes files from plan when present', () => {
    const text = buildPlanRunUserPrompt({
      specId: 'x',
      task: {
        id: 1,
        title: 'Entry point',
        status: 'pending',
        files: ['src/main.go'],
      },
    })
    expect(text).toContain('`src/main.go`')
  })

  it('run-all lists open steps without domain templates', () => {
    const text = buildPlanRunAllUserPrompt({
      specId: 'bot',
      tasks: [
        { id: 1, title: 'Auth module', status: 'pending' },
        { id: 2, title: 'Webhooks', status: 'in_progress' },
      ],
    })
    expect(text).toContain('#1 Auth module')
    expect(text).toContain('#2 Webhooks [~]')
    expect(text).not.toMatch(/CMake|landing/i)
  })
})
