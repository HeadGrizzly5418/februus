import { describe, expect, it } from 'vitest'
import {
  inferPathFromFileBody,
  looksLikeBrokenToolXml,
  looksLikeExecutableToolMarkup,
  parseAllXmlWriteFiles,
  parseFunctionFormatToolCall,
  parseTextToolCalls,
} from '../xmlToolFallback'
import { looksLikeProseOnlyAssistant } from '../buildIntent'

describe('xmlToolFallback', () => {
  it('parses package.json inside bare write_file tags', () => {
    const text = `<write_file> { "name": "februus-telegram", "version": "1.0.0", "main": "src/main.js" } </write_file>`
    const files = parseAllXmlWriteFiles(text)
    expect(files).toHaveLength(1)
    expect(files[0].path).toBe('package.json')
    expect(files[0].content).toContain('februus-telegram')
  })

  it('parses function=write_file with parameter blocks (Qwen-style)', () => {
    const text = [
      '<function=write_file>',
      '<parameter=path>package.json</parameter>',
      '<parameter=content>{ "name": "telegram-clone", "version": "1.0.0", "main": "main.js" }</parameter>',
      '</function>',
    ].join('\n')
    const files = parseAllXmlWriteFiles(text)
    expect(files).toHaveLength(1)
    expect(files[0].path).toBe('package.json')
    expect(files[0].content).toContain('telegram-clone')
  })

  it('parses streaming function=write_file without closing tags', () => {
    const text = [
      '<function=write_file>',
      '<parameter=path>main.js</parameter>',
      '<parameter=content>const { app } = require("electron");',
    ].join('\n')
    const files = parseAllXmlWriteFiles(text)
    expect(files).toHaveLength(1)
    expect(files[0].path).toBe('main.js')
    expect(files[0].content).toContain('electron')
  })

  it('detects function= tool markup as executable', () => {
    expect(
      looksLikeExecutableToolMarkup('<function=write_file><parameter=path>a.ts</parameter>'),
    ).toBe(true)
  })

  it('parses parameter=path / parameter=content blocks inside write_file', () => {
    const text = [
      '<write_file>',
      '<parameter=path>src/main.js</parameter>',
      '<parameter=content>const { app } = require("electron");</parameter>',
      '</write_file>',
    ].join('')
    const files = parseAllXmlWriteFiles(text)
    expect(files).toHaveLength(1)
    expect(files[0].path).toBe('src/main.js')
    expect(files[0].content).toContain('electron')
  })

  it('parses multiple write_file blocks', () => {
    const text = [
      '<write_file>{"name":"a","version":"1.0.0"}</write_file>',
      '<write_file path="README.md"># Hi</write_file>',
    ].join('\n')
    const files = parseAllXmlWriteFiles(text)
    expect(files.length).toBeGreaterThanOrEqual(2)
    expect(files.some((f) => f.path === 'package.json')).toBe(true)
    expect(files.some((f) => f.path === 'README.md')).toBe(true)
  })

  it('detects broken tool xml', () => {
    expect(looksLikeBrokenToolXml('<write_file>not json and not code</write_file>')).toBe(true)
    expect(
      looksLikeBrokenToolXml('<write_file path="x.ts">export {}</write_file>'),
    ).toBe(false)
  })

  it('parseFunctionFormatToolCall extracts args', () => {
    const tc = parseFunctionFormatToolCall(
      '<function=read_file><parameter=path>src/app.ts</parameter></function>',
    )
    expect(tc?.name).toBe('read_file')
    expect(tc?.args.path).toBe('src/app.ts')
  })

  it('parseTextToolCalls handles legacy read_file with nested path', () => {
    const calls = parseTextToolCalls(
      'Проверю файл\n<read_file>\n<path>start.bat</path>\n</read_file>',
    )
    expect(calls).toHaveLength(1)
    expect(calls[0].name).toBe('read_file')
    expect(calls[0].args.path).toBe('start.bat')
  })

  it('parseTextToolCalls handles orphan path before closing read_file', () => {
    const calls = parseTextToolCalls('<path>start.bat</path> </read_file>')
    expect(calls[0]?.args.path).toBe('start.bat')
  })

  it('parseTextToolCalls executes write_file blocks via parseAllXmlWriteFiles', () => {
    const calls = parseTextToolCalls('<write_file path="a.txt">hello</write_file>')
    expect(calls[0]?.name).toBe('write_file')
    expect(calls[0]?.args.path).toBe('a.txt')
    expect(calls[0]?.args.content).toBe('hello')
  })

  it('detects broken read_file markup as broken', () => {
    expect(looksLikeBrokenToolXml('<read_file>no path here</read_file>')).toBe(true)
  })

  it('infers electron main path', () => {
    expect(
      inferPathFromFileBody("const { app } = require('electron');"),
    ).toBe('main.js')
  })
})

describe('buildIntent with broken xml', () => {
  it('treats malformed write_file as prose-only failure', () => {
    expect(
      looksLikeProseOnlyAssistant(
        'создай телеграм\n<write_file>без пути и без json</write_file>',
      ),
    ).toBe(true)
  })
})
