// One-shot smoke check for Audit_Codec.
//
// Note: project source uses extensionless imports (Vite/TS bundler resolution),
// so this file inlines a minimal `tsc --module nodenext` step via a temp file
// to exercise the real codec implementation. Run with:
//
//   node src/lib/audit/__smoke__/codec.smoke.mjs
//
// (Plain `node`, no flags — the script handles compilation itself.)

import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const tmp = mkdtempSync(join(tmpdir(), 'februus-audit-smoke-'))
const cwd = process.cwd()

try {
  const tsc = spawnSync(
    process.execPath,
    [
      'node_modules/typescript/bin/tsc',
      '--module', 'nodenext',
      '--moduleResolution', 'nodenext',
      '--target', 'ES2022',
      '--outDir', tmp,
      '--rootDir', 'src',
      '--noEmit', 'false',
      'src/types/audit.ts',
      'src/lib/audit/codec.ts',
    ],
    { cwd, encoding: 'utf8' },
  )
  if (tsc.status !== 0) {
    console.error('tsc failed:', tsc.stdout, tsc.stderr)
    process.exit(1)
  }

  const codecJs = join(tmp, 'lib', 'audit', 'codec.js')
  // Patch: emitted code uses extensionless import; nodenext requires `.js`.
  const src = readFileSync(codecJs, 'utf8').replace(
    /from\s+["']\.\.\/\.\.\/types\/audit["']/g,
    'from "../../types/audit.js"',
  )
  writeFileSync(codecJs, src)

  const mod = await import(pathToFileURL(codecJs).href)
  const { encodeAuditEvent, decodeAuditEvent, normalizeAuditEvent } = mod

  function deepEqual(a, b) {
    return JSON.stringify(canon(a)) === JSON.stringify(canon(b))
  }
  function canon(v) {
    if (v === null || typeof v !== 'object') return v
    if (Array.isArray(v)) return v.map(canon)
    const out = {}
    for (const k of Object.keys(v).sort()) out[k] = canon(v[k])
    return out
  }

  const samples = [
    {
      ts: 1700000000000,
      kind: 'route',
      role: 'planner',
      candidates: [
        { provider: 'openrouter', model: 'gemini', daily_limit: 100 },
        { provider: 'anthropic', model: 'claude-sonnet-4-5' },
      ],
      picked: { provider: 'anthropic', model: 'claude-sonnet-4-5' },
      reason: 'first_available',
    },
    { ts: 0, kind: 'tool', tool: 'read_file', argsSummary: 'src/x.ts', outcome: 'ok', durationMs: 12 },
    { ts: 1, kind: 'limit', model: 'openrouter::gemini', action: 'exhausted' },
    { ts: 2, kind: 'pipeline', pipelineId: 'p1', role: 'coder', status: 'failed', error: 'boom' },
    { ts: 3, kind: 'pipeline', pipelineId: 'p2', role: 'coder', status: 'finished' },
    { ts: 4, kind: 'security', action: 'block_blacklist', detail: 'rm -rf /' },
  ]

  let ok = 0
  let bad = 0
  for (const e of samples) {
    const norm = normalizeAuditEvent(e)
    const enc = encodeAuditEvent(e)
    const dec = decodeAuditEvent(enc)
    const lfCount = (enc.match(/\n/g) || []).length
    const checks = [
      ['ends with single \\n', lfCount === 1 && enc.endsWith('\n')],
      ['no embedded \\n', !enc.slice(0, -1).includes('\n')],
      ['round-trip equal', deepEqual(dec, norm)],
    ]
    for (const [name, pass] of checks) {
      if (pass) ok++
      else { bad++; console.error(`FAIL [${e.kind}] ${name}: encoded=${JSON.stringify(enc)}`) }
    }
  }

  // kind=route ordering check: ts, kind, then alpha (candidates, picked, reason, role)
  const enc0 = encodeAuditEvent(samples[0])
  if (enc0.startsWith('{"ts":1700000000000,"kind":"route","candidates":')) ok++
  else { bad++; console.error(`FAIL key order: ${enc0}`) }

  // ModelRef nested order: provider, model, daily_limit
  if (enc0.includes('{"provider":"openrouter","model":"gemini","daily_limit":100}')) ok++
  else { bad++; console.error(`FAIL ModelRef order: ${enc0}`) }

  // pipeline event without `error` must omit the key
  const encOmit = encodeAuditEvent(samples[4])
  if (!encOmit.includes('"error"')) ok++
  else { bad++; console.error(`FAIL undefined-omit: ${encOmit}`) }

  // decode tolerates trailing \n optional
  const decNoLf = decodeAuditEvent(enc0.slice(0, -1))
  if (deepEqual(decNoLf, normalizeAuditEvent(samples[0]))) ok++
  else { bad++; console.error('FAIL decode without trailing LF') }

  console.log(`smoke: ok=${ok} bad=${bad}`)
  process.exit(bad ? 1 : 0)
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
