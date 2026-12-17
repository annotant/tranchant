// The home's forge (home.mjs): which CLI lists the project's pull or merge
// requests, whether the user is logged in to it and as whom, the open ones
// (each marked for the user or theirs, so the page filters them itself), and
// the reviews of them already in the state folder. The CLI's own login is the
// only credential: no token is asked for, read or kept here.
// TRANCHANT_GH and TRANCHANT_GLAB name other executables (the tests' fakes).
import path from 'node:path'
import { firstLine, runWithInput } from './command.mjs'
import { errorCode } from './errors.mjs'
import { readSmall, sizeOf } from './files.mjs'
import { oneLine, statusOf } from './format.mjs'
import { reviewDir } from './project.mjs'
import { keyOf } from './projects.mjs'
import { trackerOf } from './tracker.mjs'
import { worktreesOf } from './worktrees.mjs'
import { readdir } from 'node:fs/promises'

/** @typedef {import('./tracker.mjs').Tracker} Tracker */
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
 * @property {string} [head] Its head commit now, when the forge gives it: a review of an older one offers its new head.
 * @property {string} createdAt
 * @property {string} updatedAt
 * @property {boolean} draft
 * @property {'requested' | 'assigned'} [forMe] Its review is asked of the user, or it is assigned to them.
 * @property {boolean} mine The user opened it.
 * @property {number} [files]
 * @property {boolean} [moreFiles] GitLab counts past 1000 as `1000+`.
 * @property {number} [additions]
 * @property {number} [deletions]
 * @property {Pipeline} [pipeline]
 */

/**
 * A review of a listed request already in the state folder: the newest.
 * @typedef {{ dir: string, status: import('./format.mjs').Status, createdAt: string, headSha?: string }} Known
 */

/** The most requests listed: the last updated. */
const LIMIT = 100
/** The most pages of projects asked of a host: 500 projects. */
const PROJECT_PAGES = 5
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
const HOST = /^[A-Za-z0-9][A-Za-z0-9.-]*(?::\d+)?$/

/**
 * Whether the user is logged in to `tool` on `host`: `auth status`'s exit
 * code, and when not, whether the CLI ran at all, its words and the command
 * that logs in; no command when the CLI did not run (not installed, no
 * answer), which a login would not mend.
 * @param {'gh' | 'glab'} tool
 * @param {string} host
 * @param {string} project
 * @returns {Promise<{ ok: true } | { ok: false, ran: boolean, said: string, command?: string }>}
 */
export async function loginOf(tool, host, project) {
  const ran = await cli(tool, ['auth', 'status', '--hostname', host], project)
  if (ran.code === 0) return { ok: true }
  const answered = ran.code !== null
  const command = loginCommandOf(tool, host)
  if (!answered || !command) return { ok: false, ran: answered, said: ran.said }
  return { ok: false, ran: true, said: ran.said, command }
}

/**
 * The command that logs `tool` in to `host`; none for a host a shell would
 * read as more than a host.
 * @param {'gh' | 'glab'} tool
 * @param {string} host
 */
export function loginCommandOf(tool, host) {
  if (!HOST.test(host)) return undefined
  const login =
    host === 'github.com' || host === 'gitlab.com' ? '' : ` --hostname ${host}`
  return `${tool} auth login${login}`
}

/**
 * What lists the project's requests, as the page says it.
 * @param {{ tool: 'gh' | 'glab', host: string, path: string }} forge
 */
export const listCommandOf = (forge) =>
  forge.tool === 'gh'
    ? `gh pr list --repo ${forge.host}/${forge.path}`
    : `glab api projects/${forge.path}/merge_requests`

/**
 * The user's login on `host`, as the CLI knows it: what marks a request as
 * theirs or as waiting for them.
 * @param {'gh' | 'glab'} tool
 * @param {string} host
 * @param {string} project
 */
export async function whoOf(tool, host, project) {
  const me = parsed(
    await cli(tool, ['api', '--hostname', host, 'user'], project),
    `${tool} cannot say who you are`,
  )
  const login = text(tool === 'gh' ? me?.login : me?.username)
  if (!login) throw new ForgeRefusal(`${tool} cannot say who you are: no login`)
  return login
}

