/**
 * Юнит-тесты Destructive_Warning.
 *
 * Покрытие — все категории (git, rm, sql, k8s, terraform) + проверка,
 * что safe-команды не триггерят false-positive.
 */

import { describe, it, expect } from 'vitest'
import {
  getAllDestructiveWarnings,
  getDestructiveWarning,
} from '../destructiveWarning'

describe('getDestructiveWarning — git', () => {
  it.each([
    ['git reset --hard HEAD', 'незакоммиченные'],
    ['git reset --hard origin/main', 'незакоммиченные'],
    ['git push origin main --force', 'force push'],
    ['git push --force-with-lease origin main', 'force push'],
    ['git push origin main -f', 'force push'],
    ['git clean -fd', 'untracked'],
    ['git clean -f .', 'untracked'],
    ['git checkout .', 'working tree'],
    ['git checkout -- .', 'working tree'],
    ['git restore .', 'working tree'],
    ['git stash drop', 'stash'],
    ['git stash clear', 'stash'],
    ['git branch -D feature/x', 'ветку'],
    ['git commit -m "fix" --no-verify', 'pre-commit'],
    ['git commit --amend --no-edit', 'последний коммит'],
  ])('блокирует: %s', (cmd, expectedSubstring) => {
    const warning = getDestructiveWarning(cmd)
    expect(warning).not.toBeNull()
    expect(warning!.toLowerCase()).toContain(expectedSubstring.toLowerCase())
  })

  it('git clean с --dry-run или -n НЕ помечается опасным (мы только смотрим)', () => {
    expect(getDestructiveWarning('git clean -fdn')).toBeNull()
    expect(getDestructiveWarning('git clean --dry-run -fd')).toBeNull()
  })
})

describe('getDestructiveWarning — rm', () => {
  it('помечает rm -rf', () => {
    expect(getDestructiveWarning('rm -rf node_modules')).toContain('rm -rf')
    expect(getDestructiveWarning('rm -fr build')).toContain('rm -rf')
  })
  it('помечает rm -r без -f', () => {
    expect(getDestructiveWarning('rm -r dist')).toContain('Рекурсивное')
  })
  it('помечает rm -f отдельный файл', () => {
    expect(getDestructiveWarning('rm -f tmp.log')).toContain('Принудительное')
  })
  it('не помечает обычный rm одного файла', () => {
    expect(getDestructiveWarning('rm tmp.log')).toBeNull()
  })
})

describe('getDestructiveWarning — sql/infra', () => {
  it('SQL DROP/TRUNCATE', () => {
    expect(getDestructiveWarning('DROP TABLE users')).toContain('DROP')
    expect(getDestructiveWarning('TRUNCATE TABLE logs')).toContain('TRUNCATE')
    expect(getDestructiveWarning('drop database mydb')).toContain('DROP')
  })
  it('DELETE FROM без WHERE', () => {
    expect(getDestructiveWarning('DELETE FROM users')).toContain('WHERE')
    expect(getDestructiveWarning('DELETE FROM logs;')).toContain('WHERE')
  })
  it('DELETE FROM с WHERE — НЕ помечается', () => {
    // Регулярка матчит только bare DELETE FROM table;|"|'|EOL — с WHERE
    // на той же строке без терминатора не матчится.
    expect(getDestructiveWarning('DELETE FROM users WHERE id=1')).toBeNull()
  })
  it('kubectl delete', () => {
    expect(getDestructiveWarning('kubectl delete pod web-1')).toContain(
      'Kubernetes',
    )
  })
  it('terraform destroy', () => {
    expect(getDestructiveWarning('terraform destroy -auto-approve')).toContain(
      'Terraform',
    )
  })
})

describe('getDestructiveWarning — false positives', () => {
  it.each([
    'ls -la',
    'git status',
    'git log --oneline',
    'npm install',
    'cat README.md',
    'mkdir -p src/components',
    'echo hello',
    'node index.js',
  ])('не триггерит на безопасной: %s', (cmd) => {
    expect(getDestructiveWarning(cmd)).toBeNull()
  })
})

describe('getAllDestructiveWarnings', () => {
  it('возвращает все matched-warnings без дубликатов', () => {
    // git reset --hard И rm -rf в одной команде → 2 warning'а
    const warnings = getAllDestructiveWarnings(
      'git reset --hard && rm -rf node_modules',
    )
    expect(warnings.length).toBeGreaterThanOrEqual(2)
    expect(warnings.some((w) => w.includes('незакоммиченные'))).toBe(true)
    expect(warnings.some((w) => w.includes('rm -rf'))).toBe(true)
    // Проверяем что нет точных дубликатов
    expect(new Set(warnings).size).toBe(warnings.length)
  })
})
