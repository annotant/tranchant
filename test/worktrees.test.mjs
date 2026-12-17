// A request's review in a worktree of its own (lib/worktrees.mjs): what
// prepare.mjs makes, what it refuses while an earlier review is not settled,
// and what the cleanup and the home's known reviews read.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chmod, mkdir, readFile, symlink, utimes, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { test } from 'node:test'
import { hashOf } from '../skills/tranchant/scripts/lib/project.mjs'
import { SCRIPTS, run, tempDir } from './helpers.mjs'

const PREPARE = path.join(SCRIPTS, 'prepare.mjs')
const URL_12 = 'https://gitlab.example.com/shop/web/-/merge_requests/12'

/**
 * A repository with `main` and, checked out, `feature/cart`; a state folder,
 * a settings folder and a fake glab that reads the MR from `mr.json`.
 * @param {import('node:test').TestContext} t
 */
async function setup(t) {
  const dir = await tempDir(t, 'tranchant-repo-')
  const git = async (/** @type {string[]} */ ...args) => {
    const ran = await run('git', [
      '-C',
      dir,
      '-c',
      'commit.gpgsign=false',
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@t',
      ...args,
    ])
    assert.equal(ran.code, 0, ran.stderr)
    return ran.stdout.trim()
  }
  await git('init', '-q', '-b', 'main')
  await mkdir(path.join(dir, 'src'))
  await writeFile(path.join(dir, 'src', 'cart.js'), 'export const total = () => 0\n')
  await git('add', '.')
  await git('commit', '-q', '-m', 'base')
  await git('switch', '-q', '-c', 'feature/cart')
  await writeFile(
    path.join(dir, 'src', 'cart.js'),
    'export const total = (items) => items.length\n',
  )
  await git('commit', '-q', '-am', 'change')
  const state = await tempDir(t, 'tranchant-state-')
  const config = await tempDir(t, 'tranchant-config-')
  const bin = await tempDir(t, 'tranchant-bin-')
  const glab = path.join(bin, 'glab')
  const mrFile = path.join(bin, 'mr.json')
  await writeFile(glab, `#!/bin/sh\ncat '${mrFile}'\n`)
  await chmod(glab, 0o755)
  /** Points the MR at the branch's head now. */
  const mrAtHead = async () => {
    const base = await git('rev-parse', 'main')
    const head = await git('rev-parse', 'feature/cart')
    await writeFile(
      mrFile,
      JSON.stringify({
        iid: 12,
        title: 'Cart totals',
        web_url: URL_12,
        source_branch: 'feature/cart',
        target_branch: 'main',
        author: { username: 'jdoe' },
        diff_refs: { base_sha: base, head_sha: head, start_sha: base },
      }),
    )
    return head
  }
  /** @param {string[]} [args] */
  const prepare = (args = []) =>
    run(process.execPath, [PREPARE, URL_12, ...args], {
      cwd: dir,
      env: { TRANCHANT_STATE_DIR: state, TRANCHANT_GLAB: glab, XDG_CONFIG_HOME: config },
    })
  return { dir, git, state, mrAtHead, prepare }
}

/** The envelope prepare.mjs wrote. @param {string} stdout */
async function envelopeOf(stdout) {
  const inbox =
    stdout
      .trim()
      .split('\n')[0]
      ?.replace(/^INBOX /, '') ?? ''
  return JSON.parse(await readFile(inbox, 'utf8'))
}

/**
 * Writes a review of the worktree `project` into the state, as the server
 * would once it moved the inbox's: its status, and its findings' states.
 * @param {string} state
 * @param {any} envelope
 * @param {{ status: string, findings?: Record<string, string> }} as
 */
async function file(state, envelope, as) {
  const dir = path.join(state, hashOf(envelope.project), 'reviews', envelope.id)
  await mkdir(path.join(dir, 'findings'), { recursive: true })
  const ids = Object.keys(as.findings ?? {})
  await writeFile(
    path.join(dir, 'review.json'),
    JSON.stringify({ ...envelope, status: as.status, findings: [] }),
  )
  for (const id of ids)
    await writeFile(path.join(dir, 'findings', `${id}.json`), JSON.stringify({ id }))
  await writeFile(
    path.join(dir, 'decisions.json'),
    JSON.stringify({
      version: 1,
      findings: Object.fromEntries(
        ids.map((id) => [id, { state: as.findings?.[id], runs: [] }]),
      ),
    }),
  )
  return dir
}

