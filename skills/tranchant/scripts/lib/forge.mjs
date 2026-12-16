// The home's forge (home.mjs): which CLI lists the project's pull or merge
// requests, whether the user is logged in to it, the open ones in a tab, and
// the reviews of them already in the state folder. The CLI's own login is the
// only credential: no token is asked for, read or kept here.
// TRANCHANT_GH and TRANCHANT_GLAB name other executables (the tests' fakes).
import path from 'node:path'
import { firstLine, runWithInput } from './command.mjs'
import { errorCode } from './errors.mjs'
import { readSmall, sizeOf } from './files.mjs'
import { statusOf } from './format.mjs'
import { reviewDir } from './project.mjs'
import { trackerOf } from './tracker.mjs'
import { readdir } from 'node:fs/promises'

/** @typedef {import('./tracker.mjs').Tracker} Tracker */
/** @typedef {'requested' | 'mine' | 'all'} Tab */
/** @typedef {'success' | 'failed' | 'running' | 'canceled' | 'skipped'} Pipeline */

/**
 * One open pull or merge request, as the home lists it: what the forge gave,
 * a size or a pipeline left out when it gave none.
 * @typedef {object} Request
 * @property {string} url
 * @property {number} number The PR's number, the MR's iid.
 * @property {string} title
 * @property {string} author
 * @property {string} source
 * @property {string} target
 * @property {string} createdAt
 * @property {boolean} draft
 * @property {number} [files]
 * @property {boolean} [moreFiles] GitLab counts past 1000 as `1000+`.
 * @property {number} [additions]
 * @property {number} [deletions]
 * @property {Pipeline} [pipeline]
 */

/**
 * A review of a listed request already in the state folder: the newest.
 * @typedef {{ dir: string, status: import('./format.mjs').Status, createdAt: string }} Known
 */

export const TABS = /** @type {const} */ (['requested', 'mine', 'all'])
/** @param {unknown} value @returns {value is Tab} */
export const isTab = (value) =>
  typeof value === 'string' && /** @type {readonly string[]} */ (TABS).includes(value)
/** The most requests a tab lists: the last updated. */
const LIMIT = 50
/** GitLab's list gives no size nor pipeline: asked per MR, at most this many, a few at a time. */
const DETAILS = 30
const PARALLEL = 4
/** Past review folders read, the newest first: each holds a review.json of a few KiB. */
const SCANNED = 200
const MAX_REVIEW = 4 * 1024 * 1024

const gh = () => process.env.TRANCHANT_GH || 'gh'
const glab = () => process.env.TRANCHANT_GLAB || 'glab'

/** A refusal the home shows as is: the CLI's words, or what is missing. */
export class ForgeRefusal extends Error {}

/**
 * The project's forge and the CLI that lists it: the settings' `postWith`,
 * or with `auto` the one the checkout's origin names.
 * @param {string} project
 * @param {'auto' | 'glab' | 'gh'} postWith
 * @returns {Promise<Tracker & { tool: 'gh' | 'glab' }>}
 */
export async function forgeOf(project, postWith) {
  /** @type {Tracker} */
  let tracker
  try {
    tracker = await trackerOf(project, {
      ...(postWith !== 'auto' && { forge: postWith === 'gh' ? 'github' : 'gitlab' }),
    })
  } catch (error) {
    throw new ForgeRefusal(error instanceof Error ? error.message : String(error))
  }
  return { ...tracker, tool: tracker.kind === 'github' ? 'gh' : 'glab' }
}

/**
 * Runs the CLI from the project, each caller naming the host: the words it
 * said when it failed, `code` null when it did not run (not installed, no
 * answer in time).
 * @param {'gh' | 'glab'} tool
 * @param {string[]} args
 * @param {string} project
 */
async function cli(tool, args, project) {
  const command = tool === 'gh' ? gh() : glab()
  const ran = await runWithInput(command, args, '', project)
  return {
    ...ran,
    said:
      firstLine(ran.stderr) || firstLine(ran.stdout) || `${tool} exited with ${ran.code}`,
  }
}

/** A host the page may print in a command to paste: the remote's, which a shell must not read as more. */
const HOST = /^[A-Za-z0-9.-]+(?::\d+)?$/

/**
 * Whether the user is logged in to `tool` on `host`: `auth status`'s exit
 * code, and when not, its words and the command that logs in; no command
 * when the CLI did not run (not installed, no answer), which a login would
 * not mend.
 * @param {'gh' | 'glab'} tool
 * @param {string} host
 * @param {string} project
 * @returns {Promise<{ ok: true } | { ok: false, said: string, command?: string }>}
 */
export async function loginOf(tool, host, project) {
  const ran = await cli(tool, ['auth', 'status', '--hostname', host], project)
  if (ran.code === 0) return { ok: true }
  if (ran.code === null || !HOST.test(host)) return { ok: false, said: ran.said }
  const login =
    host === 'github.com' || host === 'gitlab.com' ? '' : ` --hostname ${host}`
  return { ok: false, said: ran.said, command: `${tool} auth login${login}` }
}

