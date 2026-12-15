// The Metrics screen's figures: lib/metrics.mjs, read from a state folder of
// reviews, and the server's `/api/metrics`.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, rm, utimes, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { test } from 'node:test'
import { projectMetrics, SCANNED } from '../skills/tranchant/scripts/lib/metrics.mjs'
import { fixture, tempDir } from './helpers.mjs'

/** `n` tokens of each of the four counts: 4n tokens. */
const figure = (/** @type {number} */ n, more = {}) => ({
  models: [
    { model: 'claude-sonnet-5-5', input: n, output: n, cacheRead: n, cacheWrite: n },
  ],
  ...more,
})

const HASH = 'a'.repeat(64)

/**
 * A review folder: its review.json, its findings (each with its lens and
 * whether a verifier confirmed it), one run file per agent and its decisions.
 * @param {string} root
 * @param {string} id
 * @param {{ createdAt: string, group?: string, verify?: boolean, stopped?: boolean, lenses?: { name: string, files?: number }[], findings?: { id: string, lens: string, verified?: boolean }[], agents?: Record<string, { usage?: object, lens?: string }>, states?: Record<string, string> }} review
 */
async function writeReview(root, id, review) {
  const dir = path.join(root, 'reviews', id)
  await mkdir(path.join(dir, 'reviewers'), { recursive: true })
  await mkdir(path.join(dir, 'findings'), { recursive: true })
  const {
    findings: [model],
    ...envelope
  } = await fixture('ours')
  await writeFile(
    path.join(dir, 'review.json'),
    JSON.stringify({
      ...envelope,
      id,
      title: `Review ${id}`,
      createdAt: review.createdAt,
      project: root,
      status: 'complete',
      ...(review.group && { group: review.group }),
      ...(review.verify && { verify: true }),
      ...(review.stopped && { stopped: true }),
      lenses: (review.lenses ?? []).map((one) => ({
        name: one.name,
        source: `tranchant:${one.name}`,
        hash: HASH,
        ...(one.files !== undefined && { files: one.files }),
      })),
    }),
  )
  for (const one of review.findings ?? [])
    await writeFile(
      path.join(dir, 'findings', `${one.id}.json`),
      JSON.stringify({
        ...model,
        id: one.id,
        lens: one.lens,
        ...(one.verified !== undefined && { verified: one.verified }),
      }),
    )
  for (const [name, { usage, lens }] of Object.entries(review.agents ?? {}))
    await writeFile(
      path.join(dir, 'reviewers', `${name}.jsonl`),
      [
        { at: 1, kind: 'start', model: 'm', agent: name, ...(lens && { lens }) },
        { at: 2, kind: 'end', state: 'done', agent: name, ...(usage && { usage }) },
      ]
        .map((step) => JSON.stringify(step))
        .join('\n') + '\n',
    )
  await writeFile(
    path.join(dir, 'decisions.json'),
    JSON.stringify({
      version: 1,
      findings: Object.fromEntries(
        Object.entries(review.states ?? {}).map(([finding, state]) => [
          finding,
          { state, runs: [], events: [] },
        ]),
      ),
    }),
  )
  return dir
}

