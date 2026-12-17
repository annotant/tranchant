// The CI's npm audit signatures: tried again when the registry's answer failed,
// never when a signature did.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmod, mkdir, readFile, symlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  PAUSE_MS,
  TRANSIENT,
  TRIES,
  auditSignatures,
  errorCode,
  npmAuditSignatures,
} from '../.github/scripts/lib/audit-signatures.mjs'
import { tempDir } from './helpers.mjs'

const ENTRY = fileURLToPath(
  new URL('../.github/scripts/audit-signatures.mjs', import.meta.url),
)

const FETCH_ERROR = `npm error code FETCH_ERROR
npm error errno FETCH_ERROR
npm error invalid json response body at https://registry.npmjs.org/-/npm/v1/attestations/@oxlint%2fbinding-linux-x64-gnu@1.95.0 reason: Unexpected token 'O', "OK
npm error " is not valid JSON
npm error A complete log of this run can be found in: /home/runner/.npm/_logs/debug-0.log`

const EINTEGRITY = `npm error code EINTEGRITY
npm error sha512-abc integrity checksum failed when using sha512`

const INVALID_SIGNATURE = `audited 213 packages in 2s

1 package has an invalid registry signature:

oxlint@1.95.0 (https://registry.npmjs.org/)

Someone might have tampered with this package since it was published on the registry!`

const INVALID_ATTESTATION = `audited 213 packages in 2s

1 package has an invalid attestation:

@oxlint/binding-linux-x64-gnu@1.95.0 (https://registry.npmjs.org/)

Someone might have tampered with this package since it was published on the registry!`

const MISSING_SIGNATURE = `audited 213 packages in 2s

1 package has a missing registry signature but the registry is providing signing keys:

oxlint@1.95.0 (https://registry.npmjs.org/)`

const PASSED = { status: 0, output: '213 packages have verified registry signatures' }

/**
 * A run answering `runs` in turn (failing the test past the last), and a wait
 * that records its pauses.
 * @param {import('../.github/scripts/lib/audit-signatures.mjs').Run[]} runs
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

/**
 * A folder holding an `npm` that runs `script`, to put first on the PATH.
 * @param {any} t
 * @param {string} script
 */
async function fakeNpm(t, script) {
  const bin = path.join(await tempDir(t), 'bin')
  await mkdir(bin)
  await writeFile(path.join(bin, 'npm'), `#!/bin/sh\n${script}\n`)
  await chmod(path.join(bin, 'npm'), 0o755)
  return `${bin}${path.delimiter}${process.env.PATH}`
}

/**
 * @param {string} entry
 * @param {string} PATH
 */
const runEntry = (entry, PATH) =>
  spawnSync(process.execPath, [entry], {
    encoding: 'utf8',
    env: { ...process.env, PATH },
  })

test('reads the code npm stopped on, in both of its prefixes', () => {
  assert.equal(errorCode(FETCH_ERROR), 'FETCH_ERROR')
  assert.equal(errorCode(EINTEGRITY), 'EINTEGRITY')
  assert.equal(errorCode('npm ERR! code ECONNRESET'), 'ECONNRESET')
  assert.equal(errorCode(INVALID_SIGNATURE), undefined)
})

test('runs again on each network or registry error', async () => {
  assert.deepEqual([...TRANSIENT].toSorted(), [
    'E429',
    'E500',
    'E502',
    'E503',
    'E504',
    'EAI_AGAIN',
    'ECONNREFUSED',
    'ECONNRESET',
    'ETIMEDOUT',
    'FETCH_ERROR',
  ])
  for (const code of TRANSIENT) {
    const s = scripted([{ status: 1, output: `npm error code ${code}` }, PASSED])
    assert.equal(await auditSignatures(s.run, s.wait), 0, code)
    assert.deepEqual(s.pauses, [PAUSE_MS], code)
  }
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

test('fails at once on a signature, an attestation or an integrity that does not verify', async () => {
  for (const output of [
    EINTEGRITY,
    INVALID_SIGNATURE,
    INVALID_ATTESTATION,
    MISSING_SIGNATURE,
    'npm error code E404',
    'npm error code ENOTFOUND',
  ]) {
    const s = scripted([{ status: 1, output }])
    assert.equal(await auditSignatures(s.run, s.wait), 1, output)
    assert.equal(s.calls(), 1, output)
    assert.deepEqual(s.pauses, [], output)
  }
})

test('judges each run on its own: a fetch error then a bad signature fails', async () => {
  const s = scripted([
    { status: 1, output: FETCH_ERROR },
    { status: 1, output: INVALID_SIGNATURE },
  ])
  assert.equal(await auditSignatures(s.run, s.wait), 1)
  assert.equal(s.calls(), 2)
  assert.deepEqual(s.pauses, [PAUSE_MS])
})

test('fails with the last status once every try failed', async () => {
  const s = scripted([
    ...Array.from({ length: TRIES - 1 }, () => ({ status: 1, output: FETCH_ERROR })),
    { status: 7, output: FETCH_ERROR },
  ])
  assert.equal(await auditSignatures(s.run, s.wait), 7)
  assert.equal(s.calls(), TRIES)
  assert.deepEqual(
    s.pauses,
    Array.from({ length: TRIES - 1 }, (_, i) => (i + 1) * PAUSE_MS),
  )
})

test('a run killed by a signal fails', async () => {
  const killed = scripted([{ status: null, output: '' }])
  assert.equal(await auditSignatures(killed.run, killed.wait, 1), 1)
  const lastTry = scripted([{ status: null, output: FETCH_ERROR }])
  assert.equal(await auditSignatures(lastTry.run, lastTry.wait, 1), 1)
})

test("reads npm's error code from its stderr", async (t) => {
  const PATH = await fakeNpm(t, `echo 'npm error code FETCH_ERROR' >&2\nexit 1`)
  const run = npmAuditSignatures({ ...process.env, PATH })
  assert.equal(run.status, 1)
  assert.equal(errorCode(run.output), 'FETCH_ERROR')
})

test('the script exits with npm audit signatures, even through a symlink', async (t) => {
  const failing = await fakeNpm(t, `echo 'npm error code EINTEGRITY' >&2\nexit 1`)
  const failed = runEntry(ENTRY, failing)
  assert.equal(failed.status, 1)
  assert.match(failed.stderr, /^npm error code EINTEGRITY$/m)

  const linked = path.join(await tempDir(t), 'audit-signatures.mjs')
  await symlink(ENTRY, linked)
  assert.equal(runEntry(linked, failing).status, 1)

  const passing = await fakeNpm(t, `echo 'verified'\nexit 0`)
  const passed = runEntry(ENTRY, passing)
  assert.equal(passed.status, 0)
  assert.match(passed.stdout, /verified/)
})

test('both workflows verify the signatures through the script', async () => {
  for (const name of ['ci.yml', 'release.yml']) {
    const workflow = await readFile(
      new URL(`../.github/workflows/${name}`, import.meta.url),
      'utf8',
    )
    assert.match(
      workflow,
      /- name: Verify dependency signatures\n\s+run: node \.github\/scripts\/audit-signatures\.mjs\n/,
      name,
    )
    assert.doesNotMatch(workflow, /run: npm audit signatures/, name)
  }
})