/**
 * One CLI's login, as Settings › Forge shows it: the host it was asked on,
 * and who the user is there when logged in.
 * @typedef {{ tool: 'gh' | 'glab', host: string, ok: boolean, who?: string, ran?: boolean, said?: string, command?: string }} Login
 */

/** Each CLI's public host: the one asked when the project's origin is not on it. */
const PUBLIC_HOSTS = /** @type {const} */ ({ gh: 'github.com', glab: 'gitlab.com' })

/**
 * Whether the user is logged in to glab and to gh, each on the project's
 * host when its origin is that CLI's (as `postWith` reads it), else on its
 * public host; who they are there, when the CLI says. `uses` is the CLI
 * `postWith` lists and posts with on this project, null when the origin
 * names neither forge, and `reason` why.
 * @param {string} project
 * @param {'auto' | 'glab' | 'gh'} postWith
 * @returns {Promise<{ uses: 'gh' | 'glab' | null, reason?: string, logins: Login[] }>}
 */
export async function loginsOf(project, postWith) {
  /** @type {(Tracker & { tool: 'gh' | 'glab' }) | undefined} */
  let forge
  /** @type {string | undefined} */
  let reason
  try {
    forge = await forgeOf(project, postWith)
  } catch (error) {
    if (!(error instanceof ForgeRefusal)) throw error
    reason = error.message
  }
  const logins = await Promise.all(
    /** @type {const} */ (['glab', 'gh']).map(async (tool) => {
      const host = forge?.tool === tool ? forge.host : PUBLIC_HOSTS[tool]
      const login = await loginOf(tool, host, project)
      if (!login.ok) return { tool, host, ...login }
      const who = await whoOf(tool, host, project).catch((error) => {
        // Logged in all the same: the row goes without the name, stderr says why.
        console.error(`tranchant: ${tool} on ${host}: ${oneLine(String(error))}`)
        return undefined
      })
      return { tool, host, ok: true, ...(who && { who }) }
    }),
  )
  return { uses: forge?.tool ?? null, ...(reason && { reason }), logins }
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
/** A head commit as a forge gives it. */
const SHA = /^[0-9a-f]{40,64}$/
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

/** Whether `people` (users as the forge lists them) holds `me`. @param {unknown} people @param {string} me @param {string} key */
const holds = (people, me, key) =>
  Array.isArray(people) &&
  people.some(
    (/** @type {any} */ one) => text(one?.[key]).toLowerCase() === me.toLowerCase(),
  )

/**
 * A pull request as `gh pr list --json` gives it, marked for `me`; undefined
 * when it lacks its url, number or title. A review asked of a team is not
 * read as asked of `me`.
 * @param {any} pr
 * @param {string} me
 * @returns {Request | undefined}
 */
export function fromGithub(pr, me) {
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
    ...(SHA.test(text(pr.headRefOid)) && { head: text(pr.headRefOid) }),
    createdAt: text(pr.createdAt),
    updatedAt: text(pr.updatedAt) || text(pr.createdAt),
    draft: pr.isDraft === true,
    ...forMeOf(holds(pr.reviewRequests, me, 'login'), holds(pr.assignees, me, 'login')),
    mine: text(pr.author?.login).toLowerCase() === me.toLowerCase(),
    ...(files !== undefined && { files }),
    ...(additions !== undefined && { additions }),
    ...(deletions !== undefined && { deletions }),
    ...(pipeline && { pipeline }),
  }
}

/** The review asked first, then the assignment. @param {boolean} requested @param {boolean} assigned */
const forMeOf = (requested, assigned) =>
  requested
    ? { forMe: /** @type {const} */ ('requested') }
    : assigned
      ? { forMe: /** @type {const} */ ('assigned') }
      : {}

/**
 * A merge request as GitLab's API gives it, marked for `me`, with its
 * details when asked (`changes_count`, `head_pipeline`); undefined when it
 * lacks its url, iid or title.
 * @param {any} mr
 * @param {string} me
 * @param {any} [detail]
 * @returns {Request | undefined}
 */