/** A JSON answer, or a refusal with the CLI's words. @param {Awaited<ReturnType<typeof cli>>} ran @param {string} what */
function parsed(ran, what) {
  if (ran.code !== 0) throw new ForgeRefusal(`${what}: ${ran.said}`)
  try {
    return JSON.parse(ran.stdout)
  } catch {
    throw new ForgeRefusal(`${what}: the answer is not JSON`)
  }
}

/** A list answer; anything else (an error the CLI exited 0 on) a refusal, never an empty list. @param {unknown} answer @param {string} what */
function listOf(answer, what) {
  if (!Array.isArray(answer))
    throw new ForgeRefusal(
      `${what}: the answer is not a list: ${JSON.stringify(answer).slice(0, 200)}`,
    )
  return answer
}

const text = (/** @type {unknown} */ value) => (typeof value === 'string' ? value : '')
const count = (/** @type {unknown} */ value) =>
  Number.isInteger(value) && Number(value) >= 0 ? Number(value) : undefined
const httpUrl = (/** @type {unknown} */ value) =>
  typeof value === 'string' && value.startsWith('https://') ? value : undefined

/**
 * A GitHub check rollup as one state: a failure first, then a check still
 * running, then success; none when there is no check.
 * @param {unknown} rollup
 * @returns {Pipeline | undefined}
 */
