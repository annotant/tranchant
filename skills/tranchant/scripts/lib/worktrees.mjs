// A pull or merge request's review runs in a worktree of its own
// (prepare.mjs): `<state>/worktrees/<name>-<n>`, detached at the head it
// reads, so the files of the checkout it comes from are never touched; the
// review's fixes land in the worktree. The worktree goes once every review
// in it is settled and it holds no work (a fix left uncommitted keeps it),
// never while a review or an agent of its findings runs. A second review of
// a head already under review, asked anyway, takes `<name>-<n>-2`, and on.
import { execFile } from 'node:child_process'
import {
  appendFile,
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  stat,
} from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { errorCode } from './errors.mjs'
import { parseDecisions, statusOf } from './format.mjs'
import { reviewDir, STATE_ROOT } from './project.mjs'

const exec = promisify(execFile)

/** The reviews' worktrees, one folder per request and try. */
const WORKTREES_DIR = path.join(STATE_ROOT, 'worktrees')
/** A review with nothing under way, untouched this long, counts as settled: its findings were left undecided. */
const IDLE_DAYS = 30
const DAY_MS = 24 * 60 * 60_000
/** `<name>-<n>`, then `-2` up to this: past it, a request has too many reviews not settled. */
const TRIES = 20
/** A worktree with no review in it this young may be one prepare.mjs is making now. */
const YOUNG_MS = 60 * 60_000

/** Decided for good: nothing left to do in the worktree. */
const FINAL = new Set(['fixed', 'posted', 'moved', 'dropped', 'skipped'])
/** An agent is on it, or one starts or resumes on it in the worktree. */
const UNDER_WAY = new Set(['queued', 'working', 'asking'])

/**
 * Why a review cannot take its worktree now: `held`, a review of the same
 * head is not settled; `taken`, an earlier review of the request is not
 * settled in it; `running`, that review or one of its fixes runs; `work`,
 * the worktree holds work a removal would lose; `full`, every try is taken.
 */
export class WorktreeStop extends Error {
  /**
   * @param {'held' | 'taken' | 'running' | 'work' | 'full'} kind
   * @param {string} message
   * @param {{ worktree: string, review?: string, headSha?: string, command?: string }} where
   */
  constructor(kind, message, where) {
    super(message)
    this.kind = kind
    this.worktree = where.worktree
    this.review = where.review
    this.headSha = where.headSha
    this.command = where.command
  }
}

/**
 * The worktree's folder name of request `number` of the project at
 * `projectPath` (`group/name`): its last part, then the number.
 * @param {string} projectPath
 * @param {number} number
 */
export function worktreeName(projectPath, number) {
  const last = projectPath.split('/').findLast(Boolean) ?? ''
  // In lower case, as the home's project keys are: both name the same folder.
  const name = last
    .toLowerCase()
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[.-]+/, '')
    .slice(0, 60)
  return `${name || 'request'}-${number}`
}

/** What git said when it failed, its first line. @param {unknown} error */
function gitSaid(error) {
  const stderr =
    error && typeof error === 'object' && 'stderr' in error ? String(error.stderr) : ''
  const line = stderr.split('\n').find((one) => one.trim()) ?? ''
  return (
    line.trim().replace(/^(?:fatal|error): /, '') ||
    (error instanceof Error ? error.message : String(error))
  )
}

/** git in `cwd`, no optional lock: a look must not rewrite the index. @param {string} cwd @param {string[]} args */
const git = async (cwd, args) =>
  (
    await exec('git', ['--no-optional-locks', '-C', cwd, ...args], {
      timeout: 60_000,
      maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, LC_ALL: 'C' },
    })
  ).stdout.trim()

/** The real path of the repository's shared `.git` that `dir` is in. @param {string} dir */
async function commonDir(dir) {
  const said = await git(dir, ['rev-parse', '--git-common-dir'])
  return realpath(path.resolve(dir, said))
}

/** The real path of `dir`, or `dir` when it is not there. @param {string} dir */
const real = (dir) => realpath(dir).catch(() => path.resolve(dir))

