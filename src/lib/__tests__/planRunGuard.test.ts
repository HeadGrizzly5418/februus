import { describe, expect, it } from 'vitest'
import {
  buildPlanRunCompletionNudge,
  buildPlanRunWriteFirstNudge,
  normalizePlanRunCheckboxNew,
  parsePlanRunArtifactPath,
  planRunCheckboxBlockReason,
  planRunTasksMdBeforeArtifactBlockReason,
  planRunTasksMdReadBlockReason,
  planRunTasksMdStrReplaceBlockReason,
} from '../planRunGuard'

const NESTED = `# Plan
- [~] 1.1 Setup project
- [ ] 1.2 Target
`

describe('planRunGuard', () => {
  const runPrompt =
    'Выполни шаг #1.1 из плана `dota2-cheat` — «Настроить проект: папки, CMake».'

  it('blocks read_file on tasks.md during Plan Run', () => {
    expect(
      planRunTasksMdReadBlockReason('.februus/specs/dota2-cheat/tasks.md', runPrompt),
    ).toMatch(/ЗАБЛОКИРОВАН/)
  })

  it('requires task_id for str_replace on tasks.md', () => {
    expect(
      planRunTasksMdStrReplaceBlockReason(
        '.februus/specs/x/tasks.md',
        runPrompt,
        undefined,
        '[x]',
      ),
    ).toMatch(/task_id=1\.1/)
  })

  it('rejects wrong task_id', () => {
    expect(
      planRunTasksMdStrReplaceBlockReason(
        '.februus/specs/x/tasks.md',
        runPrompt,
        2,
        '[x]',
      ),
    ).toMatch(/task_id=2/)
  })

  it('completion nudge lists created files', () => {
    const nudge = buildPlanRunCompletionNudge(
      runPrompt,
      ['dota2-cheat/CMakeLists.txt', 'dota2-cheat/vcpkg.json'],
      false,
    )
    expect(nudge).toContain('CMakeLists.txt')
    expect(nudge).toContain('task_id=1.1')
    expect(nudge).toContain('finish_task')
  })

  it('completion nudge after checkbox', () => {
    const nudge = buildPlanRunCompletionNudge(runPrompt, ['a.cpp'], true)
    expect(nudge).toContain('finish_task')
    expect(nudge).toMatch(/уже обновлён/)
  })

  it('blocks repeat [x] on done step', () => {
    const md = NESTED.replace('[~]', '[x]')
    expect(
      planRunCheckboxBlockReason(
        md,
        'Выполни шаг #1.1 из плана',
        1.1,
        '[x]',
      ),
    ).toMatch(/УЖЕ \[x\]/)
  })

  it('blocks regression [x] to [~]', () => {
    const md = NESTED.replace('[~]', '[x]')
    expect(
      planRunCheckboxBlockReason(
        md,
        'Выполни шаг #1.1 из плана',
        1.1,
        '[~]',
      ),
    ).toMatch(/ЗАПРЕЩЕНО/)
  })

  it('parses artifact path from step title', () => {
    expect(parsePlanRunArtifactPath('landing/index.html — разметка')).toBe('landing/index.html')
  })

  it('normalizes full task line to checkbox', () => {
    const run =
      'Выполни шаг #2 из плана `x`: «landing/index.html — разметка». new="[x]"'
    expect(
      normalizePlanRunCheckboxNew('- [ ] 2. landing/index.html — разметка', run),
    ).toBe('[ ]')
    expect(normalizePlanRunCheckboxNew('- [x] 2. landing/index.html', run)).toBe('[x]')
    expect(normalizePlanRunCheckboxNew('landing/index.html markup', run)).toBe('[x]')
  })

  it('blocks tasks.md str_replace before artifact', () => {
    const run =
      'Выполни шаг #2 из плана `landing`: «landing/index.html — разметка».'
    expect(
      planRunTasksMdBeforeArtifactBlockReason('.februus/specs/landing/tasks.md', run, false),
    ).toMatch(/write_file\("landing\/index\.html"/)
    expect(
      planRunTasksMdStrReplaceBlockReason(
        '.februus/specs/landing/tasks.md',
        run,
        2,
        '[x]',
        NESTED,
        false,
      ),
    ).toMatch(/сначала создай исходник/)
  })

  it('write-first nudge names target file', () => {
    const nudge = buildPlanRunWriteFirstNudge(
      'Выполни шаг #2 из плана `x`: «landing/index.html — разметка».',
    )
    expect(nudge).toContain('write_file("landing/index.html"')
    expect(nudge).toContain('task_id=2')
  })
})
