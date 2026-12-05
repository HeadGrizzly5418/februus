/**
 * Юнит-тесты Comment_Label (порт claude-code/tools/BashTool/commentLabel.ts).
 */

import { describe, it, expect } from 'vitest'
import { extractCommandCommentLabel } from '../commentLabel'

describe('extractCommandCommentLabel', () => {
  it('возвращает текст после # из первой строки', () => {
    expect(extractCommandCommentLabel('# проверка типов\nnpm run check')).toBe(
      'проверка типов',
    )
  })

  it('обрезает множественные # и пробелы', () => {
    expect(extractCommandCommentLabel('## заголовок\nls')).toBe('заголовок')
    expect(extractCommandCommentLabel('#   спейсы\nls')).toBe('спейсы')
  })

  it('возвращает undefined для shebang #!', () => {
    expect(extractCommandCommentLabel('#!/bin/bash\necho hi')).toBeUndefined()
  })

  it('возвращает undefined если первая строка не комментарий', () => {
    expect(extractCommandCommentLabel('npm run dev')).toBeUndefined()
    expect(extractCommandCommentLabel('echo # not a comment')).toBeUndefined()
  })

  it('возвращает undefined для пустого комментария', () => {
    expect(extractCommandCommentLabel('#\nls')).toBeUndefined()
    expect(extractCommandCommentLabel('#   \nls')).toBeUndefined()
  })

  it('работает на однострочной команде с комментарием', () => {
    expect(extractCommandCommentLabel('# одна строка')).toBe('одна строка')
  })

  it('работает с английским текстом', () => {
    expect(extractCommandCommentLabel('# run linter\nnpm run lint')).toBe(
      'run linter',
    )
  })
})