/** A file's time, 0 when it cannot be read. @param {string} file */
const timeOf = (file) =>
  stat(file).then(
    (info) => info.mtimeMs,
    () => 0,
  )

/**
 * A review whose project is a worktree, as its standing reads it.
 * @typedef {object} Standing
 * @property {string} dir Its review folder.
 * @property {string} [url] Its request's url.
 * @property {string} headSha
 * @property {boolean} settled Nothing under way, and over with each finding decided, or left a while.
 * @property {boolean} running Its reviewers, or an agent of one of its findings, at work or about to be.
 */

/**
 * The reviews whose project is `worktree`, as their files hold them now.
 * @param {string} worktree Its real path.
 * @param {number} now
 * @returns {Promise<Standing[]>}
 */
async function reviewsIn(worktree, now) {
  const root = path.dirname(reviewDir(worktree, 'x'))
  const names = await readdir(root).catch((error) => {
    if (errorCode(error) === 'ENOENT') return /** @type {string[]} */ ([])
    throw error
  })
  /** @type {Standing[]} */
  const found = []
  for (const name of names) {
    if (name.startsWith('.')) continue
    const dir = path.join(root, name)
    let review
    try {
      review = JSON.parse(await readFile(path.join(dir, 'review.json'), 'utf8'))
    } catch {
      // Half written or mangled: it holds the worktree as one not settled would.
      found.push({ dir, headSha: '', settled: false, running: false })
      continue
    }
    const headSha = typeof review?.headSha === 'string' ? review.headSha : ''
    /** @type {Record<string, { state?: string }>} */
    let decided = {}
    try {
      decided = parseDecisions(
        await readFile(path.join(dir, 'decisions.json'), 'utf8'),
      ).findings
    } catch (error) {
      if (errorCode(error) !== 'ENOENT') {
        found.push({ dir, headSha, settled: false, running: false })
        continue
      }
    }
    const ids = new Set(
      (Array.isArray(review?.findings) ? review.findings : [])
        .map((/** @type {any} */ one) => one?.id)
        .filter((/** @type {unknown} */ id) => typeof id === 'string'),
    )
    const files = await readdir(path.join(dir, 'findings')).catch(() => [])
    for (const file of files) if (file.endsWith('.json')) ids.add(file.slice(0, -5))
    const states = [...ids].map((id) => decided[id]?.state ?? 'open')
    const status = statusOf(review ?? {})
    const over = status === 'complete' || status === 'refused'
    const touched = Math.max(
      ...(await Promise.all(
        ['review.json', 'decisions.json', 'findings', 'lenses.json'].map((one) =>
          timeOf(path.join(dir, one)),
        ),
      )),
    )
    // Waiting for Start the review, or its session gone a month ago: no agent reads it.
    const idle = now - touched > IDLE_DAYS * DAY_MS
    const waiting = !over && (await lensesWait(dir))
    const underWay = states.some((state) => UNDER_WAY.has(state))
    found.push({
      dir,
      ...(typeof review?.mr?.url === 'string' && { url: review.mr.url }),
      headSha,
      settled: !underWay && (idle || (over && states.every((state) => FINAL.has(state)))),
      running: underWay || (!over && !waiting && !idle),
    })
  }
  return found
}

/** Whether the review's lenses are built and it waits for Start the review. @param {string} dir */
const lensesWait = (dir) =>
  readFile(path.join(dir, 'lenses.json'), 'utf8').then(
    (text) => JSON.parse(text)?.state === 'waiting',
    () => false,
  )

/**
 * The work in the worktree at `dir` that removing it would lose: changes
 * not committed (untracked files too, whatever the user's settings), or a
 * HEAD that moved since the worktree was made. None when there is none.
 * @param {string} dir
 */
