#!/usr/bin/env node
// audit-signatures.mjs
// `npm audit signatures`, run again when the registry's answer failed (its
// attestations endpoint now and then answers 200 with a body that is not JSON).
import { spawnSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

export const TRIES = 4
export const PAUSE_MS = 10_000

const TRANSIENT = new Set([
  'FETCH_ERROR',
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EAI_AGAIN',
  'E429',
  'E500',
  'E502',
  'E503',
  'E504',
])

/**
 * The code of the error npm stopped on, if it printed one.
 * @param {string} output
 */
export const errorCode = (output) => /^npm error code (\S+)$/m.exec(output)?.[1]

/**
 * @param {string} output
 */
export function transient(output) {
  const code = errorCode(output)
  return code !== undefined && TRANSIENT.has(code)
}

/**
 * @typedef {{ status: number | null, output: string }} Run
 */

/**
 * Runs the audit until it passes, fails on something a retry cannot change, or
 * has run `tries` times; resolves to the exit status to end with.
 * @param {() => Run} run
 * @param {(ms: number) => Promise<unknown>} wait
 */
export async function auditSignatures(run, wait, tries = TRIES) {
  for (let attempt = 1; ; attempt++) {
    const { status, output } = run()
    if (status === 0) return 0
    if (attempt >= tries || !transient(output)) return status ?? 1
    const pause = attempt * PAUSE_MS
    console.error(
      `npm audit signatures: ${errorCode(output)}, try ${attempt + 1} of ${tries} in ${pause / 1000}s.`,
    )
    await wait(pause)
  }
}

/** @returns {Run} */
function npmAuditSignatures() {
  const result = spawnSync('npm', ['audit', 'signatures'], {
    encoding: 'utf8',
    stdio: ['inherit', 'pipe', 'pipe'],
  })
  if (result.error) throw result.error
  process.stdout.write(result.stdout)
  process.stderr.write(result.stderr)
  return { status: result.status, output: `${result.stdout}\n${result.stderr}` }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = await auditSignatures(npmAuditSignatures, sleep)
}
