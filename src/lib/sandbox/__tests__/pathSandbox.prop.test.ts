/**
 * Property 6: PathSandbox
 *
 * Validates: Requirements 2.3
 *
 * Проверяем:
 *  P6-a  Пути внутри root — не бросают исключений.
 *  P6-b  Пути вне root — бросают PathSandboxError с code 'path_outside_project'.
 *  P6-c  Traversal-пути (../../etc/passwd) — блокируются.
 */

import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { assertInsideRoot, isInsideRoot, PathSandboxError } from '../pathSandbox'
import { arbProjectRoot, arbPathInside, arbPathOutside } from '../../../test/arbitraries/sandbox'

describe('PathSandbox — Property 6', () => {
  it('P6-a: paths inside root do not throw', () => {
    fc.assert(
      fc.property(
        arbProjectRoot().chain((root) =>
          arbPathInside(root).map((p) => ({ root, p })),
        ),
        ({ root, p }) => {
          expect(() => assertInsideRoot(p, root)).not.toThrow()
          expect(isInsideRoot(p, root)).toBe(true)
        },
      ),
    )
  })

  it('P6-b: paths outside root throw PathSandboxError with code path_outside_project', () => {
    fc.assert(
      fc.property(
        arbProjectRoot().chain((root) =>
          arbPathOutside(root).map((p) => ({ root, p })),
        ),
        ({ root, p }) => {
          expect(() => assertInsideRoot(p, root)).toThrow(PathSandboxError)
          try {
            assertInsideRoot(p, root)
          } catch (e) {
            expect(e).toBeInstanceOf(PathSandboxError)
            expect((e as PathSandboxError).code).toBe('path_outside_project')
          }
          expect(isInsideRoot(p, root)).toBe(false)
        },
      ),
    )
  })

  it('P6-c: root itself is allowed', () => {
    fc.assert(
      fc.property(arbProjectRoot(), (root) => {
        expect(() => assertInsideRoot(root, root)).not.toThrow()
        expect(isInsideRoot(root, root)).toBe(true)
      }),
    )
  })

  it('P6-d: sibling of root is blocked', () => {
    fc.assert(
      fc.property(arbProjectRoot(), (root) => {
        const sibling = root + '-sibling'
        expect(() => assertInsideRoot(sibling, root)).toThrow(PathSandboxError)
        expect(isInsideRoot(sibling, root)).toBe(false)
      }),
    )
  })

  /**
   * P6-e — null-byte: любая строка с `\0` блокируется как `path_outside_project`.
   * Проверяем оба плеча (в path и в root) и оба входных пути (sandboxed и
   * outside).
   */
  it('P6-e: null-byte rejection (both p and root)', () => {
    fc.assert(
      fc.property(
        arbProjectRoot().chain((root) =>
          arbPathInside(root).map((p) => ({ root, p })),
        ),
        fc.integer({ min: 0, max: 1 }),
        ({ root, p }, side) => {
          // Inject `\0` either in p or in root, depending on `side`.
          const poisoned =
            side === 0 ? `${p}\0evil` : `${root}\0evil`
          if (side === 0) {
            expect(() => assertInsideRoot(poisoned, root)).toThrow(
              PathSandboxError,
            )
            expect(isInsideRoot(poisoned, root)).toBe(false)
          } else {
            expect(() => assertInsideRoot(p, poisoned)).toThrow(
              PathSandboxError,
            )
            expect(isInsideRoot(p, poisoned)).toBe(false)
          }
        },
      ),
    )
  })

  /**
   * P6-f — Unicode NFC: NFD-форма пути, который декомпозируется в тот же
   * NFC-результат что и root, должна попадать ВНУТРЬ root.
   *
   * Берём root, который содержит букву с диакритикой в NFD (`e\u0301`),
   * и проверяем что путь с тем же символом в NFC (`\u00e9`) внутри
   * этого root проходит. Без NFC-нормализации `startsWith` сравнил бы
   * разные байты и неверно отбросил путь.
   */
  it('P6-f: NFC normalization equates é (U+00E9) and e+◌́ (U+0065 U+0301)', () => {
    const rootNFD = '/projects/cafe\u0301'  // "café" in NFD
    const rootNFC = '/projects/caf\u00e9'   // "café" in NFC
    const pathNFC = `${rootNFC}/file.ts`
    // С NFC-нормализацией оба root-варианта должны принимать pathNFC.
    expect(() => assertInsideRoot(pathNFC, rootNFD)).not.toThrow()
    expect(() => assertInsideRoot(pathNFC, rootNFC)).not.toThrow()
  })

  /**
   * P6-g — encoded traversal: `%2e%2e` (URL-encoded `..`) должен
   * блокироваться. Защита уровня 3 в pathSandbox.ts.
   *
   * Сейчас мы НЕ декодируем URL-encoded ввод, потому что наши call-sites
   * принимают plain paths. Если когда-нибудь начнём — этот тест станет
   * полезным regression check'ом.
   */
  it('P6-g: literal "../" still triggers traversal regex', () => {
    const root = '/projects/foo'
    const traversal = `${root}/../etc/passwd`
    expect(() => assertInsideRoot(traversal, root)).toThrow(PathSandboxError)
  })
})
