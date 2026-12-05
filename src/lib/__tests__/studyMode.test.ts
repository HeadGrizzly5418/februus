import { describe, expect, it } from 'vitest'
import {
  isReadOnlyStudyRequest,
  looksLikeStudyRequest,
  stripAttachedContext,
} from '../buildIntent'
import {
  isProjectStudyPath,
  studyMutatingToolBlockReason,
  PROJECT_STUDY_REL,
} from '../agent/studyMode'

describe('study mode intent', () => {
  it('detects study without mutate', () => {
    expect(isReadOnlyStudyRequest('изучи проект и составь отчёт')).toBe(true)
    expect(isReadOnlyStudyRequest('explore the codebase')).toBe(true)
  })

  it('rejects study + code changes', () => {
    expect(isReadOnlyStudyRequest('изучи проект и создай лендинг')).toBe(false)
    expect(isReadOnlyStudyRequest('изучи и исправь баг в main.ts')).toBe(false)
  })

  it('allows report writing phrasing', () => {
    expect(isReadOnlyStudyRequest('напиши отчёт о структуре проекта')).toBe(true)
    expect(isReadOnlyStudyRequest('напиши landing page')).toBe(false)
  })

  it('strips attached file context', () => {
    const raw = 'изучи проект\n\n[Контекст проекта]\n--- file: x ---'
    expect(stripAttachedContext(raw)).toBe('изучи проект')
    expect(isReadOnlyStudyRequest(raw)).toBe(true)
  })

  it('looksLikeStudyRequest covers report', () => {
    expect(looksLikeStudyRequest('составь отчёт по проекту')).toBe(true)
  })
})

describe('studyMutatingToolBlockReason', () => {
  const study = 'изучи проект'

  it('blocks source writes during study', () => {
    expect(studyMutatingToolBlockReason('src/index.ts', study)).toMatch(/read-only|только/i)
  })

  it('allows project study file', () => {
    expect(studyMutatingToolBlockReason(PROJECT_STUDY_REL, study)).toBeNull()
    expect(isProjectStudyPath('.februus/project-study.md')).toBe(true)
  })

  it('no block outside study mode', () => {
    expect(studyMutatingToolBlockReason('index.html', 'создай index.html')).toBeNull()
  })
})
