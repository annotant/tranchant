// `npm audit signatures`, run again on a network or registry error: its
// attestations endpoint now and then answers 200 with a body that is not JSON.
import { spawnSync } from 'node:child_process'

export const TRIES = 4
export const PAUSE_MS = 10_000

export const TRANSIENT = new Set([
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

/** @param {string} output */
export const errorCode = (output) => /^npm (?:error|ERR!) code (\S+)$/m.exec(output)?.[1]

/**
 * @typedef {{ status: number | null, output: string }} Run
 */

/**
 * Runs the audit until it passes, fails with a code not in TRANSIENT, or has
 * run `tries` times; resolves to the exit status to end with.
 * @param {() => Run} run
 * @param {(ms: number) => Promise<unknown>} wait
 */
export async function auditSignatures(run, wait, tries = TRIES) {
  for (let attempt = 1; ; attempt++) {
    const { status, output } = run()
    if (status === 0) return 0
    const code = errorCode(output)
    if (code === undefined || !TRANSIENT.has(code)) {
      console.error(
        `npm audit signatures: ${code ?? 'failed'}, not a network or registry error: not retried.`,
      )
      return status ?? 1
    }
    if (attempt >= tries) {
      console.error(`npm audit signatures: ${code}, gave up after ${tries} tries.`)
      return status ?? 1
    }
    const pause = attempt * PAUSE_MS
    console.error(
      `npm audit signatures: ${code}, try ${attempt + 1} of ${tries} in ${pause / 1000}s.`,
    )
    await wait(pause)
  }
}

/**
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Run}
 */
export function npmAuditSignatures(env = process.env) {
  const result = spawnSync('npm', ['audit', 'signatures'], {
    encoding: 'utf8',
    env,
    stdio: ['inherit', 'pipe', 'pipe'],
  })
  process.stdout.write(result.stdout ?? '')
  process.stderr.write(result.stderr ?? '')
  if (result.error) {
    throw new Error(`npm audit signatures could not run: ${result.error.message}`, {
      cause: result.error,
    })
  }
  return { status: result.status, output: `${result.stdout}\n${result.stderr}` }
}
