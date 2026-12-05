/**
 * Юнит-тесты Command_Semantics — интерпретация exit-кодов.
 */

import { describe, it, expect } from 'vitest'
import { interpretCommandResult } from '../commandSemantics'

describe('interpretCommandResult', () => {
  describe('grep / rg', () => {
    it('exit 0 = match — НЕ ошибка', () => {
      expect(interpretCommandResult('grep TODO file.ts', 0).isError).toBe(false)
      expect(interpretCommandResult('rg "fn main"', 0).isError).toBe(false)
    })
    it('exit 1 = no match — НЕ ошибка, со специальным сообщением', () => {
      const r = interpretCommandResult('grep XYZ file.ts', 1)
      expect(r.isError).toBe(false)
      expect(r.message).toContain('не найден')
    })
    it('exit 2+ = ошибка', () => {
      expect(interpretCommandResult('grep TODO file.ts', 2).isError).toBe(true)
      expect(interpretCommandResult('rg', 130).isError).toBe(true)
    })
  })

  describe('find', () => {
    it('exit 1 = некоторые директории недоступны (не fatal)', () => {
      const r = interpretCommandResult('find / -name "*.ts"', 1)
      expect(r.isError).toBe(false)
      expect(r.message).toContain('недоступны')
    })
    it('exit 2 = ошибка', () => {
      expect(interpretCommandResult('find', 2).isError).toBe(true)
    })
  })

  describe('diff', () => {
    it('exit 1 = различаются (не ошибка)', () => {
      const r = interpretCommandResult('diff a.txt b.txt', 1)
      expect(r.isError).toBe(false)
      expect(r.message).toContain('различаются')
    })
  })

  describe('test / [', () => {
    it('exit 1 = condition false', () => {
      expect(interpretCommandResult('test -f foo', 1).isError).toBe(false)
      expect(interpretCommandResult('[ -f foo ]', 1).isError).toBe(false)
    })
  })

  describe('pentest recon (curl, where, nmap)', () => {
    it('curl.exe exit 1 — не ошибка для разведки', () => {
      const r = interpretCommandResult('curl.exe -sI "https://x/.env" 2>$null', 1)
      expect(r.isError).toBe(false)
      expect(r.message).toMatch(/разведк/i)
    })
    it('where.exe exit 1 — tool not installed', () => {
      expect(interpretCommandResult('where.exe nmap 2>$null', 1).isError).toBe(false)
    })
  })

  describe('default semantic — другие команды', () => {
    it('exit 0 = OK', () => {
      expect(interpretCommandResult('npm install', 0).isError).toBe(false)
    })
    it('exit != 0 = ошибка', () => {
      expect(interpretCommandResult('npm install', 1).isError).toBe(true)
      expect(interpretCommandResult('ls', 130).isError).toBe(true)
    })
  })

  describe('pipeline — берётся последняя команда', () => {
    it('cat | grep — семантика grep', () => {
      const r = interpretCommandResult('cat file | grep XYZ', 1)
      expect(r.isError).toBe(false)
      expect(r.message).toContain('не найден')
    })
    it('echo && find — семантика find', () => {
      const r = interpretCommandResult('echo hi && find . -name "*.ts"', 1)
      expect(r.isError).toBe(false)
    })
  })
})