async function workIn(dir) {
  try {
    if (await git(dir, ['status', '--porcelain', '--untracked-files=all']))
      return 'it has changes not committed'
    // Its own HEAD's log: one line for `worktree add`, more once anyone committed or checked out.
    const moves = await git(dir, ['reflog', 'show', '--format=%H', 'HEAD', '--'])
    if (moves.split('\n').filter(Boolean).length > 1)
      return 'its HEAD moved since it was made'
    return undefined
  } catch (error) {
    return `git cannot say whether it holds work: ${gitSaid(error)}`
  }
}

/**
 * What the folder `dir` holds: nothing (`free`); a worktree of this
 * repository for this request (`ours`): the reviews it holds now, those
 * that read its HEAD, and its work; anything else (`other`), left alone,
 * with its reviews when git cannot read it (a review of the request there
 * still holds its head).
 * @param {string} dir
 * @param {string} common The checkout's shared `.git`.
 * @param {string} url
 * @param {number} now
 * @returns {Promise<{ kind: 'free' } | { kind: 'other', reviews: Standing[] } | { kind: 'ours', reviews: Standing[], work?: string, young: boolean }>}
 */
async function standingOf(dir, common, url, now) {
  const info = await lstat(dir).catch(() => undefined)
  if (!info) return { kind: 'free' }
  // A link or a file is no worktree of ours: never followed, never removed.
  if (!info.isDirectory()) return { kind: 'other', reviews: [] }
  const all = await reviewsIn(dir, now)
  let theirs
  try {
    theirs = await commonDir(dir)
  } catch {
    return { kind: 'other', reviews: all }
  }
  if (theirs !== common || all.some((one) => one.url && one.url !== url))
    return { kind: 'other', reviews: [] }
  return { kind: 'ours', ...(await holding(dir, all, now)) }
}

/**
 * Of a worktree's reviews, those that hold it: they read its HEAD (a review
 * whose worktree was replaced read another one, and holds it no more); its
 * work; and whether it is young, with no review yet.
 * @param {string} dir
 * @param {Standing[]} all
 * @param {number} now
 */
async function holding(dir, all, now) {
  const head = await git(dir, ['rev-parse', 'HEAD']).catch(() => '')
  const reviews = head
    ? all.filter((one) => !one.headSha || same(one.headSha, head))
    : all
  const work = await workIn(dir)
  const young = !all.length && now - (await timeOf(dir)) < YOUNG_MS
  return { reviews, ...(work && { work }), young }
}

/** Two shas that name the same commit, one maybe short. @param {string} a @param {string} b */
const same = (a, b) => !!a && !!b && (a.startsWith(b) || b.startsWith(a))

const shortSha = (/** @type {string} */ sha) => sha.slice(0, 7)