export function fromGitlab(mr, me, detail) {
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
    ...(SHA.test(text(mr.sha)) && { head: text(mr.sha) }),
    createdAt: text(mr.created_at),
    updatedAt: text(mr.updated_at) || text(mr.created_at),
    draft: mr.draft === true || mr.work_in_progress === true,
    ...forMeOf(holds(mr.reviewers, me, 'username'), holds(mr.assignees, me, 'username')),
    mine: text(mr.author?.username).toLowerCase() === me.toLowerCase(),
    ...(changes && { files: Number(changes[1]) }),
    ...(changes?.[2] && { moreFiles: true }),
    ...(pipeline && { pipeline }),
  }
}

const GITHUB_FIELDS =
  'number,url,title,author,headRefName,headRefOid,baseRefName,createdAt,updatedAt,isDraft,additions,deletions,changedFiles,statusCheckRollup,reviewRequests,assignees'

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
 * The project's open requests, the last updated first, each marked for `me`
 * (`whoOf`): the page filters them, one command lists them.
 * @param {Tracker & { tool: 'gh' | 'glab' }} forge
 * @param {string} me
 * @param {string} project
 * @returns {Promise<{ requests: Request[], unsized: number, command: string }>} `unsized`: those listed without their size and checks; `command`, what listed them, for the page to say.
 */
