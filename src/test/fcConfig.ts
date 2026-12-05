/**
 * Shared fast-check configuration for property-based tests.
 *
 * Goals:
 *   - Pin `numRuns` to 100 across the suite (per design doc + Requirement 10.4
 *     test-infra spec) so that local and CI runs are comparable.
 *   - Always log the seed used for failing runs so that any regression is
 *     reproducible via `fc.assert(prop, { seed: <logged-seed> })`.
 *
 * Side effects: imports of this module call `fc.configureGlobal` once and
 * register a Vitest `afterEach` hook that prints the last seed when a test
 * fails. The setup files (`setup.ts` and `setup.node.ts`) import this file so
 * that all tests inherit the same defaults.
 */

import * as fc from 'fast-check'
import { afterEach } from 'vitest'

export const FC_NUM_RUNS = 100

let lastReport: { seed: number; path: string; failed: boolean } | null = null

fc.configureGlobal({
  numRuns: FC_NUM_RUNS,
  // Seed is randomised by default; we surface it via `reporter` so failures
  // can be replayed deterministically.
  reporter(report) {
    lastReport = {
      seed: report.seed,
      path: report.counterexamplePath ?? '',
      failed: report.failed,
    }
    if (report.failed) {
      // Use the default formatter for the human-readable message but always
      // include the seed/path so the line is greppable in CI logs.
      const counter =
        report.counterexample === null
          ? '<no counterexample>'
          : fc.stringify(report.counterexample)
      // eslint-disable-next-line no-console
      console.error(
        `[fast-check] property failed | seed=${report.seed} path=${report.counterexamplePath ?? ''} counterexample=${counter}`,
      )
      throw new Error(fc.defaultReportMessage(report))
    }
  },
})

afterEach(() => {
  // Reset cached report between tests so a passing test does not inherit a
  // previous failure's seed.
  lastReport = null
})

export function getLastFastCheckReport(): typeof lastReport {
  return lastReport
}
