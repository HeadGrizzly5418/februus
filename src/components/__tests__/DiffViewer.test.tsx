/**
 * Component test: DiffViewer рендерит 3 кнопки на каждый ханк
 *
 * Requirements 1.3
 *
 * Проверяем:
 *  - Для каждого ханка рендерятся кнопки «Применить ханк», «Отклонить ханк»
 *    и глобальная «Применить все» (3 кнопки на ханк в совокупности).
 *  - Кнопка «Применить все» присутствует в заголовке.
 *  - Клик «Отклонить ханк» меняет состояние кнопки.
 *  - Клик «Применить ханк» вызывает onApply с правильными decisions.
 */

import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { DiffViewer } from '../DiffViewer'
import type { Hunk } from '../../types/diff'

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeHunk(oldStart: number, newStart: number): Hunk {
  return {
    oldStart,
    oldLines: 2,
    newStart,
    newLines: 2,
    lines: [
      { kind: ' ', text: 'context line' },
      { kind: '-', text: 'old line' },
      { kind: '+', text: 'new line' },
      { kind: ' ', text: 'context line 2' },
    ],
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('DiffViewer', () => {
  it('renders "Применить все" button in header', () => {
    const hunks = [makeHunk(1, 1)]
    render(
      <DiffViewer
        filePath="src/foo.ts"
        hunks={hunks}
        onApply={vi.fn(async () => null)}
        hasProject
      />,
    )
    expect(screen.getByText(/Применить все/i)).toBeInTheDocument()
  })

  it('renders "Применить ханк" and "Отклонить ханк" buttons for each hunk', () => {
    const hunks = [makeHunk(1, 1), makeHunk(20, 20)]
    render(
      <DiffViewer
        filePath="src/foo.ts"
        hunks={hunks}
        onApply={vi.fn(async () => null)}
        hasProject
      />,
    )

    // Each hunk has its own "Применить ханк" button.
    const applyHunkBtns = screen.getAllByTitle('Применить только этот ханк')
    expect(applyHunkBtns).toHaveLength(2)

    // Each hunk has its own "Отклонить ханк" button.
    const rejectHunkBtns = screen.getAllByTitle('Отклонить ханк')
    expect(rejectHunkBtns).toHaveLength(2)
  })

  it('has 3 action buttons per hunk (apply-hunk, reject-hunk, apply-all)', () => {
    const hunks = [makeHunk(1, 1)]
    render(
      <DiffViewer
        filePath="src/foo.ts"
        hunks={hunks}
        onApply={vi.fn(async () => null)}
        hasProject
      />,
    )

    // 1 × "Применить все" + 1 × "Применить ханк" + 1 × "Отклонить ханк" = 3
    const applyAll = screen.getByText(/Применить все/i)
    const applyHunk = screen.getByTitle('Применить только этот ханк')
    const rejectHunk = screen.getByTitle('Отклонить ханк')

    expect(applyAll).toBeInTheDocument()
    expect(applyHunk).toBeInTheDocument()
    expect(rejectHunk).toBeInTheDocument()
  })

  it('calls onApply with all-apply decisions when "Применить все" is clicked', async () => {
    const hunks = [makeHunk(1, 1), makeHunk(20, 20)]
    const onApply = vi.fn(async () => null)
    render(
      <DiffViewer
        filePath="src/foo.ts"
        hunks={hunks}
        onApply={onApply}
        hasProject
      />,
    )

    fireEvent.click(screen.getByText(/Применить все/i))
    await waitFor(() => expect(onApply).toHaveBeenCalledOnce())
    expect(onApply).toHaveBeenCalledWith(['apply', 'apply'])
  })

  it('calls onApply with single-hunk decision when "Применить ханк" is clicked', async () => {
    const hunks = [makeHunk(1, 1), makeHunk(20, 20)]
    const onApply = vi.fn(async () => null)
    render(
      <DiffViewer
        filePath="src/foo.ts"
        hunks={hunks}
        onApply={onApply}
        hasProject
      />,
    )

    // Click the first "Применить ханк" button.
    const applyHunkBtns = screen.getAllByTitle('Применить только этот ханк')
    fireEvent.click(applyHunkBtns[0])
    await waitFor(() => expect(onApply).toHaveBeenCalledOnce())
    // First hunk apply, second reject.
    expect(onApply).toHaveBeenCalledWith(['apply', 'reject'])
  })

  it('toggles hunk to rejected when "Отклонить ханк" is clicked', async () => {
    const hunks = [makeHunk(1, 1)]
    const onApply = vi.fn(async () => null)
    render(
      <DiffViewer
        filePath="src/foo.ts"
        hunks={hunks}
        onApply={onApply}
        hasProject
      />,
    )

    // Click reject — button text changes to "Отклонён".
    fireEvent.click(screen.getByTitle('Отклонить ханк'))
    expect(screen.getByTitle('Включить ханк')).toBeInTheDocument()

    // After rejecting, "Применить все" is disabled (no pending apply hunks).
    const applyAllBtn = screen.getByText(/Применить все/i).closest('button')
    expect(applyAllBtn).toBeDisabled()

    // Toggle back to apply.
    fireEvent.click(screen.getByTitle('Включить ханк'))
    expect(screen.getByTitle('Отклонить ханк')).toBeInTheDocument()

    // Now apply all — should pass 'apply' for this hunk.
    fireEvent.click(screen.getByText(/Применить все/i))
    await waitFor(() => expect(onApply).toHaveBeenCalledOnce())
    expect(onApply).toHaveBeenCalledWith(['apply'])
  })

  it('shows error message when onApply returns an error string', async () => {
    const hunks = [makeHunk(1, 1)]
    const onApply = vi.fn(async () => 'Файл не найден')
    render(
      <DiffViewer
        filePath="src/foo.ts"
        hunks={hunks}
        onApply={onApply}
        hasProject
      />,
    )

    fireEvent.click(screen.getByText(/Применить все/i))
    await waitFor(() => expect(screen.getByText('Файл не найден')).toBeInTheDocument())
  })

  it('renders diff lines with correct content', () => {
    const hunks = [makeHunk(1, 1)]
    render(
      <DiffViewer
        filePath="src/foo.ts"
        hunks={hunks}
        onApply={vi.fn(async () => null)}
        hasProject
      />,
    )

    expect(screen.getByText('old line')).toBeInTheDocument()
    expect(screen.getByText('new line')).toBeInTheDocument()
  })
})