test('projectMetrics: each review by kind and by lens, what its findings came to', async (t) => {
  const root = await tempDir(t)
  const current = await writeReview(root, 'r2', {
    createdAt: '2026-12-02T12:00:00.000Z',
    group: 'core',
    verify: true,
    lenses: [{ name: 'bugs', files: 4 }],
    findings: [
      { id: 'f-1', lens: 'bugs', verified: true },
      { id: 'f-2', lens: 'bugs', verified: true },
      { id: 'f-3', lens: 'bugs', verified: false },
    ],
    agents: {
      'sm-summary': { usage: figure(5) },
      'rv-bugs': { usage: figure(100) },
      'vf-f-1': { usage: figure(10), lens: 'bugs' },
      'vf-f-2': { usage: figure(10), lens: 'bugs' },
      'vf-f-3': { usage: figure(10), lens: 'bugs' },
      // Removed by its verifier: no finding file left.
      'vf-f-4': { usage: figure(10), lens: 'bugs' },
    },
    states: { 'f-1': 'fixed', 'f-2': 'dropped' },
  })
  await writeReview(root, 'r1', {
    createdAt: '2026-12-01T12:00:00.000Z',
    lenses: [{ name: 'bugs', files: 2 }, { name: 'docs' }],
    findings: [{ id: 'f-1', lens: 'docs' }],
    agents: { 'rv-bugs': { usage: figure(50) }, 'rv-docs': {} },
    states: { 'f-1': 'posted' },
  })
  // No review.json: not a review.
  await mkdir(path.join(root, 'reviews', 'stray'), { recursive: true })

  const metrics = await projectMetrics(current, { since: Infinity })
  assert.equal(metrics.scanned, 2)
  assert.equal(metrics.skipped, 0)
  assert.deepEqual(
    metrics.reviews.map((one) => [one.id, one.current, one.group, one.verify]),
    [
      ['r1', false, null, false],
      ['r2', true, 'core', true],
    ],
  )
  const [r1, r2] = metrics.reviews
  assert.equal(r2?.total?.tokens, 4 * (5 + 100 + 40))
  assert.deepEqual(
    r2?.kinds.map((one) => [one.kind, one.agents, one.usage?.tokens]),
    [
      ['summary', 1, 20],
      ['reviewers', 1, 400],
      ['verifiers', 4, 160],
    ],
  )
  const bugs = r2?.lenses.find((one) => one.name === 'bugs')
  assert.deepEqual(
    { ...bugs, reviewer: bugs?.reviewer?.tokens, verifiers: bugs?.verifiers?.tokens },
    {
      name: 'bugs',
      files: 4,
      reviewer: 400,
      verifiers: 160,
      landed: 4,
      confirmed: 2,
      kept: 1,
      dropped: 2,
      verified: 4,
    },
  )
  // Not verified: every finding standing is confirmed; a reviewer that reported nothing has no figure.
  assert.equal(r1?.notReported, 1)
  assert.deepEqual(
    r1?.lenses.map((one) => [
      one.name,
      one.reviewer?.tokens ?? null,
      one.confirmed,
      one.kept,
    ]),
    [
      ['bugs', 200, 0, 0],
      ['docs', null, 1, 1],
    ],
  )
})

test('projectMetrics: an unsound folder is left out and counted, a FIFO never read', async (t) => {
  const root = await tempDir(t)
  const current = await writeReview(root, 'good', {
    createdAt: '2026-12-02T12:00:00.000Z',
    agents: { 'sm-summary': { usage: figure(5) } },
  })
  const broken = path.join(root, 'reviews', 'broken')
  await mkdir(broken, { recursive: true })
  await writeFile(path.join(broken, 'review.json'), '{ not json')
  const fifo = await writeReview(root, 'fifo', {
    createdAt: '2026-12-01T12:00:00.000Z',
    agents: { 'sm-summary': { usage: figure(5) } },
  })
  await rm(path.join(fifo, 'decisions.json'))
  execFileSync('mkfifo', [path.join(fifo, 'decisions.json')])
  // Nothing reported and no lens: nothing to show, not counted as unreadable.
  await writeReview(root, 'empty', { createdAt: '2026-11-30T12:00:00.000Z' })

  const metrics = await projectMetrics(current, { since: Infinity })
  assert.deepEqual(
    metrics.reviews.map((one) => one.id),
    ['good'],
  )
  assert.equal(metrics.scanned, 4)
  assert.equal(metrics.skipped, 2)
})

test('projectMetrics: the last SCANNED review folders written', async (t) => {
  const root = await tempDir(t)
  let current = ''
  for (let i = 0; i < SCANNED + 2; i++) {
    current = await writeReview(root, `r${String(i).padStart(2, '0')}`, {
      createdAt: new Date(Date.UTC(2026, 10, 1 + i, 12)).toISOString(),
      agents: { 'sm-summary': { usage: figure(1) } },
    })
    await utimes(path.join(current, 'review.json'), 1_000_000 + i, 1_000_000 + i)
  }
  const metrics = await projectMetrics(current, { since: Infinity })
  assert.equal(metrics.reviews.length, SCANNED)
  assert.equal(metrics.reviews[0]?.id, 'r02')
  assert.equal(metrics.reviews.at(-1)?.id, path.basename(current))
})