export async function listRequests(forge, me, project) {
  if (forge.tool === 'gh') {
    const repo = `${forge.host}/${forge.path}`
    // gh lists the newest created first unless the search sorts them.
    const answer = parsed(
      await cli(
        'gh',
        [
          'pr',
          'list',
          '--repo',
          repo,
          '--state',
          'open',
          '--limit',
          String(LIMIT),
          '--search',
          'sort:updated-desc',
          '--json',
          GITHUB_FIELDS,
        ],
        project,
      ),
      'gh cannot list the pull requests',
    )
    const requests = listOf(answer, 'gh cannot list the pull requests').flatMap(
      (pr) => fromGithub(pr, me) ?? [],
    )
    return { requests, unsized: 0, command: listCommandOf(forge) }
  }
  const host = ['--hostname', forge.host]
  const projectPath = `projects/${encodeURIComponent(forge.path)}`
  const query = new URLSearchParams({
    state: 'opened',
    order_by: 'updated_at',
    per_page: String(LIMIT),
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
  const requests = listed.flatMap((mr, i) => fromGitlab(mr, me, details[i]) ?? [])
  // Said on the page: a row with no size nor checks is the forge's silence, not a small change.
  return {
    requests,
    unsized: listed.length - details.filter(Boolean).length,
    command: listCommandOf(forge),
  }
}

/**
 * The project's reviews of a pull or merge request, by its url: the newest
 * of each, the threads' imports (`/tranchant comments`) left out. A folder
 * that cannot be read is skipped.
 * @param {string} project
 * @returns {Promise<Map<string, Known>>}
 */
export async function knownReviews(project) {
  // A request's review lies in its worktree's state: theirs are read beside the checkout's.
  const roots = [project, ...(await worktreesOf(project))].map((one) =>
    path.dirname(reviewDir(one, 'x')),
  )
  const stamped = (
    await Promise.all(
      roots.map(async (root) => {
        /** @type {string[]} */
        let names
        try {
          names = await readdir(root)
        } catch (error) {
          if (errorCode(error) === 'ENOENT') return []
          throw error
        }
        return Promise.all(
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
      }),
    )
  ).flat()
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
  // A clock tick can stamp two reviews alike: the one created last is the newest then.
  const ordered = read
    .flatMap((one) => (one ? [one] : []))
    .toSorted(
      (a, b) =>
        b.at - a.at || text(b.review?.createdAt).localeCompare(text(a.review?.createdAt)),
    )
  for (const one of ordered) {
    const url = httpUrl(one.review?.mr?.url)
    if (!url || known.has(url)) continue
    known.set(url, {
      dir: one.dir,
      status: statusOf(one.review),
      createdAt: text(one.review.createdAt),
      ...(text(one.review.headSha) && { headSha: text(one.review.headSha) }),
    })
  }
  return known
}

/**
 * A project the user reaches on a host, as the home's Projects list shows it.
 * @typedef {object} Project
 * @property {string} key `<host>/<path>`, as lib/projects.mjs names it.
 * @property {'gh' | 'glab'} tool
 * @property {string} host
 * @property {string} path
 * @property {string} web
 * @property {string} [description]
 * @property {string} [pushedAt]
 */

/** A request listed across projects: its project's key and path beside it. @typedef {Request & { project: string, path: string, tool: 'gh' | 'glab', host: string }} Across */

/** One project's path: two parts or more, none a shell, a URL or a folder would read as more. */
const PROJECT_PATH = /^[A-Za-z0-9_.][A-Za-z0-9_.-]*(?:\/[A-Za-z0-9_.][A-Za-z0-9_.-]*)+$/

/** @param {unknown} value */
const projectPath = (value) =>
  typeof value === 'string' &&
  PROJECT_PATH.test(value) &&
  value.split('/').every((part) => part !== '.' && part !== '..')
    ? value
    : undefined

/** The routes that list the user's projects on a host, the most recently active first; archived ones left out. */
const PROJECTS_ROUTE = {
  gh: 'user/repos?affiliation=owner,collaborator,organization_member&sort=pushed&per_page=100',
  glab: 'projects?membership=true&archived=false&order_by=last_activity_at&per_page=100&simple=true',
}

/** What lists the user's projects with `tool` on `host`, as the page says it. @param {'gh' | 'glab'} tool @param {string} host */
export const projectsCommandOf = (tool, host) =>
  `${tool} api --hostname ${host} ${PROJECTS_ROUTE[tool]}`

/**
 * The projects the user reaches on `host` with `tool`, the most recently
 * active first, a page of 100 after another up to PROJECT_PAGES; `partial`
 * when the last of those was full, so more may follow.
 * @param {'gh' | 'glab'} tool
 * @param {string} host
 * @param {string} cwd
 * @returns {Promise<{ projects: Project[], partial: boolean }>}
 */
export async function listProjects(tool, host, cwd) {
  const what = `${tool} cannot list your projects`
  /** @type {Project[]} */
  const projects = []
  for (let page = 1; page <= PROJECT_PAGES; page++) {
    const route = `${PROJECTS_ROUTE[tool]}&page=${page}`
    const answer = listOf(
      parsed(await cli(tool, ['api', '--hostname', host, route], cwd), what),
      what,
    )
    projects.push(
      ...answer.flatMap((/** @type {any} */ one) => projectOf(tool, host, one)),
    )
    if (answer.length < LIMIT) return { projects, partial: false }
  }
  return { projects, partial: true }
}

/**
 * A project of a page of `listProjects`; none when its path or url is not one.
 * @param {'gh' | 'glab'} tool
 * @param {string} host
 * @param {any} one
 * @returns {Project[]}
 */
function projectOf(tool, host, one) {
  const pathOf = projectPath(tool === 'gh' ? one?.full_name : one?.path_with_namespace)
  const web = httpUrl(tool === 'gh' ? one?.html_url : one?.web_url)
  if (!pathOf || !web || (tool === 'gh' && one.archived === true)) return []
  const description = text(one.description).trim()
  const pushedAt = text(tool === 'gh' ? one.pushed_at : one.last_activity_at)
  return [
    {
      key: keyOf(host, pathOf),
      tool,
      host,
      path: pathOf,
      web,
      ...(description && { description }),
      ...(pushedAt && { pushedAt }),
    },
  ]
}

/**
 * The searches of each list across projects, by CLI: Assigned to me asks
 * twice, its review requested, then assigned.
 * @type {Record<'gh' | 'glab', Record<'assigned' | 'mine', { forMe?: 'requested' | 'assigned', query: string }[]>>}
 */
const ACROSS = {
  gh: {
    assigned: [
      // Asked of the user, not of a team of theirs: as the project's own list reads it.
      {
        forMe: 'requested',
        query: 'is:pr is:open archived:false user-review-requested:@me',
      },
      { forMe: 'assigned', query: 'is:pr is:open archived:false assignee:@me' },
    ],
    mine: [{ query: 'is:pr is:open archived:false author:@me' }],
  },
  glab: {
    assigned: [
      { forMe: 'requested', query: 'scope=all&reviewer_username=' },
      { forMe: 'assigned', query: 'scope=assigned_to_me' },
    ],
    mine: [{ query: 'scope=created_by_me' }],
  },
}

/**
 * The route of one search across projects.
 * @param {'gh' | 'glab'} tool
 * @param {string} query
 * @param {string} me
 */
function acrossRoute(tool, query, me) {
  if (tool === 'gh')
    return `search/issues?${new URLSearchParams({
      q: query,
      sort: 'updated',
      order: 'desc',
      per_page: String(LIMIT),
    }).toString()}`
  const scoped = query.endsWith('=') ? `${query}${encodeURIComponent(me)}` : query
  return `merge_requests?${scoped}&state=opened&order_by=updated_at&per_page=${LIMIT}`
}

/** What lists `which` across projects with `tool` on `host`, as the page says it. @param {'gh' | 'glab'} tool @param {string} host @param {'assigned' | 'mine'} which @param {string} me */
export const acrossCommandsOf = (tool, host, which, me) =>
  ACROSS[tool][which].map(
    (one) =>
      `${tool} api --hostname ${host} ${decodeURIComponent(acrossRoute(tool, one.query, me))}`,
  )

/**
 * A pull request as GitHub's search gives it: no branch, size nor checks
 * there; its project from its repository's API url.
 * @param {any} item
 * @param {string} me
 * @param {'requested' | 'assigned' | undefined} forMe What the search asked.
 * @param {string} host
 * @returns {Across | undefined}
 */
function fromGithubSearch(item, me, forMe, host) {
  const url = httpUrl(item?.html_url)
  const repo = projectPath(/\/repos\/(.+)$/.exec(text(item?.repository_url))?.[1])
  if (!url || !repo || !Number.isInteger(item.number) || !text(item.title))
    return undefined
  const author = text(item.user?.login) || 'unknown'
  const assigned = holds(item.assignees, me, 'login')
  return {
    url,
    number: item.number,
    title: text(item.title),
    author,
    source: '',
    target: '',
    createdAt: text(item.created_at),
    updatedAt: text(item.updated_at) || text(item.created_at),
    draft: item.draft === true,
    ...forMeOf(forMe === 'requested', forMe === 'assigned' || assigned),
    mine: author.toLowerCase() === me.toLowerCase(),
    project: keyOf(host, repo),
    path: repo,
    tool: 'gh',
    host,
  }
}

/**
 * The open requests of `which` on every project the user reaches on `host`:
 * Assigned to me, its review requested from them or assigned to them; Mine,
 * the ones they opened. The last updated first, at most 100 a search.
 * `partial` when GitHub's search said it gave up before the end, or a
 * search filled its 100: the list may miss some.
 * @param {'gh' | 'glab'} tool
 * @param {string} host
 * @param {string} me
 * @param {'assigned' | 'mine'} which
 * @param {string} cwd
 * @returns {Promise<{ requests: Across[], partial: boolean }>}
 */
export async function listAcross(tool, host, me, which, cwd) {
  const what = `${tool} cannot list the ${tool === 'gh' ? 'pull' : 'merge'} requests across your projects`
  /** @type {Map<string, Across>} */
  const found = new Map()
  let partial = false
  for (const search of ACROSS[tool][which]) {
    const answer = parsed(
      await cli(
        tool,
        ['api', '--hostname', host, acrossRoute(tool, search.query, me)],
        cwd,
      ),
      what,
    )
    const items = listOf(tool === 'gh' ? answer?.items : answer, what)
    if (answer?.incomplete_results === true || items.length >= LIMIT) partial = true
    for (const item of items) {
      const one =
        tool === 'gh'
          ? fromGithubSearch(item, me, search.forMe, host)
          : fromGitlabAcross(item, me, host)
      // The first search's reading wins: a review requested is said before an assignment.
      if (one && !found.has(one.url)) found.set(one.url, one)
    }
  }
  return {
    requests: [...found.values()].toSorted((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    ),
    partial,
  }
}

/**
 * A merge request of GitLab's list across projects, its project from its
 * full reference (`group/project!7`), else from its url: a GitLab served
 * under a path would put that path in the project's.
 * @param {any} mr
 * @param {string} me
 * @param {string} host
 * @returns {Across | undefined}
 */
function fromGitlabAcross(mr, me, host) {
  const one = fromGitlab(mr, me)
  const repo = projectPath(
    /^(.+)!\d+$/.exec(text(mr?.references?.full))?.[1] ??
      /^https:\/\/[^/]+\/(.+?)\/-\/merge_requests\/\d+$/.exec(one?.url ?? '')?.[1],
  )
  if (!one || !repo) return undefined
  return { ...one, project: keyOf(host, repo), path: repo, tool: 'glab', host }
}