/** git in `dir`, its stdout. @param {string} dir @param {string[]} args */
const gitIn = async (dir, args) => (await run('git', ['-C', dir, ...args])).stdout.trim()

test('prepare.mjs reviews a merge request in a worktree of its own, its steps recorded, the checkout untouched', async (t) => {
  const { dir, state, mrAtHead, prepare } = await setup(t)
  const head = await mrAtHead()
  const ran = await prepare()
  assert.equal(ran.code, 0, ran.stdout + ran.stderr)
  const envelope = await envelopeOf(ran.stdout)
  const worktree = path.join(state, 'worktrees', 'web-12')
  assert.equal(path.basename(envelope.project), 'web-12')
  assert.equal(
    envelope.checkout,
    path.resolve(await gitIn(dir, ['rev-parse', '--show-toplevel'])),
  )
  assert.ok(existsSync(worktree))
  assert.equal(await gitIn(worktree, ['rev-parse', 'HEAD']), head)
  // Detached: no branch of the checkout is held by the worktree.
  assert.equal(await gitIn(worktree, ['symbolic-ref', '-q', 'HEAD']), '')
  assert.deepEqual(
    envelope.preparation.map((/** @type {any} */ one) => one.step),
    ['read', 'fetch', 'worktree'],
  )
  assert.match(
    envelope.preparation[0].detail,
    /^glab mr view 12 · head [0-9a-f]{7}, feature\/cart → main$/,
  )
  assert.equal(envelope.preparation[1].detail, 'already in the checkout')
  assert.match(
    envelope.preparation[2].detail,
    /^git worktree add --detach .*web-12 [0-9a-f]{7}$/,
  )
  // The checkout: still on its branch, nothing written in it.
  assert.equal(await gitIn(dir, ['symbolic-ref', '--short', 'HEAD']), 'feature/cart')
  assert.equal(await gitIn(dir, ['status', '--porcelain']), '')
})

test('a head under review is held, and reviewed again anyway in a worktree of its own', async (t) => {
  const { state, mrAtHead, prepare } = await setup(t)
  await mrAtHead()
  const first = await prepare()
  assert.equal(first.code, 0, first.stdout + first.stderr)
  const envelope = await envelopeOf(first.stdout)
  const review = await file(state, envelope, { status: 'reviewing' })
  const held = await prepare()
  assert.equal(held.code, 2)
  assert.match(
    held.stdout,
    /^REVIEW_REFUSED a review of .*merge_requests\/12 at [0-9a-f]{7} is not settled yet/,
  )
  assert.ok(held.stdout.includes(review))
  const again = await prepare(['--again'])
  assert.equal(again.code, 0, again.stdout + again.stderr)
  assert.equal(path.basename((await envelopeOf(again.stdout)).project), 'web-12-2')
  const both = await prepare(['--again', '--replace'])
  assert.equal(both.stdout, 'REVIEW_REFUSED give --again or --replace, not both\n')
})

