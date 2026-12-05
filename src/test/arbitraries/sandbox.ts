/**
 * Arbitraries for PathSandbox property tests (Requirement 2.3).
 *
 * Generates triples of project root + path-inside / path-outside that exercise
 * the `assertInsideRoot(p, root)` guard described in design § 2.2.
 *
 * Paths are produced in POSIX form so that `path.resolve` (which the sandbox
 * uses) normalizes them deterministically on both Windows and POSIX hosts:
 *
 *   - On POSIX:   `path.resolve("/projects/foo")`     → `/projects/foo`
 *   - On Windows: `path.resolve("/projects/foo")`     → `<drive>\projects\foo`
 *
 * The `startsWith(root + path.sep)` invariant holds in both cases because both
 * the root and the candidate path are passed through the same `path.resolve`.
 *
 * NOTE: types are intentionally kept inline; the sandbox guard is described
 * in design.md but does not require a dedicated public type.
 */

import * as fc from 'fast-check'

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

const SEGMENT_CHARS =
  'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_'.split('')

/** A single path segment that is not "." / ".." and contains no separators. */
const arbPathSegment = (): fc.Arbitrary<string> =>
  fc
    .string({
      unit: fc.constantFrom(...SEGMENT_CHARS),
      minLength: 1,
      maxLength: 8,
    })
    .filter((s) => s !== '.' && s !== '..' && s.length > 0)

const arbSegmentChain = (
  minLength: number,
  maxLength: number,
): fc.Arbitrary<string[]> =>
  fc.array(arbPathSegment(), { minLength, maxLength })

// ---------------------------------------------------------------------------
// arbProjectRoot
// ---------------------------------------------------------------------------

/**
 * Generates a non-trivial absolute POSIX-style project root such as
 * `/projects/alpha` or `/home/user/work/proj`.
 *
 * Always at least one segment so that an empty / root-of-fs case is excluded
 * (design does not contemplate `projectRoot = "/"`).
 */
export const arbProjectRoot = (): fc.Arbitrary<string> =>
  arbSegmentChain(1, 4).map((parts) => '/' + parts.join('/'))

// ---------------------------------------------------------------------------
// arbPathInside / arbPathOutside
// ---------------------------------------------------------------------------

/**
 * Path that, after `path.resolve`, lives strictly inside `root` (or equals
 * `root` itself). Generates 0..4 nested segments under the given root.
 */
export const arbPathInside = (root: string): fc.Arbitrary<string> =>
  arbSegmentChain(0, 4).map((parts) =>
    parts.length === 0 ? root : `${root}/${parts.join('/')}`,
  )

/**
 * Path that, after `path.resolve`, falls outside `root`. Three categories
 * are mixed via `oneof` to cover the typical attack surface:
 *
 *   1. Sibling of root (`<root>-sibling/...`) — same parent, different leaf.
 *   2. Different absolute root (`/etc/passwd`, `/var/...`) — unrelated tree.
 *   3. `..` traversal that escapes the root prefix entirely. We pad with
 *      enough `..` segments to climb past every level of `root` plus the
 *      added prefix, then land at `/etc/passwd`. Without the padding, a
 *      3-segment root + 3-segment prefix + 3 `..` would resolve back
 *      *inside* the root (e.g. `/a/b/c/x/y/z/../../../etc/passwd`
 *      → `/a/b/c/etc/passwd`).
 */
export const arbPathOutside = (root: string): fc.Arbitrary<string> =>
  fc.oneof(
    // (1) sibling
    arbSegmentChain(0, 3).map((parts) =>
      parts.length === 0 ? `${root}-sibling` : `${root}-sibling/${parts.join('/')}`,
    ),
    // (2) different absolute root, never sharing the prefix
    arbSegmentChain(1, 4)
      .map((parts) => '/' + parts.join('/'))
      .filter((p) => p !== root && !p.startsWith(root + '/')),
    // (3) traversal escaping the root entirely
    arbSegmentChain(1, 3).map((parts) => {
      const rootDepth = root.split('/').filter((s) => s.length > 0).length
      const climb = rootDepth + parts.length + 2 // +2 for safety
      const dotdots = Array.from({ length: climb }, () => '..').join('/')
      return `${root}/${parts.join('/')}/${dotdots}/etc/passwd`
    }),
  )