/** A path as a shell reads it back: quoted when it holds more than plain characters. @param {string} one */
const quoted = (one) =>
  /^[\w./@:+-]+$/.test(one) ? one : `'${one.replaceAll("'", `'\\''`)}'`

/**
 * Where the review of `url` at `headSha` takes its worktree, `clear` when an
 * earlier one is there to remove first; a WorktreeStop when it cannot now.
 * `again`: a second review of a head under review, in the next try that is
 * free or whose reviews are settled. `replace`: the worktree of an earlier
 * review not settled is made again at the new head (that review's findings
 * and decisions stay, its fixes would then run on the new head's files),
 * refused while that review or an agent of one of its findings runs, or
 * while the worktree holds work.
 * @param {{ checkout: string, name: string, url: string, headSha?: string, again?: boolean, replace?: boolean, now?: number }} options
 * @returns {Promise<{ dir: string, clear: boolean }>}
 */
export async function planWorktree({
  checkout,
  name,
  url,
  headSha,
  again = false,
  replace = false,
  now = Date.now(),
}) {
  const common = await commonDir(checkout)
  const base = path.join(await real(WORKTREES_DIR), name)
  const slots = []
  for (let one = 1; one <= TRIES; one++) {
    const dir = one === 1 ? base : `${base}-${one}`
    slots.push({ dir, standing: await standingOf(dir, common, url, now) })
  }
  if (headSha && !again)
    for (const slot of slots) {
      if (slot.standing.kind === 'free') continue
      const held = slot.standing.reviews.find(
        (one) => one.url === url && same(one.headSha, headSha) && !one.settled,
      )
      if (held)
        throw new WorktreeStop(
          'held',
          `a review of ${url} at ${shortSha(headSha)} is not settled yet: /tranchant ${held.dir} opens it, or review it again anyway (--again), in a worktree of its own`,
          { worktree: slot.dir, review: held.dir, headSha: held.headSha },
        )
    }
  for (const slot of slots) {
    const { standing, dir } = slot
    if (standing.kind === 'free') return { dir, clear: false }
    if (standing.kind === 'other' || standing.young) continue
    const earlier = standing.reviews.find((one) => !one.settled)
    if (!earlier && !standing.work) return { dir, clear: true }
    if (again) continue
    if (!earlier)
      throw new WorktreeStop(
        'work',
        `${dir} is kept, ${standing.work}: commit, push or discard it first`,
        { worktree: dir, command: `git -C ${quoted(dir)} status` },
      )
    if (!replace)
      throw new WorktreeStop(
        'taken',
        `${dir} holds an earlier review of ${url}${earlier.headSha ? ` at ${shortSha(earlier.headSha)}` : ''}, not settled: /tranchant ${earlier.dir} opens it, replace its worktree (--replace), or review it in a worktree of its own (--again)`,
        {
          worktree: dir,
          review: earlier.dir,
          ...(earlier.headSha && { headSha: earlier.headSha }),
          // Without --force: git refuses a worktree that holds changes.
          command: `git -C ${quoted(checkout)} worktree remove ${quoted(dir)}`,
        },
      )
    const running = standing.reviews.find((one) => one.running)
    if (running)
      throw new WorktreeStop(
        'running',
        `the review in ${dir} or an agent of one of its findings runs: stop it first (/tranchant ${running.dir})`,
        { worktree: dir, review: running.dir, headSha: running.headSha },
      )
    if (standing.work)
      throw new WorktreeStop(
        'work',
        `${dir} is kept, ${standing.work}: commit, push or discard it first`,
        { worktree: dir, review: earlier.dir, command: `git -C ${quoted(dir)} status` },
      )
    return { dir, clear: true }
  }
  throw new WorktreeStop(
    'full',
    `${TRIES} worktrees of ${url} are taken: settle or remove one first`,
    { worktree: base },
  )
}

/**
 * Removes the worktree at `dir` of the checkout's repository. Its standing
 * was read first: only one that holds no work comes here.
 * @param {string} checkout
 * @param {string} dir
 */
async function removeWorktree(checkout, dir) {
  try {
    // Past a change made since the standing was read, and the files git ignores (a fix's build): both go.
    await git(checkout, ['worktree', 'remove', '--force', dir])
  } catch (error) {
    throw new Error(`git cannot remove the worktree ${dir}: ${gitSaid(error)}`, {
      cause: error,
    })
  }
}

/** The file that lists the worktrees made from a checkout: their reviews outlive them. @param {string} checkout */
const madeFile = (checkout) =>
  path.join(path.dirname(path.dirname(reviewDir(checkout, 'x'))), 'worktrees.txt')

/**
 * Makes the review's worktree as planned, detached at `headSha`: its real
 * path, noted beside the checkout's reviews.
 * @param {string} checkout
 * @param {{ dir: string, clear: boolean }} plan
 * @param {string} headSha
 */
export async function makeWorktree(checkout, plan, headSha) {
  if (plan.clear) await removeWorktree(checkout, plan.dir)
  await mkdir(path.dirname(plan.dir), { recursive: true })
  try {
    await git(checkout, ['worktree', 'add', '--detach', '--quiet', plan.dir, headSha])
  } catch (error) {
    throw new Error(`git cannot make the worktree ${plan.dir}: ${gitSaid(error)}`, {
      cause: error,
    })
  }
  const dir = await realpath(plan.dir)
  const file = madeFile(checkout)
  const known = await readFile(file, 'utf8').catch(() => '')
  if (!known.split('\n').includes(dir)) {
    await mkdir(path.dirname(file), { recursive: true })
    await appendFile(file, `${dir}\n`)
  }
  return dir
}

/**
 * The reviews' worktrees made from the checkout, each by its real path:
 * those git lists under `WORKTREES_DIR`, and those noted when they were
 * made, removed since or not (their reviews stay).
 * @param {string} checkout
 * @param {{ quiet?: boolean }} [options] `quiet`: a project that is no git checkout is no failure.
 * @returns {Promise<string[]>}
 */
export async function worktreesOf(checkout, { quiet = false } = {}) {
  const root = await real(WORKTREES_DIR)
  let said = ''
  try {
    said = await git(checkout, ['worktree', 'list', '--porcelain'])
  } catch (error) {
    if (!quiet)
      console.error(
        `tranchant: git cannot list the worktrees of ${checkout}: ${gitSaid(error)}`,
      )
  }
  const listed = await Promise.all(
    said
      .split('\n')
      .filter((line) => line.startsWith('worktree '))
      .map((line) => real(line.slice('worktree '.length))),
  )
  const noted = (await readFile(madeFile(checkout), 'utf8').catch(() => '')).split('\n')
  return [
    ...new Set([...listed, ...noted].filter((dir) => dir && path.dirname(dir) === root)),
  ]
}

/**
 * The folders that hold the reviews of the project of the review at `dir`:
 * its own, its checkout's and those of the checkout's worktrees.
 * @param {string} dir
 */
export async function reviewRoots(dir) {
  const own = path.dirname(dir)
  let review
  try {
    review = JSON.parse(await readFile(path.join(dir, 'review.json'), 'utf8'))
  } catch {
    return [own]
  }
  const checkout = [review?.checkout, review?.project].find(
    (one) => typeof one === 'string' && path.isAbsolute(one),
  )
  if (!checkout) return [own]
  return [...new Set([own, ...(await checkoutRoots(checkout))])]
}

/**
 * The folders that hold the reviews of a checkout's project: its own, then
 * those of its worktrees.
 * @param {string} checkout
 */
export async function checkoutRoots(checkout) {
  const trees = await worktreesOf(checkout, { quiet: true })
  return [
    ...new Set([checkout, ...trees].map((one) => path.dirname(reviewDir(one, 'x')))),
  ]
}

/**
 * Removes each worktree of `WORKTREES_DIR` whose reviews are all settled and
 * which holds no work: `removed`, and `kept` with why, for those past the
 * rule that stayed, or whose repository git cannot read. Never one a review
 * or an agent of its findings runs in, nor one made in the last hour with no
 * review yet (prepare.mjs at work), nor a link.
 * @param {number} [now]
 */
export async function cleanWorktrees(now = Date.now()) {
  /** @type {string[]} */
  const removed = []
  /** @type {{ dir: string, said: string }[]} */
  const kept = []
  const root = await real(WORKTREES_DIR)
  const names = await readdir(root).catch((error) => {
    if (errorCode(error) === 'ENOENT') return /** @type {string[]} */ ([])
    throw error
  })
  for (const name of names) {
    const dir = path.join(root, name)
    const info = await lstat(dir).catch(() => undefined)
    if (!info?.isDirectory()) continue
    let common
    try {
      common = await commonDir(dir)
    } catch (error) {
      kept.push({ dir, said: `git cannot read it: ${gitSaid(error)}` })
      continue
    }
    const all = await reviewsIn(dir, now)
    const { reviews, work, young } = await holding(dir, all, now)
    if (young || reviews.some((one) => !one.settled)) continue
    if (work) {
      kept.push({ dir, said: work })
      continue
    }
    // The main checkout's: a worktree is removed from its repository.
    const checkout = path.basename(common) === '.git' ? path.dirname(common) : common
    try {
      await removeWorktree(checkout, dir)
      removed.push(dir)
    } catch (error) {
      kept.push({ dir, said: error instanceof Error ? error.message : String(error) })
    }
  }
  return { removed, kept }
}