test('an earlier review not settled holds its worktree: replaced on --replace, never while it runs or holds work', async (t) => {
  const { dir, git, state, mrAtHead, prepare } = await setup(t)
  await mrAtHead()
  const first = await prepare()
  const envelope = await envelopeOf(first.stdout)
  const worktree = envelope.project
  // Commits landed: the MR's head moved on.
  await writeFile(path.join(dir, 'src', 'cart.js'), 'export const total = () => 2\n')
  await git('commit', '-q', '-am', 'later')
  const head = await mrAtHead()
  await file(state, envelope, { status: 'reviewing' })
  const taken = await prepare()
  assert.equal(taken.code, 2)
  assert.match(
    taken.stdout,
    /^REVIEW_REFUSED .*web-12 holds an earlier review of .* at [0-9a-f]{7}, not settled: .*\(--replace\), or review it in a worktree of its own \(--again\)/,
  )
  // In a worktree of its own: the earlier review's stays at its head.
  const own = await prepare(['--again'])
  assert.equal(own.code, 0, own.stdout + own.stderr)
  const ownProject = (await envelopeOf(own.stdout)).project
  assert.equal(path.basename(ownProject), 'web-12-2')
  assert.notEqual(await gitIn(worktree, ['rev-parse', 'HEAD']), head)
  await file(state, await envelopeOf(own.stdout), {
    status: 'complete',
    findings: { 'f-01': 'dropped' },
  })
  const running = await prepare(['--replace'])
  assert.match(
    running.stdout,
    /^REVIEW_REFUSED the review in .*web-12 or an agent of one of its findings runs/,
  )
  // Over, a finding still open: not settled, but nothing runs in it.
  await file(state, envelope, { status: 'complete', findings: { 'f-01': 'open' } })
  await writeFile(path.join(worktree, 'src', 'cart.js'), 'a fix\n')
  const work = await prepare(['--replace'])
  assert.match(
    work.stdout,
    /^REVIEW_REFUSED .*web-12 is kept, it has changes not committed/,
  )
  assert.equal(await readFile(path.join(worktree, 'src', 'cart.js'), 'utf8'), 'a fix\n')
  await gitIn(worktree, ['checkout', '--', '.'])
  const replaced = await prepare(['--replace'])
  assert.equal(replaced.code, 0, replaced.stdout + replaced.stderr)
  const second = await envelopeOf(replaced.stdout)
  assert.equal(second.project, worktree)
  assert.equal(await gitIn(worktree, ['rev-parse', 'HEAD']), head)
  // The earlier review read another head: it holds the worktree no more.
  await file(state, second, { status: 'complete', findings: { 'f-01': 'dropped' } })
  const later = await prepare()
  assert.equal(later.code, 0, later.stdout + later.stderr)
  assert.equal((await envelopeOf(later.stdout)).project, worktree)
})

test('a review that waits for Start the review runs nothing: its worktree is replaced', async (t) => {
  const { dir, git, state, mrAtHead, prepare } = await setup(t)
  await mrAtHead()
  const first = await envelopeOf((await prepare()).stdout)
  const review = await file(state, first, { status: 'preparing' })
  await writeFile(path.join(review, 'lenses.json'), JSON.stringify({ state: 'waiting' }))
  await writeFile(path.join(dir, 'src', 'cart.js'), 'export const total = () => 4\n')
  await git('commit', '-q', '-am', 'later')
  await mrAtHead()
  const replaced = await prepare(['--replace'])
  assert.equal(replaced.code, 0, replaced.stdout + replaced.stderr)
  assert.equal((await envelopeOf(replaced.stdout)).project, first.project)
})

test('a commit made in a settled worktree keeps it: a stop says so, the cleanup keeps it, never a link', async (t) => {
  const { state, mrAtHead, prepare, dir } = await setup(t)
  await mrAtHead()
  const first = await envelopeOf((await prepare()).stdout)
  await file(state, first, { status: 'complete', findings: { 'f-01': 'fixed' } })
  await writeFile(path.join(first.project, 'src', 'cart.js'), 'a fix\n')
  await run('git', [
    '-C',
    first.project,
    '-c',
    'commit.gpgsign=false',
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@t',
    'commit',
    '-q',
    '-am',
    'a fix',
  ])
  const work = await prepare()
  assert.equal(work.code, 2)
  assert.match(
    work.stdout,
    /^REVIEW_REFUSED .*web-12 is kept, its HEAD moved since it was made/,
  )
  // A link among the worktrees: not ours, never followed.
  await symlink(dir, path.join(state, 'worktrees', 'web-12-2'))
  const script = `
    const { cleanWorktrees } = await import(${JSON.stringify(path.join(SCRIPTS, 'lib/worktrees.mjs'))})
    console.log(JSON.stringify(await cleanWorktrees()))
  `
  const ran = await run(process.execPath, ['--input-type=module', '-e', script], {
    env: { TRANCHANT_STATE_DIR: state },
  })
  assert.equal(ran.code, 0, ran.stderr)
  const cleaned = JSON.parse(ran.stdout)
  assert.deepEqual(cleaned.removed, [])
  assert.deepEqual(
    cleaned.kept.map((/** @type {any} */ one) => one.said),
    ['its HEAD moved since it was made'],
  )
  assert.ok(existsSync(first.project))
  assert.ok(existsSync(path.join(dir, 'src', 'cart.js')))
  const again = await prepare(['--again'])
  assert.equal(again.code, 0, again.stdout + again.stderr)
  assert.equal(path.basename((await envelopeOf(again.stdout)).project), 'web-12-3')
})

