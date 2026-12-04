// The CI's npm audit signatures: tried again when the registry's answer failed,
// never when a signature did.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

import {
  PAUSE_MS,
  TRIES,
  auditSignatures,
  errorCode,
  transient,
} from '../.github/scripts/audit-signatures.mjs'

const FETCH_ERROR = `npm error code FETCH_ERROR
npm error errno FETCH_ERROR
npm error invalid json response body at https://registry.npmjs.org/-/npm/v1/attestations/@oxlint%2fbinding-linux-x64-gnu@1.95.0 reason: Unexpected token 'O', "OK
npm error " is not valid JSON
npm error A complete log of this run can be found in: /home/runner/.npm/_logs/debug-0.log`

const EINTEGRITY = `npm error code EINTEGRITY
npm error sha512-abc integrity checksum failed when using sha512`

const INVALID = `audited 213 packages in 2s

1 package has an invalid registry signature:

oxlint@1.95.0 (https://registry.npmjs.org/)

Someone might have tampered with this package since it was published on the registry!`

const PASSED = { status: 0, output: '213 packages have verified registry signatures' }

/**
 * A run that answers each of `runs` in turn, and the pauses it was made to wait.
 * @param {import('../.github/scripts/audit-signatures.mjs').Run[]} runs
 */
function scripted(runs) {
  /** @type {number[]} */
  const pauses = []
  let calls = 0
  return {
    run: () => runs[calls++] ?? assert.fail('ran once too often'),
    wait: async (/** @type {number} */ ms) => void pauses.push(ms),
    pauses,
    calls: () => calls,
  }
}

test('reads the code npm stopped on', () => {
  assert.equal(errorCode(FETCH_ERROR), 'FETCH_ERROR')
  assert.equal(errorCode(EINTEGRITY), 'EINTEGRITY')
  assert.equal(errorCode(INVALID), undefined)
})

test('a fetch error is transient, a signature that does not verify is not', () => {
  assert.equal(transient(FETCH_ERROR), true)
  assert.equal(transient('npm error code E503'), true)
  assert.equal(transient(EINTEGRITY), false)
  assert.equal(transient(INVALID), false)
})

test('passes on the first run without waiting', async () => {
  const s = scripted([PASSED])
  assert.equal(await auditSignatures(s.run, s.wait), 0)
  assert.deepEqual(s.pauses, [])
})

test('runs again after a fetch error, longer pauses each time', async () => {
  const failed = { status: 1, output: FETCH_ERROR }
  const s = scripted([failed, failed, PASSED])
  assert.equal(await auditSignatures(s.run, s.wait), 0)
  assert.deepEqual(s.pauses, [PAUSE_MS, 2 * PAUSE_MS])
})

test('fails at once on a signature or an attestation that does not verify', async () => {
  for (const output of [EINTEGRITY, INVALID]) {
    const s = scripted([{ status: 1, output }])
    assert.equal(await auditSignatures(s.run, s.wait), 1)
    assert.equal(s.calls(), 1)
    assert.deepEqual(s.pauses, [])
  }
})

test('fails with the last status once every try failed', async () => {
  const s = scripted(
    Array.from({ length: TRIES }, () => ({ status: 1, output: FETCH_ERROR })),
  )
  assert.equal(await auditSignatures(s.run, s.wait), 1)
  assert.equal(s.calls(), TRIES)
  assert.equal(s.pauses.length, TRIES - 1)
})

test('a run killed by a signal fails', async () => {
  const s = scripted([{ status: null, output: '' }])
  assert.equal(await auditSignatures(s.run, s.wait), 1)
})

test('both workflows verify the signatures through the script', async () => {
  for (const name of ['ci.yml', 'release.yml']) {
    const workflow = await readFile(
      new URL(`../.github/workflows/${name}`, import.meta.url),
      'utf8',
    )
    assert.match(workflow, /run: node \.github\/scripts\/audit-signatures\.mjs$/m, name)
    assert.doesNotMatch(workflow, /run: npm audit signatures/, name)
  }
})