export function rollupOf(rollup) {
  if (!Array.isArray(rollup) || !rollup.length) return undefined
  const states = rollup.map((/** @type {any} */ one) =>
    String(one?.conclusion || one?.state || one?.status || '').toUpperCase(),
  )
  if (
    states.some((one) =>
      ['FAILURE', 'ERROR', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE'].includes(
        one,
      ),
    )
  )
    return 'failed'
  if (
    states.some((one) =>
      [
        '',
        'PENDING',
        'EXPECTED',
        'QUEUED',
        'IN_PROGRESS',
        'WAITING',
        'REQUESTED',
      ].includes(one),
    )
  )
    return 'running'
  if (states.some((one) => ['CANCELLED', 'STALE'].includes(one))) return 'canceled'
  if (states.every((one) => ['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(one)))
    return 'success'
  return 'skipped'
}

/**
 * A GitLab pipeline status as one state; none for no pipeline.
 * @param {unknown} status
 * @returns {Pipeline | undefined}
 */
export function pipelineOf(status) {
  if (typeof status !== 'string' || !status) return undefined
  if (status === 'success') return 'success'
  if (status === 'failed') return 'failed'
  if (
    [
      'running',
      'pending',
      'created',
      'preparing',
      'waiting_for_resource',
      'waiting_for_callback',
      'scheduled',
    ].includes(status)
  )
    return 'running'
  if (status === 'canceled') return 'canceled'
  return 'skipped'
}

/**
 * A pull request as `gh pr list --json` gives it; undefined when it lacks
 * its url, number or title.
 * @param {any} pr
 * @returns {Request | undefined}
 */
export function fromGithub(pr) {
  const url = httpUrl(pr?.url)
  if (!url || !Number.isInteger(pr.number) || !text(pr.title)) return undefined
  const pipeline = rollupOf(pr.statusCheckRollup)
  const files = count(pr.changedFiles)
  const additions = count(pr.additions)
  const deletions = count(pr.deletions)
  return {
    url,
    number: pr.number,
    title: text(pr.title),
    author: text(pr.author?.login) || 'unknown',
    source: text(pr.headRefName),
    target: text(pr.baseRefName),
    createdAt: text(pr.createdAt),
    draft: pr.isDraft === true,
    ...(files !== undefined && { files }),
    ...(additions !== undefined && { additions }),
    ...(deletions !== undefined && { deletions }),
    ...(pipeline && { pipeline }),
  }
}

/**
 * A merge request as GitLab's API gives it, with its details when asked
 * (`changes_count`, `head_pipeline`); undefined when it lacks its url, iid
 * or title.
 * @param {any} mr
 * @param {any} [detail]
 * @returns {Request | undefined}
 */
export function fromGitlab(mr, detail) {
  const url = httpUrl(mr?.web_url)
  if (!url || !Number.isInteger(mr.iid) || !text(mr.title)) return undefined
  const changes = /^(\d+)(\+?)$/.exec(String(detail?.changes_count ?? ''))
  const pipeline = pipelineOf(detail?.head_pipeline?.status ?? mr.head_pipeline?.status)
  return {
    url,
    number: mr.iid,
    title: text(mr.title),
    author: text(mr.author?.username) || 'unknown',
    source: text(mr.source_branch),
    target: text(mr.target_branch),
    createdAt: text(mr.created_at),
    draft: mr.draft === true || mr.work_in_progress === true,
    ...(changes && { files: Number(changes[1]) }),
    ...(changes?.[2] && { moreFiles: true }),
    ...(pipeline && { pipeline }),
  }
}

const GITHUB_FIELDS =
  'number,url,title,author,headRefName,baseRefName,createdAt,isDraft,additions,deletions,changedFiles,statusCheckRollup'

/**
 * `work` on each item, PARALLEL at a time, in their order.
 * @template T, R
 * @param {T[]} items
 * @param {(item: T) => Promise<R>} work
 */
async function inTurns(items, work) {
  /** @type {R[]} */
  const done = []
  for (let i = 0; i < items.length; i += PARALLEL)
    done.push(...(await Promise.all(items.slice(i, i + PARALLEL).map(work))))
  return done
}

/**
 * The project's open requests in `tab`: review requested from the user, the
 * user's own, or all of them; the last updated first.
 * @param {Tracker & { tool: 'gh' | 'glab' }} forge
 * @param {Tab} tab
 * @param {string} project
 * @returns {Promise<{ requests: Request[], unsized: number }>} `unsized`: those listed without their size and checks.
 */
export async function listRequests(forge, tab, project) {
  if (forge.tool === 'gh') {
    // gh lists the newest created first unless the search sorts them.
    const search = [
      ...(tab === 'requested' ? ['review-requested:@me'] : []),
      ...(tab === 'mine' ? ['author:@me'] : []),
      'sort:updated-desc',
    ].join(' ')
    const answer = parsed(
      await cli(
        'gh',
        [
          'pr',
          'list',
          '--repo',
          `${forge.host}/${forge.path}`,
          '--state',
          'open',
          '--limit',
          String(LIMIT),
          '--search',
          search,
          '--json',
          GITHUB_FIELDS,
        ],
        project,
      ),
      'gh cannot list the pull requests',
    )
    const requests = listOf(answer, 'gh cannot list the pull requests').flatMap(
      (pr) => fromGithub(pr) ?? [],
    )
    return { requests, unsized: 0 }
  }
  const host = ['--hostname', forge.host]
  const projectPath = `projects/${encodeURIComponent(forge.path)}`
  let who = ''
  if (tab !== 'all') {
    const me = parsed(
      await cli('glab', ['api', ...host, 'user'], project),
      'glab cannot say who you are',
    )
    who = text(me?.username)
    if (!who) throw new ForgeRefusal('glab cannot say who you are: no username')
  }
  const query = new URLSearchParams({
    state: 'opened',
    order_by: 'updated_at',
    per_page: String(LIMIT),
    ...(tab === 'requested' && { reviewer_username: who }),
    ...(tab === 'mine' && { author_username: who }),
  })
  const answer = parsed(
    await cli(
      'glab',
      ['api', ...host, `${projectPath}/merge_requests?${query.toString()}`],
      project,
    ),
    'glab cannot list the merge requests',
  )
  const listed = listOf(answer, 'glab cannot list the merge requests')
  const details = await inTurns(listed.slice(0, DETAILS), async (mr) => {
    if (!Number.isInteger(mr?.iid)) return undefined
    const ran = await cli(
      'glab',
      ['api', ...host, `${projectPath}/merge_requests/${mr.iid}`],
      project,
    )
    // Its size and pipeline only: a request left without them is still listed.
    if (ran.code !== 0) return undefined
    try {
      return JSON.parse(ran.stdout)
    } catch {
      return undefined
    }
  })
  const requests = listed.flatMap((mr, i) => fromGitlab(mr, details[i]) ?? [])
  // Said on the page: a row with no size nor checks is the forge's silence, not a small change.
  return { requests, unsized: listed.length - details.filter(Boolean).length }
}

/**
 * The project's reviews of a pull or merge request, by its url: the newest
 * of each, the threads' imports (`/tranchant comments`) left out. A folder
 * that cannot be read is skipped.
 * @param {string} project
 * @returns {Promise<Map<string, Known>>}
 */
export async function knownReviews(project) {
  const root = path.dirname(reviewDir(project, 'x'))
  /** @type {string[]} */
  let names
  try {
    names = await readdir(root)
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return new Map()
    throw error
  }
  const stamped = await Promise.all(
    names
      .filter((name) => !name.startsWith('comments-') && !name.startsWith('.'))
      .map((name) => {
        const file = path.join(root, name, 'review.json')
        return sizeOf(file).then(
          (info) => ({ dir: path.join(root, name), file, at: info.at }),
          () => undefined,
        )
      }),
  )
  const newest = stamped
    .flatMap((one) => (one ? [one] : []))
    .toSorted((a, b) => b.at - a.at)
    .slice(0, SCANNED)
  /** @type {Map<string, Known>} */
  const known = new Map()
  const read = await inTurns(newest, (one) =>
    readSmall(one.file, MAX_REVIEW)
      .then((raw) => ({ ...one, review: JSON.parse(raw) }))
      // Half written (prepare.mjs at work) or mangled: skipped, as an unreadable one.
      .catch(() => undefined),
  )
  for (const one of read) {
    const url = httpUrl(one?.review?.mr?.url)
    if (!one || !url || known.has(url)) continue
    known.set(url, {
      dir: one.dir,
      status: statusOf(one.review),
      createdAt: text(one.review.createdAt),
    })
  }
  return known
}