test('a settled review leaves its worktree to the next one; a fix running holds it', async (t) => {
  const { dir, git, state, mrAtHead, prepare } = await setup(t)
  await mrAtHead()
  const first = await envelopeOf((await prepare()).stdout)
  await file(state, first, { status: 'complete', findings: { 'f-01': 'working' } })
  await writeFile(path.join(dir, 'src', 'cart.js'), 'export const total = () => 3\n')
  await git('commit', '-q', '-am', 'later')
  const head = await mrAtHead()
  const fixing = await prepare(['--replace'])
  assert.match(
    fixing.stdout,
    /^REVIEW_REFUSED the review in .*web-12 or an agent of one of its findings runs/,
  )
  await file(state, first, {
    status: 'complete',
    findings: { 'f-01': 'dropped', 'f-02': 'posted' },
  })
  const next = await prepare()
  assert.equal(next.code, 0, next.stdout + next.stderr)
  assert.equal((await envelopeOf(next.stdout)).project, first.project)
  assert.equal(await gitIn(first.project, ['rev-parse', 'HEAD']), head)
})

test('the cleanup removes the worktrees whose reviews are settled; the home knows their reviews', async (t) => {
  const { state, mrAtHead, prepare, dir } = await setup(t)
  await mrAtHead()
  const settled = await envelopeOf((await prepare()).stdout)
  // Under review when the second starts: it takes a worktree of its own.
  await file(state, settled, { status: 'reviewing' })
  const open = await envelopeOf((await prepare(['--again'])).stdout)
  assert.notEqual(open.project, settled.project)
  const review = await file(state, settled, {
    status: 'complete',
    findings: { 'f-01': 'skipped' },
  })
  const reopened = await file(state, open, {
    status: 'complete',
    findings: { 'f-01': 'open' },
  })
  // Stamped alike, as one clock tick does: the review created last is the one known.
  const tick = new Date()
  await utimes(path.join(review, 'review.json'), tick, tick)
  await utimes(path.join(reopened, 'review.json'), tick, tick)
  const script = `
    const { knownReviews } = await import(${JSON.stringify(path.join(SCRIPTS, 'lib/forge.mjs'))})
    const { cleanWorktrees } = await import(${JSON.stringify(path.join(SCRIPTS, 'lib/worktrees.mjs'))})
    const known = await knownReviews(process.argv[1])
    const cleaned = await cleanWorktrees()
    const after = await knownReviews(process.argv[1])
    console.log(JSON.stringify({ known: [...known.entries()], cleaned, after: [...after.entries()] }))
  `
  const ran = await run(process.execPath, ['--input-type=module', '-e', script, dir], {
    env: { TRANCHANT_STATE_DIR: state },
  })
  assert.equal(ran.code, 0, ran.stderr)
  const { known, cleaned, after } = JSON.parse(ran.stdout)
  assert.equal(known.length, 1)
  assert.equal(known[0][0], URL_12)
  assert.equal(known[0][1].headSha, settled.headSha)
  assert.equal(known[0][1].dir, reopened)
  assert.deepEqual(cleaned, { removed: [settled.project], kept: [] })
  assert.ok(!existsSync(settled.project))
  assert.ok(existsSync(open.project))
  // Its worktree gone, the home still knows the request's reviews.
  assert.deepEqual(after, known)
})
