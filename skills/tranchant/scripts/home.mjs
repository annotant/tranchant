#!/usr/bin/env node
// home.mjs --project <dir> [--standalone]
// Tranchant opened on no review: serves the page as the project's home, the
// app, on a free port of 127.0.0.1. It lists the project's open pull or merge
// requests with the CLI the settings' `postWith` names (or the one the origin
// remote names), once `auth status` says the user is logged in
// (lib/forge.mjs), each marked for the user or theirs; the page opens on
// those checks, who you are, where you are, what it lists. Across projects,
// with each CLI logged in: the projects the user reaches, their favorites
// and the checkouts the app opened in (lib/projects.mjs), and the requests
// assigned to them or theirs; a project's list opens from there. A request's
// panel offers the lenses a review of it runs, every lens that is on or one
// of the project's groups, each with what it should spend from the project's
// past reviews (lib/estimate.mjs). Prints
// `READY <url> home project=<dir>`. A url picked is one the home listed,
// never the page's, and runs in its project's checkout.
// - From a session (`/tranchant`, the hooks read its stdout): one line per
//   pick, `REVIEW <url>` (then `--again` or `--replace`, `--group <name>` or
//   `--no-group`) run as `/tranchant review <url>`, `COMMENTS <url>`
//   as `/tranchant comments <url>`, `OPEN <dir>` as `/tranchant <dir>`.
// - `--standalone` (the `tranchant` command, app.mjs): no session reads it,
//   so a pick goes to the checkout's host, a background Claude Code session
//   it starts once (lib/hosts.mjs), as a file in its inbox; the host's answer
//   on disk says what became of it. A Claude Code with no background
//   sessions gets a terminal running `claude` on that command in the project
//   instead (lib/terminal.mjs). It records where it listens (lib/apps.mjs),
//   and stops after TRANCHANT_IDLE_MS (30 minutes) with no request: an open
//   page asks /api/health every minute. It shows a review its host serves in
//   its own page, `/reviews/<id>/` on `localhost` alone (the home's routes
//   answer on `127.0.0.1` alone, another origin): its shell and bundle are
//   the app's, every request under it forwarded to the review's server
//   (lib/served.mjs), its stream of events included. Its panel says what
//   each host does (/api/home/hosts), and stops one of another Tranchant
//   that an app since gone left there. From npm, it says when npm has a
//   newer release and runs `tranchant update` (/api/home/update). A project with no checkout here is
//   given one there: a folder the user names, or a partial clone in the
//   cache (lib/checkouts.mjs), whose clones no review used for 30 days go
//   when the app opens; only the app changes the checkouts and the cache.
// It serves and writes the user's settings (/api/settings) as a review's
// server does, the same page from the app, and /api/logins and
// /api/account for Settings › Forge. The lenses and groups are counted, not
// changed: adding one starts an agent, which only a review's session runs.
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, openSync, rmSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { promisify } from 'node:util'
import { appFile, appLog, appRecord } from './lib/apps.mjs'
import {
  cacheEntries,
  cancelClone,
  checkFolder,
  cleanCache,
  forgetClone,
  cloneDirOf,
  cloneOf,
  CLONES_DIR,
  isCached,
  markUsed,
  startClone,
  stopClones,
  UNUSED_DAYS,
} from './lib/checkouts.mjs'
import { errorCode } from './lib/errors.mjs'
import { estimateAhead } from './lib/estimate.mjs'
import {
  acrossCommandsOf,
  ForgeRefusal,
  forgeOf,
  knownReviews,
  listAcross,
  listCommandOf,
  listProjects,
  listRequests,
  loginCommandOf,
  loginOf,
  loginsOf,
  projectsCommandOf,
  whoOf,
} from './lib/forge.mjs'
import { LENS_NAME, oneLine } from './lib/format.mjs'
import { readGroups } from './lib/groups.mjs'
import {
  ensureHost,
  liveHosts,
  pickState,
  retireOthers,
  stopHost,
  writePick,
} from './lib/hosts.mjs'
import { findRecipe, readRecipe, RecipeRefusal } from './lib/lens.mjs'
import { CSP, send, shell } from './lib/page.mjs'
import {
  lockRoot,
  PLUGIN_ROOT,
  PLUGIN_VERSION,
  reviewDir,
  SKILL_DIR,
  STATE_ROOT,
} from './lib/project.mjs'
import { compareVersions, latestRelease, packageDir } from './lib/release.mjs'
import {
  forgetCheckout,
  isProjectKey,
  keyOf,
  noteOpened,
  ProjectsRefusal,
  readProjects,
  setCheckout,
  setFavorite,
} from './lib/projects.mjs'
import { REVIEW_ID, reviewIn, servedAt } from './lib/served.mjs'
import { DEFAULTS, loadSettings, saveSettings, SETTINGS_FILE } from './lib/settings.mjs'
import { openTerminal, terminalFor } from './lib/terminal.mjs'
import { describeLenses, lensSet } from './lib/userlens.mjs'
import {
  checkoutRoots,
  cleanWorktrees,
  planWorktree,
  worktreeName,
  worktreesOf,
  WorktreeStop,
} from './lib/worktrees.mjs'

const flag = process.argv.indexOf('--project')
const given = flag === -1 ? undefined : process.argv[flag + 1]
if (!given) {
  console.error('usage: home.mjs --project <dir> [--standalone]')
  process.exit(2)
}
const project = path.resolve(given)
const standalone = process.argv.includes('--standalone')
if (!existsSync(project)) {
  console.log(`HOME_REFUSED ${oneLine(`${project} is not there`)}`)
  process.exit(2)
}
const PAGE = process.env.TRANCHANT_PAGE ?? path.join(SKILL_DIR, 'page', 'dist', 'page.js')
if (!existsSync(PAGE)) {
  console.log(`PAGE_MISSING run \`npm ci && npm run build\` in ${PLUGIN_ROOT}`)
  process.exit(2)
}
/** What /api/health answers: which Tranchant serves the project, for the command that opens it and the page that outlives it. */
const HEALTH = { ok: true, home: project, version: PLUGIN_VERSION, root: PLUGIN_ROOT }
const CHUNKS = path.join(path.dirname(PAGE), 'chunks')
const CHUNK = /^\/chunks\/([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)\.js$/
const port = Number(process.env.TRANCHANT_PORT ?? 0)
const MAX_BODY = 100_000
/** A url printed for the hooks: one word, never a line break. */
const URL_WORD = /^https:\/\/[^\s]+$/
/** How long a pick handed to a session or a terminal holds its request; a host's holds it until answered. */
const PICK_MS = 30_000
/** Longer than any folder's path: a longer one is no path. */
const MAX_FOLDER = 4096
/** With no session to end it, the standalone app ends when no page has asked anything for this long. */
const IDLE_MS = Number(process.env.TRANCHANT_IDLE_MS ?? 30 * 60_000)

/** The settings' routes, which run gh or glab or write the file: the page's requests alone carry `x-tranchant`. */
const ASKED_BY_PAGE = new Set(['/api/settings', '/api/logins', '/api/account'])

/** The server's own origins, once it listens: the page's requests carry one of them. */
const origins = new Set()

/**
 * By url, what the home listed since it started, whether it was among the
 * user's own, its project's key, its number, and its head, its changed files
 * (a whole count only) and its target branch when the forge gave them: a
 * pick names one of them.
 * @type {Map<string, { mine: boolean, key: string, number: number, head?: string, files?: number, target?: string }>}
 */
const listed = new Map()
/** By url, when it was picked. @type {Map<string, number>} */
const picked = new Map()
/** By `<tool> <host>`, the user's login: asked once, it does not change while the app runs. @type {Map<string, string>} */
const loginNames = new Map()
let lastAsked = Date.now()
/** The port the app listens on, once it does. */
let listening = 0
/** The streams of events open through the app: a page that only listens keeps it running. */
let streams = 0
/**
 * By id, the folders of the reviews the app knows: those its lists found
 * and those a host named, in a pick's answer or in its state. A url names
 * one of them, never a path.
 * @type {Map<string, string>}
 */
const shown = new Map()

/**
 * Keeps `dir` as a review the app knows, when it is a review's folder of
 * the state: its id, or none.
 * @param {string} folder
 */
function rememberReview(folder) {
  // Resolved first: `<state>/../reviews/<id>` would pass for a folder of the state.
  const dir = path.resolve(folder)
  const id = path.basename(dir)
  const reviewsDir = path.dirname(dir)
  if (
    !REVIEW_ID.test(id) ||
    path.basename(reviewsDir) !== 'reviews' ||
    path.dirname(path.dirname(reviewsDir)) !== path.resolve(STATE_ROOT)
  )
    return undefined
  shown.set(id, dir)
  return id
}

/** Where the app's page shows review `id`: on localhost, another origin than the home's. @param {string} id */
const reviewUrl = (id) => `http://localhost:${listening}/reviews/${id}/`

/**
 * The user's login with `tool` on `host`, asked once.
 * @param {'gh' | 'glab'} tool
 * @param {string} host
 */
async function loginName(tool, host) {
  const key = `${tool} ${host}`
  const known = loginNames.get(key)
  if (known) return known
  const name = await whoOf(tool, host, project)
  loginNames.set(key, name)
  return name
}

/** A request the client got wrong: its status and words, never an exception's. */
class ClientError extends Error {
  /** @param {number} status @param {string} words */
  constructor(status, words) {
    super(words)
    this.status = status
  }
}

/** @param {http.IncomingMessage} req */
async function readJson(req) {
  if (Number(req.headers['content-length']) > MAX_BODY)
    throw new ClientError(413, 'body too large')
  req.setEncoding('utf8')
  let raw = ''
  for await (const chunk of req) {
    raw += chunk
    if (raw.length > MAX_BODY) throw new ClientError(413, 'body too large')
  }
  try {
    return raw ? JSON.parse(raw) : {}
  } catch {
    throw new ClientError(400, 'invalid JSON')
  }
}

/** How long the opening waits on a CLI the project does not list with: it only says who you are there. */
const ASIDE_MS = Number(process.env.TRANCHANT_ASIDE_MS ?? 5000)

/** What a CLI given up on says: a list across projects says it too. @param {string} tool */
const lateWords = (tool) => `${tool} did not answer within ${ASIDE_MS / 1000} seconds`

/** The other CLI, and the public host it lists by default. */
const OTHER = /** @type {const} */ ({
  gh: { tool: 'glab', host: 'gitlab.com' },
  glab: { tool: 'gh', host: 'github.com' },
})

/**
 * Whether the user is logged in to `tool` on `host`, and as whom when
 * `named`; `command` logs in, again when already logged in (a list refused
 * for a scope).
 * @param {'gh' | 'glab'} tool
 * @param {string} host
 * @param {boolean} named
 */
async function loginAs(tool, host, named) {
  const login = await loginOf(tool, host, project)
  if (!login.ok) return { tool, host, ...login }
  const command = loginCommandOf(tool, host)
  if (!named) return { tool, host, ok: true, ...(command && { command }) }
  const who = await loginName(tool, host).catch((error) => {
    // The project's CLI says it again on the list's answer; the other's goes without.
    console.error(`tranchant home: ${oneLine(String(error))}`)
    return undefined
  })
  return { tool, host, ok: true, ...(command && { command }), ...(who && { who }) }
}

/**
 * `loginAs` for a CLI the list does not need, given up past ASIDE_MS: a
 * forge out of reach must not hold the opening.
 * @param {'gh' | 'glab'} tool
 * @param {string} host
 * @param {boolean} named
 */
function loginAside(tool, host, named) {
  /** @type {NodeJS.Timeout | undefined} */
  let timer
  const late = new Promise((resolve) => {
    timer = setTimeout(
      () =>
        resolve({
          tool,
          host,
          ok: false,
          ran: false,
          said: lateWords(tool),
        }),
      ASIDE_MS,
    )
  })
  return Promise.race([loginAs(tool, host, named), late]).finally(() =>
    clearTimeout(timer),
  )
}

/**
 * The project's forge, or why there is none, and the user's logins: the
 * project's CLI first, on its host, then the other on its public host; both
 * public hosts with no forge.
 */
async function homeOf() {
  const { values, problem } = await loadSettings()
  const base = {
    project,
    name: path.basename(project),
    postWith: values.postWith,
    version: PLUGIN_VERSION,
    root: PLUGIN_ROOT,
    standalone,
    ...(standalone && { terminal: terminalSaid(values.terminal) }),
    ...(problem && { settingsProblem: problem }),
  }
  let forge
  let reason
  try {
    forge = await forgeOf(project, values.postWith)
  } catch (error) {
    if (!(error instanceof ForgeRefusal)) throw error
    reason = error.message
  }
  const [logins, store] = await Promise.all([
    Promise.all(
      forge
        ? [
            loginAs(forge.tool, forge.host, true),
            loginAside(OTHER[forge.tool].tool, OTHER[forge.tool].host, false),
          ]
        : [OTHER.glab, OTHER.gh].map((one) => loginAside(one.tool, one.host, true)),
    ),
    readProjects(),
  ])
  return {
    ...base,
    ...(forge && {
      forge: {
        key: keyOf(forge.host, forge.path),
        tool: forge.tool,
        host: forge.host,
        path: forge.path,
        web: forge.web,
        lists: listCommandOf(forge),
      },
    }),
    ...(reason && { reason }),
    logins,
    favorites: store.favorites,
    ...(store.problem && { projectsProblem: store.problem }),
  }
}

/** The project's forge, or none when the folder names none. @param {'auto' | 'glab' | 'gh'} postWith @param {string} [dir] */
async function forgeOrNone(postWith, dir = project) {
  try {
    return await forgeOf(dir, postWith)
  } catch (error) {
    if (!(error instanceof ForgeRefusal)) throw error
    return undefined
  }
}

/**
 * The CLIs the user is logged in to, each on its host, as the opening checks
 * them: the project's on its host and the other on its public host, or both
 * public hosts with no project. One not logged in is left out, as the
 * opening leaves it; one slow to answer too, said in `late`.
 */
async function reachable() {
  const { values } = await loadSettings()
  const forge = await forgeOrNone(values.postWith)
  const pairs = forge
    ? [{ tool: forge.tool, host: forge.host }, OTHER[forge.tool]]
    : [OTHER.glab, OTHER.gh]
  const logins = await Promise.all(
    pairs.map((one) => loginAside(one.tool, one.host, false)),
  )
  return {
    pairs: pairs.filter((_one, i) => logins[i]?.ok),
    late: logins.flatMap((one) =>
      !one.ok && one.said === lateWords(one.tool)
        ? [{ tool: one.tool, host: one.host, said: one.said }]
        : [],
    ),
  }
}

/** @typedef {{ dir: string } | { why: string }} Checkout */

/**
 * Where a pick of each project's request runs, or why nowhere: the folder's
 * own project in its folder; with no session (the app), another in the
 * checkout a home last listed it from, while its origin still names it. A
 * session runs a pick in its own folder only. Each project asked once.
 */
async function checkoutFinder() {
  const { values } = await loadSettings()
  const here = await forgeOrNone(values.postWith)
  const hereKey = here && keyOf(here.host, here.path)
  const store = standalone ? await readProjects() : undefined
  /** @param {string} key @returns {Promise<Checkout>} */
  const find = async (key) => {
    if (key === hereKey) return { dir: project }
    if (!store)
      return {
        why: `this session runs in ${project}: run tranchant in a checkout of ${key} to review it`,
      }
    const dir = store.checkouts[key]
    if (!dir) return { why: `no checkout of ${key} on this machine yet` }
    if (!existsSync(dir)) return { why: `${dir}, its checkout, is gone` }
    let there
    try {
      there = await forgeOf(dir, values.postWith)
    } catch (error) {
      if (!(error instanceof ForgeRefusal)) throw error
      return { why: `${dir}, its checkout, names no project now: ${error.message}` }
    }
    return keyOf(there.host, there.path) === key
      ? { dir }
      : { why: `${dir}, its checkout, is not one of ${key} now` }
  }
  /** @type {Map<string, Promise<Checkout>>} */
  const asked = new Map()
  return (/** @type {string} */ key) => {
    const known = asked.get(key)
    if (known) return known
    const one = find(key)
    asked.set(key, one)
    return one
  }
}

/** The project's reviews, or none when its folder cannot be read: the list stands without them. @param {Checkout} checkout */
async function reviewsIn(checkout) {
  if (!('dir' in checkout)) return new Map()
  return knownReviews(checkout.dir).then(
    (known) => {
      for (const one of known.values()) rememberReview(one.dir)
      return known
    },
    (error) => {
      console.error(`tranchant home: reviews unreadable: ${oneLine(String(error))}`)
      return /** @type {Map<string, import('./lib/forge.mjs').Known>} */ (new Map())
    },
  )
}

/** `one` with its review, when the project has one. @template {{ url: string }} T @param {T} one @param {Map<string, import('./lib/forge.mjs').Known>} known */
function withReview(one, known) {
  const review = known.get(one.url)
  return {
    ...one,
    ...(review && {
      review: {
        status: review.status,
        createdAt: review.createdAt,
        ...(review.headSha && { headSha: review.headSha }),
      },
    }),
  }
}

/**
 * What a pick of a listed request needs of it.
 * @param {import('./lib/forge.mjs').Request} one
 * @param {string} key
 */
const seenOf = (one, key) => ({
  mine: one.mine,
  key,
  number: one.number,
  ...(one.head && { head: one.head }),
  ...(one.files !== undefined && !one.moreFiles && { files: one.files }),
  ...(one.target && { target: one.target }),
})

/**
 * Each logged-in CLI's answer to `work`, or its refusal in its words: one
 * forge out of reach leaves the other's list standing.
 * @template T
 * @param {{ tool: 'gh' | 'glab', host: string }[]} pairs
 * @param {(tool: 'gh' | 'glab', host: string) => Promise<T>} work
 */
function eachForge(pairs, work) {
  return Promise.all(
    pairs.map((one) =>
      work(one.tool, one.host).then(
        (answer) => ({ ...one, answer }),
        (error) => {
          if (!(error instanceof ForgeRefusal)) throw error
          return { ...one, error: error.message }
        },
      ),
    ),
  )
}

/**
 * A list across the logged-in CLIs: refused (409) with none, else each
 * one's answer and the refusals, the slow ones included; refused (502) when
 * every one refused.
 * @template T
 * @param {http.ServerResponse} res
 * @param {(tool: 'gh' | 'glab', host: string) => Promise<T>} work
 */
async function acrossForges(res, work) {
  const { pairs, late } = await reachable()
  if (!pairs.length) {
    send(res, 409, {
      error: late.map((one) => one.said).join(' · ') || 'not logged in to any forge',
    })
    return undefined
  }
  const lists = await eachForge(pairs, work)
  const refused = [
    ...lists.flatMap((one) =>
      'error' in one ? [{ tool: one.tool, host: one.host, said: one.error }] : [],
    ),
    ...late,
  ]
  const answered = lists.flatMap((one) => ('answer' in one ? [one] : []))
  if (!answered.length) {
    send(res, 502, { error: refused.map((one) => one.said).join(' · '), refused })
    return undefined
  }
  return { pairs, answered, refused }
}

/**
 * The projects the user reaches with each CLI logged in, the most recently
 * active first whatever their host, each with the checkout a home last
 * listed it from; the favorites beside them. `partial` when a host has more
 * than listProjects asks.
 * @param {http.ServerResponse} res
 */
async function projectsOf(res) {
  const [found, store] = await Promise.all([
    acrossForges(res, (tool, host) => listProjects(tool, host, project)),
    readProjects(),
  ])
  if (!found) return undefined
  return send(res, 200, {
    listedAt: new Date().toISOString(),
    commands: found.answered.map((one) => projectsCommandOf(one.tool, one.host)),
    hosts: found.pairs,
    favorites: store.favorites,
    ...(store.last && { last: store.last }),
    partial: found.answered.some((one) => one.answer.partial),
    projects: found.answered
      .flatMap((one) => one.answer.projects)
      .toSorted((a, b) => (b.pushedAt ?? '').localeCompare(a.pushedAt ?? ''))
      .map((one) => {
        const checkout = store.checkouts[one.key]
        return { ...one, ...(checkout && { checkout }) }
      }),
    refused: found.refused,
  })
}

/**
 * The open requests assigned to the user, or theirs, on every project each
 * CLI logged in reaches, the last updated first; each with its review when
 * its project's checkout has one. `partial` when a list may miss some.
 * @param {http.ServerResponse} res
 * @param {string | null} which
 */
async function acrossOf(res, which) {
  if (which !== 'assigned' && which !== 'mine')
    return send(res, 400, { error: 'which: assigned or mine' })
  const found = await acrossForges(res, async (tool, host) => {
    const me = await loginName(tool, host)
    return { me, ...(await listAcross(tool, host, me, which, project)) }
  })
  if (!found) return undefined
  const requests = found.answered
    .flatMap((one) => one.answer.requests)
    .filter((one) => URL_WORD.test(one.url))
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const checkoutOf = await checkoutFinder()
  /** @type {Map<string, Map<string, import('./lib/forge.mjs').Known>>} */
  const reviews = new Map()
  // One project at a time: each recorded checkout runs git.
  for (const key of new Set(requests.map((one) => one.project)))
    reviews.set(key, await reviewsIn(await checkoutOf(key)))
  for (const one of requests) listed.set(one.url, seenOf(one, one.project))
  return send(res, 200, {
    which,
    listedAt: new Date().toISOString(),
    commands: found.answered.flatMap((one) =>
      acrossCommandsOf(one.tool, one.host, which, one.answer.me),
    ),
    partial: found.answered.some((one) => one.answer.partial),
    requests: requests.map((one) =>
      withReview(one, reviews.get(one.project) ?? new Map()),
    ),
    refused: found.refused,
  })
}

/**
 * The forge of `key`, a project of a host the user is logged in to: the CLI
 * logged in there lists it, with no checkout of it needed.
 * @param {string} key
 * @returns {Promise<(import('./lib/tracker.mjs').Tracker & { tool: 'gh' | 'glab' }) | { error: string }>}
 */
async function forgeOfKey(key) {
  const host = key.slice(0, key.indexOf('/'))
  const { pairs, late } = await reachable()
  const pair = pairs.find((one) => one.host === host)
  if (!pair)
    return {
      error: late.find((one) => one.host === host)?.said ?? `not logged in to ${host}`,
    }
  const projectPath = key.slice(host.length + 1)
  return {
    kind: pair.tool === 'gh' ? 'github' : 'gitlab',
    tool: pair.tool,
    host,
    path: projectPath,
    web: `https://${host}/${projectPath}`,
    prefix: '',
  }
}

/**
 * A project's open requests, each with its review when its checkout has
 * one: the folder's project, or `key`, one the user reaches.
 * @param {http.ServerResponse} res
 * @param {string | null} key
 */
async function requestsOf(res, key) {
  const { values } = await loadSettings()
  let forge
  try {
    forge = await forgeOf(project, values.postWith)
  } catch (error) {
    if (!(error instanceof ForgeRefusal)) throw error
    if (!key) return send(res, 409, { error: error.message })
  }
  if (key && !(forge && keyOf(forge.host, forge.path) === key)) {
    if (!isProjectKey(key)) return send(res, 400, { error: 'project: <host>/<path>' })
    const other = await forgeOfKey(key)
    if ('error' in other) return send(res, 409, other)
    forge = other
  } else if (!forge) return send(res, 409, { error: 'no project here' })
  const listedKey = keyOf(forge.host, forge.path)
  const login = await loginOf(forge.tool, forge.host, project)
  if (!login.ok) return send(res, 409, { error: login.said, login })
  let requests
  let unsized
  let command
  try {
    const me = await loginName(forge.tool, forge.host)
    ;({ requests, unsized, command } = await listRequests(forge, me, project))
  } catch (error) {
    if (!(error instanceof ForgeRefusal)) throw error
    return send(res, 502, { error: error.message })
  }
  const checkout = await (await checkoutFinder())(listedKey)
  const known = await reviewsIn(checkout)
  const here = 'dir' in checkout && checkout.dir === project
  let projectsProblem
  try {
    await noteOpened(listedKey, here ? project : undefined)
  } catch (error) {
    if (!(error instanceof ProjectsRefusal)) throw error
    // The list stands without it: the page says why it is not remembered.
    projectsProblem = error.message
  }
  for (const one of requests)
    if (URL_WORD.test(one.url)) listed.set(one.url, seenOf(one, listedKey))
  return send(res, 200, {
    tool: forge.tool,
    project: listedKey,
    path: forge.path,
    host: forge.host,
    web: forge.web,
    ...('dir' in checkout ? { checkout: checkout.dir } : { noCheckout: checkout.why }),
    ...('dir' in checkout && isCached(checkout.dir) && { cached: true }),
    // The app may give it one: a folder, or a clone in the cache.
    ...(!('dir' in checkout) &&
      standalone && {
        cache: cloneDirOf(listedKey),
        ...(cloneOf(listedKey) && { clone: cloneOf(listedKey) }),
      }),
    ...(projectsProblem && { projectsProblem }),
    command,
    listedAt: new Date().toISOString(),
    unsized,
    requests: requests
      .filter((one) => URL_WORD.test(one.url))
      .map((one) => withReview(one, known)),
  })
}

/** The names of the lenses of a set that run. @param {{ name: string, runs: boolean }[]} set */
const running = (set) => set.flatMap((one) => (one.runs ? [one.name] : []))

/**
 * Whether `name` is one of the groups of the project at `dir`, a word the
 * command line cannot read as a flag of its own; `problem` when its groups
 * cannot be read.
 * @param {string} dir
 * @param {unknown} name
 * @returns {Promise<{ ok: boolean, problem?: string }>}
 */
async function isGroupOf(dir, name) {
  if (typeof name !== 'string' || !LENS_NAME.test(name) || name.startsWith('-'))
    return { ok: false }
  const { groups, problem } = await readGroups(dir)
  if (problem) return { ok: false, problem }
  return { ok: groups.groups.some((one) => one.name === name) }
}

/**
 * Where the review reads the project's recipe, as prepare.mjs reads it at
 * its base: the request's target as fetched here, else the checkout's head,
 * said, for the lenses shown may then differ.
 * @param {string} dir
 * @param {string | undefined} target
 * @param {string[]} problems
 */
async function recipeBase(dir, target, problems) {
  if (!target || !BRANCH.test(target)) return 'HEAD'
  const base = `origin/${target}`
  const found = await promisify(execFile)(
    'git',
    ['-C', dir, 'rev-parse', '--verify', '--quiet', `${base}^{commit}`],
    { timeout: 10_000 },
  ).then(
    () => true,
    () => false,
  )
  if (found) return base
  problems.push(
    `${base} is not fetched here: the lenses are read at this checkout’s HEAD, and the review may read others`,
  )
  return 'HEAD'
}

/** A target branch read as a ref: nothing git would take for an option. */
const BRANCH = /^\w[\w./-]{0,250}$/

/**
 * The lenses a review of a listed request can run, as its panel offers them:
 * every lens that is on, and each of the project's groups, its lenses and,
 * with `runProcesses` on, its process's stages, which run in their place;
 * each with what it should spend, from the project's past reviews (null:
 * none tells), and the group a review runs with no choice (`default`).
 * `problems`: a recipe or groups file that cannot be read; prepare.mjs then
 * refuses the review (a recipe) or runs every lens that is on (groups).
 * @param {http.ServerResponse} res
 * @param {string | null} url
 */
async function lensesOf(res, url) {
  const seen = url ? listed.get(url) : undefined
  if (!url || !seen) return send(res, 400, { error: 'url: a request the home listed' })
  const checkout = await (await checkoutFinder())(seen.key)
  if (!('dir' in checkout)) return send(res, 409, { error: checkout.why })
  const { dir } = checkout
  const { values, problem } = await loadSettings()
  /** @type {string[]} */
  const problems = problem ? [`settings: ${problem}`] : []
  const ref = await findRecipe({
    project: dir,
    base: await recipeBase(dir, seen.target, problems),
    settings: values.recipe,
  })
  const recipe = await readRecipe(ref).then(
    (read) => read.lenses,
    (error) => {
      if (!(error instanceof RecipeRefusal)) throw error
      problems.push(`recipe ${ref.file}: ${error.message}: the review is refused`)
      return []
    },
  )
  const inForce = {
    project: dir,
    recipe,
    disabled: new Set(values.disabledLenses),
    models: values.lensModels,
  }
  const every = running(await lensSet(inForce))
  const read = await readGroups(dir)
  if (read.problem) problems.push(`groups: ${read.problem}`)
  const groups = await Promise.all(
    read.groups.groups.map(async (group) => {
      const stages =
        group.process && values.runProcesses
          ? (group.process.steps ?? [])
              .filter((step) => step.kind === 'stage')
              .map((step) => step.shown ?? step.name)
          : undefined
      return {
        name: group.name,
        scope: group.scope,
        lenses: running(await lensSet({ ...inForce, members: group.lenses })),
        ...(stages && { stages }),
      }
    }),
  )
  const estimates = await estimateAhead(
    await checkoutRoots(dir),
    [
      { key: '', lenses: every },
      ...groups.map((group) => ({
        key: `group:${group.name}`,
        lenses: group.lenses,
        ...(group.stages && { process: group.name }),
      })),
    ],
    seen.files,
  )
  return send(res, 200, {
    default: read.groups.default ?? null,
    every: { lenses: every, estimate: estimates[''] ?? null },
    groups: groups.map((group) => ({
      ...group,
      estimate: estimates[`group:${group.name}`] ?? null,
    })),
    ...(seen.files !== undefined && { files: seen.files }),
    ...(problems.length && { problems }),
  })
}

/**
 * Stars or unstars a project.
 * @param {http.ServerResponse} res
 * @param {any} input
 */
async function favorite(res, input) {
  const key = typeof input?.key === 'string' ? input.key.toLowerCase() : undefined
  if (!isProjectKey(key) || typeof input?.on !== 'boolean')
    return send(res, 400, { error: 'key: <host>/<path>, on: true or false' })
  try {
    const { favorites } = await setFavorite(key, input.on)
    return send(res, 200, { favorites })
  } catch (error) {
    if (!(error instanceof ProjectsRefusal)) throw error
    return send(res, 409, { error: error.message })
  }
}

/**
 * The terminal a pick would open, by its name, or why none would: what
 * the page says before one is picked.
 * @param {string | null} setting
 * @returns {{ name: string } | { none: string }}
 */
function terminalSaid(setting) {
  const found = terminalFor(project, '', { setting })
  return 'none' in found ? { none: found.none } : { name: found.launch.name }
}

/** `words` as a sentence the page shows. @param {string} words */
const sentence = (words) => `${words.charAt(0).toUpperCase()}${words.slice(1)}.`

/**
 * Hands a pick on: to the session that reads this server's lines, or with no
 * session, to the checkout's host, else to a terminal running `claude` on the
 * same command; the command said either way, to paste by hand when no
 * terminal opens.
 * @param {http.ServerResponse} res
 * @param {string} url
 * @param {'review' | 'comments' | 'open'} started
 * @param {string} line `REVIEW <url>`, `COMMENTS <url>` or `OPEN <dir>`
 * @param {string} prompt The command the line stands for in a session.
 * @param {string} dir The checkout it runs in: the session's own when there is one.
 */
async function handOn(res, url, started, line, prompt, dir) {
  if (!standalone) {
    picked.set(url, Date.now())
    console.log(line)
    return send(res, 202, { started, via: 'session', command: prompt })
  }
  const host = await ensureHost(dir)
  if ('untrusted' in host)
    return send(res, 409, {
      error: `Claude Code has not been trusted in ${dir} yet, so the review cannot run there in the background: ${host.untrusted}`,
      trust: dir,
    })
  if ('refused' in host) return send(res, 409, { error: sentence(host.refused) })
  if ('failed' in host)
    return send(res, 502, {
      error: `The background session that runs the reviews did not start: ${host.failed}`,
      command: prompt,
    })
  if ('host' in host) {
    const written = await writePick(dir, { url, line, token: host.host.token })
    if ('held' in written)
      return send(res, 409, {
        error: 'already starting: it opens here',
      })
    return send(res, 202, {
      started,
      via: 'host',
      pick: written.pick.id,
      command: prompt,
    })
  }
  const { values } = await loadSettings()
  // The app's own plugin there too, whatever Claude Code installed.
  const opened = await openTerminal(
    dir,
    { run: prompt, plugin: PLUGIN_ROOT },
    values.terminal,
  )
  if (!opened.ok)
    return send(res, 502, {
      error: opened.said,
      command: opened.line,
      settings: SETTINGS_FILE,
    })
  picked.set(url, Date.now())
  return send(res, 202, {
    started,
    via: 'terminal',
    terminal: opened.terminal,
    command: opened.line,
  })
}

/**
 * A pick: a review of `url`, its existing review opened, or its threads
 * brought in.
 * @param {http.ServerResponse} res
 * @param {any} input
 */
async function pick(res, input) {
  const url = typeof input?.url === 'string' ? input.url : ''
  const action = input?.action
  const seen = listed.get(url)
  if (!seen || !URL_WORD.test(url))
    return send(res, 400, { error: 'pick a request the home listed' })
  const at = picked.get(url)
  if (at !== undefined && Date.now() - at < PICK_MS)
    return send(res, 409, { error: 'already starting: its page opens in a new tab' })
  if (!['review', 'comments', 'open'].includes(action))
    return send(res, 400, { error: 'action: review, open or comments' })
  if (action === 'comments' && !seen.mine)
    return send(res, 400, { error: 'only your own request brings its threads in' })
  const checkout = await (await checkoutFinder())(seen.key)
  if (!('dir' in checkout)) return send(res, 409, { error: checkout.why })
  const { dir } = checkout
  await markUsed(dir).catch((error) =>
    console.error(`tranchant home: ${oneLine(String(error))}`),
  )
  if (action === 'review') {
    const group = input?.group
    const known =
      group === undefined || group === null ? { ok: true } : await isGroupOf(dir, group)
    if (known.problem) return send(res, 409, { error: `groups: ${known.problem}` })
    if (!known.ok)
      return send(res, 400, {
        error: 'group: one of the project’s groups, or null for every lens that is on',
      })
    const once = `${
      input?.again === true ? ' --again' : input?.replace === true ? ' --replace' : ''
    }${
      typeof group === 'string'
        ? ` --group ${group}`
        : group === null
          ? ' --no-group'
          : ''
    }`
    // Said here before the pick is handed on, with the head the list gave: prepare.mjs reads it again and decides.
    try {
      await planWorktree({
        checkout: dir,
        name: worktreeName(seen.key.slice(seen.key.indexOf('/') + 1), seen.number),
        url,
        ...(seen.head && { headSha: seen.head }),
        again: input?.again === true,
        replace: input?.replace === true,
      })
    } catch (error) {
      if (!(error instanceof WorktreeStop)) throw error
      return send(res, 409, {
        error: error.message,
        stop: {
          kind: error.kind,
          worktree: error.worktree,
          ...(error.review && { review: error.review }),
          ...(error.headSha && { headSha: error.headSha }),
          ...(error.command && { command: error.command }),
        },
      })
    }
    return handOn(
      res,
      url,
      'review',
      `REVIEW ${url}${once}`,
      `/tranchant review ${url}${once}`,
      dir,
    )
  }
  if (action === 'comments')
    return handOn(
      res,
      url,
      'comments',
      `COMMENTS ${url}`,
      `/tranchant comments ${url}`,
      dir,
    )
  // The review a stop named (a head held, a worktree taken): that one, not the newest.
  const named =
    typeof input?.review === 'string' ? await reviewOf(dir, url, input.review) : undefined
  if (input?.review !== undefined && !named)
    return send(res, 404, { error: 'that review is not one of this request here' })
  const known = named ?? (await knownReviews(dir)).get(url)?.dir
  if (!known) return send(res, 404, { error: 'no review of it yet' })
  return handOn(res, url, 'open', `OPEN ${known}`, `/tranchant ${known}`, dir)
}

/**
 * What became of pick `id` of `url`, handed to its checkout's host: its
 * answer, the host's refusal, or still waiting.
 * @param {http.ServerResponse} res
 * @param {string | null} url
 * @param {string | null} id
 */
async function pickOf(res, url, id) {
  const seen = url ? listed.get(url) : undefined
  if (!seen || !id)
    return send(res, 400, { error: 'url: a request the home listed, id: its pick' })
  const checkout = await (await checkoutFinder())(seen.key)
  if (!('dir' in checkout)) return send(res, 409, { error: checkout.why })
  const state = await pickState(checkout.dir, id)
  if (!state) return send(res, 404, { error: 'no such pick' })
  if (!('served' in state)) return send(res, 200, state)
  // Where it opens is the app's to say: never a url the answer's file carries.
  const served = rememberReview(state.review)
  return send(res, 200, {
    served: true,
    review: state.review,
    said: state.said,
    ...(served && { open: reviewUrl(served) }),
  })
}

/** @type {Promise<import('./lib/hosts.mjs').LiveHost[]> | undefined} */
let listing

/**
 * What each host does, for the panel: its session's state and what it waits
 * on, its agents at work and waiting, the reviews it serves, each where this
 * page shows it, and how it stands to the app. A host of another Tranchant
 * left by an app that is gone is stopped here once free: the next pick
 * starts one on this app's.
 * @param {http.ServerResponse} res
 */
async function hostsOf(res) {
  if (!standalone) return send(res, 200, { version: PLUGIN_VERSION, hosts: [] })
  // Each listing runs `claude agents`: the pages that ask at once share one.
  listing ??= liveHosts()
    .then(async (hosts) => {
      const stopped = await retireOthers(hosts)
      for (const checkout of stopped)
        console.error(
          `tranchant home: the host of ${checkout} ran another version: stopped`,
        )
      return hosts.filter((one) => !stopped.includes(one.checkout))
    })
    .finally(() => {
      listing = undefined
    })
  const hosts = await listing
  return send(res, 200, {
    version: PLUGIN_VERSION,
    hosts: hosts.map(({ activity, orphan: _orphan, ...host }) => ({
      ...host,
      name: path.basename(host.checkout),
      status: activity?.status ?? 'idle',
      ...(activity?.waitingFor && { waitingFor: activity.waitingFor }),
      agents: activity?.agents ?? 0,
      queued: activity?.queued ?? 0,
      reviews: (activity?.reviews ?? []).flatMap((one) => {
        const id = rememberReview(one.dir)
        return id
          ? [
              {
                id,
                title: one.title,
                running: one.running,
                queued: one.queued,
                open: reviewUrl(id),
              },
            ]
          : []
      }),
    })),
  })
}

/** The update the page asked for: running, or how it failed. @type {{ running: boolean, failed?: string }} */
const updating = { running: false }

/** What `tranchant update` wrote: no terminal shows it when the page starts it. */
const updateLog = () => path.join(path.dirname(appLog(project)), 'update.log')

/**
 * Whether npm has a newer release than this app, for the page's Update:
 * only for the app from npm, which `tranchant update` can replace.
 * @param {http.ServerResponse} res
 */
async function updateOf(res) {
  const base = { version: PLUGIN_VERSION, updating: updating.running }
  if (!standalone || !packageDir()) return send(res, 200, base)
  const latest = await latestRelease()
  return send(res, 200, {
    ...base,
    ...(latest && compareVersions(PLUGIN_VERSION, latest) < 0 && { latest }),
    ...(updating.failed && { failed: updating.failed }),
  })
}

/**
 * Update: `tranchant update`, started here with no terminal. It ends this
 * app once the new one took its port, and the page finds it there.
 * @param {http.ServerResponse} res
 */
function startUpdate(res) {
  if (!standalone) return send(res, 409, { error: SESSION_ONLY })
  if (!packageDir())
    return send(res, 409, {
      error: `this app runs from ${PLUGIN_ROOT}, not from npm: update that folder`,
    })
  if (updating.running) return send(res, 409, { error: 'already updating' })
  const log = updateLog()
  mkdirSync(path.dirname(log), { recursive: true })
  const out = openSync(log, 'w')
  // Detached: the handover stops this app, and the update goes on to the plugin.
  const child = spawn(
    process.execPath,
    [path.join(SKILL_DIR, 'scripts', 'app.mjs'), 'update'],
    { detached: true, stdio: ['ignore', out, out] },
  )
  updating.running = true
  delete updating.failed
  const ended = (/** @type {string} */ failed) => {
    updating.running = false
    if (failed) updating.failed = failed
  }
  child.on('error', (error) => ended(`tranchant update did not run: ${error.message}`))
  child.on('exit', (code) =>
    ended(code === 0 ? '' : `tranchant update exited ${code}: see ${log}`),
  )
  child.unref()
  return send(res, 202, { updating: true })
}

/** The live host of the checkout a body names, or none. @param {any} input */
async function hostIn(input) {
  const checkout = typeof input?.checkout === 'string' ? input.checkout : ''
  return (await liveHosts()).find((one) => one.checkout === checkout)
}

/**
 * Open its session: a terminal running `claude attach` on the host of a
 * checkout, where it waits for the user.
 * @param {http.ServerResponse} res
 * @param {any} input
 */
async function attach(res, input) {
  if (!standalone) return send(res, 409, { error: SESSION_ONLY })
  const host = await hostIn(input)
  if (!host) return send(res, 404, { error: 'no background session runs there now' })
  const { values } = await loadSettings()
  const opened = await openTerminal(host.checkout, { attach: host.id }, values.terminal)
  if (!opened.ok)
    return send(res, 502, {
      error: opened.said,
      command: opened.line,
      settings: SETTINGS_FILE,
    })
  return send(res, 200, { terminal: opened.terminal, command: opened.line })
}

/**
 * Start the host again: stopped now, so the next pick starts one on the
 * app's version; refused while an agent of it runs or waits.
 * @param {http.ServerResponse} res
 * @param {any} input
 */
async function restart(res, input) {
  if (!standalone) return send(res, 409, { error: SESSION_ONLY })
  const host = await hostIn(input)
  if (!host) return send(res, 404, { error: 'no background session runs there now' })
  const done = await stopHost(host.checkout)
  if ('busy' in done) return send(res, 409, { error: done.busy })
  return send(res, 200, { stopped: true })
}

/**
 * The page's bundle, or one of its chunks.
 * @param {http.ServerResponse} res
 * @param {string | undefined} chunk
 */
async function sendBundle(res, chunk) {
  let source
  try {
    source = await readFile(chunk ? path.join(CHUNKS, `${chunk}.js`) : PAGE, 'utf8')
  } catch (error) {
    if (!chunk || errorCode(error) !== 'ENOENT') throw error
    return send(res, 404, { error: 'not found' })
  }
  res.writeHead(200, {
    'content-type': 'text/javascript; charset=utf-8',
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-store',
  })
  return res.end(source)
}

/** What a request carries on to a review's server; its Origin and Host become that server's. */
const FORWARDED = [
  'content-type',
  'content-length',
  'accept',
  'x-tranchant',
  'last-event-id',
]
/** What an answer says of its own connection, not the page's; and what would open the review's origin to other sites, or give it a cookie. */
const DROPPED = [
  'connection',
  'keep-alive',
  'transfer-encoding',
  'set-cookie',
  'access-control-allow-origin',
  'access-control-allow-credentials',
  'access-control-allow-headers',
  'access-control-allow-methods',
  'access-control-expose-headers',
]

/**
 * Forwards a request to the review's server on port `to`, and streams its
 * answer back as it is, its headers and its policy too.
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 * @param {number} to
 * @param {string} route The server's own route, its query included.
 * @param {string} [body] The body, when the app read it first.
 */
function forward(req, res, to, route, body) {
  /** @type {Record<string, string>} */
  const headers = { host: `127.0.0.1:${to}`, origin: `http://127.0.0.1:${to}` }
  for (const name of FORWARDED) {
    const value = req.headers[name]
    if (typeof value === 'string') headers[name] = value
  }
  if (body !== undefined) headers['content-length'] = String(Buffer.byteLength(body))
  const upstream = http.request(
    { host: '127.0.0.1', port: to, method: req.method, path: route, headers },
    (answer) => {
      const kept = { ...answer.headers }
      for (const name of DROPPED) delete kept[name]
      // A stream that stays open is a page that listens: the app must not stop under it.
      const stream = String(answer.headers['content-type']).startsWith(
        'text/event-stream',
      )
      if (stream) {
        streams += 1
        res.on('close', () => {
          streams -= 1
          lastAsked = Date.now()
        })
      }
      res.writeHead(answer.statusCode ?? 502, kept)
      answer.pipe(res)
      // The review's server ended under an answer: the page's stream ends too, and it asks again.
      answer.on('close', () => {
        if (!res.writableEnded) res.destroy()
      })
    },
  )
  upstream.on('error', () => {
    if (res.headersSent) return res.destroy()
    return send(res, 502, { error: 'the review’s server does not answer' })
  })
  // The page closed: the stream to the review's server closes too.
  res.on('close', () => upstream.destroy())
  if (body === undefined) req.pipe(upstream)
  else upstream.end(body)
}

/**
 * A review in the app's page: its shell and the bundle from the app, every
 * other request forwarded to the server its host runs.
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 * @param {URL} url
 */
async function reviewRoute(req, res, url) {
  const [, id = '', rest = ''] = /^\/reviews\/([^/]+)(\/.*)?$/.exec(url.pathname) ?? []
  const dir = REVIEW_ID.test(id) ? shown.get(id) : undefined
  if (!dir) return send(res, 404, { error: 'no such review here: open it from the app' })
  if (req.method === 'GET' && rest === '/') {
    const [{ values }, review, served] = await Promise.all([
      loadSettings(),
      reviewIn(dir),
      servedAt(dir, id),
    ])
    // Served by another version (a session's own plugin): its server's page reads its own answers right, the app's may not.
    if (served?.version && served.version !== PLUGIN_VERSION) {
      res.writeHead(302, {
        location: `http://127.0.0.1:${served.port}/`,
        'cache-control': 'no-store',
      })
      return res.end()
    }
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': CSP,
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store',
    })
    return res.end(
      shell({
        title: review?.title ?? id,
        theme: values.theme,
        base: `/reviews/${id}`,
        back: `http://127.0.0.1:${listening}/`,
      }),
    )
  }
  const chunk = CHUNK.exec(rest)?.[1]
  if (req.method === 'GET' && (rest === '/page.js' || chunk))
    return sendBundle(res, chunk)
  if (!rest.startsWith('/api/')) return send(res, 404, { error: 'not found' })
  // An <img> of another site sets no header; an EventSource cannot set one either:
  // its stream is a GET, which a browser says it sends from this origin.
  const stream = rest === '/api/events' && req.method === 'GET'
  const from = req.headers['sec-fetch-site']
  if (stream ? from !== undefined && from !== 'same-origin' : !req.headers['x-tranchant'])
    throw new ClientError(403, 'origin not allowed')
  // The terminal's command runs in a shell from the home: a review's page, which shows what agents wrote, never names it.
  let body
  if (req.method === 'PUT' && rest === '/api/settings') {
    const [input, { values }] = await Promise.all([readJson(req), loadSettings()])
    if ((input?.terminal ?? null) !== (values.terminal ?? null))
      throw new ClientError(
        403,
        'name your terminal from the app’s own settings: a review’s page cannot change it',
      )
    body = JSON.stringify(input)
  }
  const served = await servedAt(dir, id)
  if (!served)
    return send(res, 503, {
      error: 'this review is not served now: open it again from the app',
    })
  if (served.newer)
    return send(res, 503, {
      error: 'a newer Tranchant serves this review: update this app (tranchant update)',
    })
  return forward(req, res, served.port, `${rest}${url.search}`, body)
}

/**
 * Trust this folder: a terminal running `claude` in the checkout of `url`,
 * where Claude Code asks once whether to trust it; the next pick starts the
 * host there.
 * @param {http.ServerResponse} res
 * @param {any} input
 */
async function trust(res, input) {
  const url = typeof input?.url === 'string' ? input.url : ''
  const seen = listed.get(url)
  if (!seen) return send(res, 400, { error: 'pick a request the home listed' })
  if (!standalone) return send(res, 409, { error: SESSION_ONLY })
  const checkout = await (await checkoutFinder())(seen.key)
  if (!('dir' in checkout)) return send(res, 409, { error: checkout.why })
  const { values } = await loadSettings()
  const opened = await openTerminal(checkout.dir, undefined, values.terminal)
  if (!opened.ok)
    return send(res, 502, {
      error: opened.said,
      command: opened.line,
      settings: SETTINGS_FILE,
    })
  return send(res, 200, { terminal: opened.terminal, command: opened.line })
}

/**
 * `asked`, when it is a review folder of `url` among the checkout's or its
 * worktrees'; undefined otherwise.
 * @param {string} checkout
 * @param {string} url
 * @param {string} asked
 */
async function reviewOf(checkout, url, asked) {
  const roots = [checkout, ...(await worktreesOf(checkout))].map((one) =>
    path.dirname(reviewDir(one, 'x')),
  )
  const dir = path.resolve(asked)
  if (!roots.includes(path.dirname(dir))) return undefined
  try {
    const review = JSON.parse(await readFile(path.join(dir, 'review.json'), 'utf8'))
    return review?.mr?.url === url ? dir : undefined
  } catch {
    return undefined
  }
}

/** The project key a body names, in lower case, or none. @param {any} input */
const keyIn = (input) =>
  typeof input?.key === 'string' && isProjectKey(input.key.toLowerCase())
    ? input.key.toLowerCase()
    : undefined

/** Only the app gives a project a checkout: a session runs its picks in its own folder. */
const SESSION_ONLY = `this session runs in ${project}: run tranchant to review another project`

/**
 * Checks the folder the user named as `key`'s checkout, and keeps it when
 * asked: 200 `{ ok, dir }` or `{ ok: false, said }`.
 * @param {http.ServerResponse} res
 * @param {any} input
 */
async function chooseFolder(res, input) {
  const key = keyIn(input)
  const folder = typeof input?.folder === 'string' ? input.folder : ''
  if (!key || !folder.trim() || folder.length > MAX_FOLDER)
    return send(res, 400, { error: 'key: <host>/<path>, folder: a full path' })
  if (!standalone) return send(res, 409, { error: SESSION_ONLY })
  const { values } = await loadSettings()
  const checked = await checkFolder(folder, key, values.postWith)
  if (!checked.ok || input.keep !== true) return send(res, 200, checked)
  try {
    await setCheckout(key, checked.dir)
  } catch (error) {
    if (!(error instanceof ProjectsRefusal)) throw error
    return send(res, 409, { error: error.message })
  }
  return send(res, 200, { ...checked, kept: true })
}

/**
 * Starts `key`'s partial clone into the cache, kept as its checkout once
 * made: 202 with where it is.
 * @param {http.ServerResponse} res
 * @param {any} input
 */
async function cloneInto(res, input) {
  const key = keyIn(input)
  if (!key) return send(res, 400, { error: 'key: <host>/<path>' })
  if (!standalone) return send(res, 409, { error: SESSION_ONLY })
  const forge = await forgeOfKey(key)
  if ('error' in forge) return send(res, 409, forge)
  // gh reads a third part as a host: `github.com/a/b/c` would clone from `a`.
  if (forge.tool === 'gh' && forge.path.split('/').length !== 2)
    return send(res, 400, { error: 'a GitHub project is <owner>/<name>' })
  const { values } = await loadSettings()
  const clone = await startClone(
    key,
    forge,
    async (dir) => {
      await setCheckout(key, dir)
    },
    values.postWith,
  )
  return send(res, 202, { clone })
}

/** The checkouts kept and what the cache holds: the app's Checkouts and cache. @param {http.ServerResponse} res */
async function checkoutsOf(res) {
  const [store, cache] = await Promise.all([readProjects(), cacheEntries()])
  return send(res, 200, {
    clonesDir: CLONES_DIR,
    unusedDays: UNUSED_DAYS,
    standalone,
    checkouts: Object.entries(store.checkouts)
      .map(([key, dir]) => ({ key, dir, cached: isCached(dir) }))
      .toSorted((a, b) => a.key.localeCompare(b.key)),
    cache,
    ...(store.problem && { projectsProblem: store.problem }),
  })
}

/**
 * Forgets a project's checkout: its folder stays as it is.
 * @param {http.ServerResponse} res
 * @param {any} input
 */
async function forgetOf(res, input) {
  const key = keyIn(input)
  if (!key) return send(res, 400, { error: 'key: <host>/<path>' })
  if (!standalone) return send(res, 409, { error: SESSION_ONLY })
  forgetClone(key)
  try {
    await forgetCheckout(key)
  } catch (error) {
    if (!(error instanceof ProjectsRefusal)) throw error
    return send(res, 409, { error: error.message })
  }
  return checkoutsOf(res)
}

/**
 * Removes one clone of the cache (`key`), or with none every one past the
 * rule: Clean now.
 * @param {http.ServerResponse} res
 * @param {any} input
 */
async function clean(res, input) {
  const key = input?.key === undefined ? undefined : keyIn(input)
  if (input?.key !== undefined && !key)
    return send(res, 400, { error: 'key: <host>/<path>, or none' })
  // A session may run in one of these clones: only the app removes them.
  if (!standalone) return send(res, 409, { error: SESSION_ONLY })
  // The worktrees first: a clone holding one is kept.
  const worktrees = key ? undefined : await cleanWorktrees()
  const done = await cleanCache({ ...(key && { only: key }) })
  return send(res, 200, { ...done, ...(worktrees && { worktrees }) })
}

/** The top of the git checkout the project is in, a worktree's own: where its lenses and groups lie. */
const lensRoot = lockRoot(project)

/**
 * What `GET /api/settings` answers from the app: the file, the values in
 * force and the keys an environment variable locks, as a review's server
 * answers them: the recipe in force read at HEAD, the added lenses and the
 * groups as they stand, without a cleaning, a lens's history nor a group's process.
 */
async function settingsOf() {
  const { settings, values, locked, problem } = await loadSettings()
  const [described, groups] = await Promise.all([
    describeLenses({ project: lensRoot, base: 'HEAD', values }),
    readGroups(lensRoot),
  ])
  return {
    path: SETTINGS_FILE,
    settings,
    values,
    defaults: DEFAULTS,
    locked,
    recipe: described.base.file,
    recipeFrom: described.base.from,
    lenses: described.lenses
      .filter((lens) => lens.scope === 'recipe')
      .map((lens) => lens.name),
    lensSet: {
      dirs: described.dirs,
      // The hash is the server's, to read a history by: not the page's.
      lenses: described.lenses.map((one) => {
        const { hash: _hash, ...lens } = /** @type {typeof one & { hash?: string }} */ (
          one
        )
        return lens
      }),
    },
    groups: {
      file: groups.file,
      local: groups.local,
      ...(groups.groups.default && { default: groups.groups.default }),
      list: groups.groups.groups.map(({ name, scope, lenses }) => ({
        name,
        scope,
        lenses,
      })),
      ...(groups.problem && { problem: groups.problem }),
    },
    ...(described.base.problem && { recipeProblem: described.base.problem }),
    ...(problem && { problem }),
  }
}

/** Who the CLI the settings post with is logged in as, on the project's host; null when it cannot say. */
async function accountOf() {
  const { values } = await loadSettings()
  let forge
  try {
    forge = await forgeOf(project, values.postWith)
  } catch (error) {
    if (!(error instanceof ForgeRefusal)) throw error
    return {
      username: null,
      ...(values.postWith !== 'auto' && { tool: values.postWith }),
    }
  }
  const username = await loginName(forge.tool, forge.host).catch(() => null)
  return { username, tool: forge.tool }
}

/** @param {http.IncomingMessage} req @param {http.ServerResponse} res */
async function handle(req, res) {
  lastAsked = Date.now()
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`)
  // A page of another site may send a request it cannot read the answer of: it would start a review.
  const { origin } = req.headers
  const own = `http://${req.headers.host}`
  // A same-origin GET carries no Origin: a rebound DNS name would read the answers.
  if (!origins.has(own)) throw new ClientError(403, 'origin not allowed')
  // Its own origin alone: a review's page, on localhost, never asks the home's routes, on 127.0.0.1.
  if (origin && origin !== own) throw new ClientError(403, 'origin not allowed')
  const onLocalhost = req.headers.host?.startsWith('localhost:') ?? false
  // A review shows text agents wrote from a request's content: it shares no origin with what runs gh, glab and terminals.
  if (standalone && onLocalhost) {
    if (url.pathname.startsWith('/reviews/')) return reviewRoute(req, res, url)
    if (req.method === 'GET' && url.pathname === '/api/health')
      return send(res, 200, HEALTH)
    throw new ClientError(403, 'origin not allowed')
  }
  // An <img> of another site carries neither Origin nor this header: it would run gh or glab at will.
  if (url.pathname.startsWith('/api/home') && req.headers['x-tranchant'] !== 'home')
    throw new ClientError(403, 'origin not allowed')
  if (ASKED_BY_PAGE.has(url.pathname) && !req.headers['x-tranchant'])
    throw new ClientError(403, 'origin not allowed')

  if (req.method === 'GET' && url.pathname === '/') {
    const { values } = await loadSettings()
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': CSP,
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store',
    })
    return res.end(
      shell({ title: path.basename(project), theme: values.theme, home: true }),
    )
  }
  const chunk = CHUNK.exec(url.pathname)?.[1]
  if (req.method === 'GET' && (url.pathname === '/page.js' || chunk))
    return sendBundle(res, chunk)
  if (req.method === 'GET' && url.pathname === '/api/health')
    return send(res, 200, HEALTH)
  if (req.method === 'GET' && url.pathname === '/api/home')
    return send(res, 200, await homeOf())
  if (req.method === 'GET' && url.pathname === '/api/home/requests')
    return requestsOf(res, url.searchParams.get('project')?.toLowerCase() ?? null)
  if (req.method === 'GET' && url.pathname === '/api/home/projects')
    return projectsOf(res)
  if (req.method === 'GET' && url.pathname === '/api/home/across')
    return acrossOf(res, url.searchParams.get('which'))
  if (req.method === 'GET' && url.pathname === '/api/home/lenses')
    return lensesOf(res, url.searchParams.get('url'))
  if (req.method === 'POST' && url.pathname === '/api/home/pick')
    return pick(res, await readJson(req))
  if (req.method === 'GET' && url.pathname === '/api/home/pick')
    return pickOf(res, url.searchParams.get('url'), url.searchParams.get('id'))
  if (req.method === 'POST' && url.pathname === '/api/home/trust')
    return trust(res, await readJson(req))
  if (req.method === 'GET' && url.pathname === '/api/home/hosts') return hostsOf(res)
  if (req.method === 'GET' && url.pathname === '/api/home/update') return updateOf(res)
  if (req.method === 'POST' && url.pathname === '/api/home/update')
    return startUpdate(res)
  if (req.method === 'POST' && url.pathname === '/api/home/host/attach')
    return attach(res, await readJson(req))
  if (req.method === 'POST' && url.pathname === '/api/home/host/restart')
    return restart(res, await readJson(req))
  if (req.method === 'POST' && url.pathname === '/api/home/favorite')
    return favorite(res, await readJson(req))
  if (req.method === 'POST' && url.pathname === '/api/home/checkout')
    return chooseFolder(res, await readJson(req))
  if (req.method === 'POST' && url.pathname === '/api/home/clone')
    return cloneInto(res, await readJson(req))
  if (req.method === 'GET' && url.pathname === '/api/home/clone') {
    const key = url.searchParams.get('project')?.toLowerCase()
    if (!isProjectKey(key)) return send(res, 400, { error: 'project: <host>/<path>' })
    return send(res, 200, { clone: cloneOf(key) ?? null })
  }
  if (req.method === 'POST' && url.pathname === '/api/home/clone/cancel') {
    const key = keyIn(await readJson(req))
    if (!key) return send(res, 400, { error: 'key: <host>/<path>' })
    if (!standalone) return send(res, 409, { error: SESSION_ONLY })
    return send(res, 200, { canceled: cancelClone(key) })
  }
  if (req.method === 'GET' && url.pathname === '/api/home/checkouts')
    return checkoutsOf(res)
  if (req.method === 'POST' && url.pathname === '/api/home/checkouts/forget')
    return forgetOf(res, await readJson(req))
  if (req.method === 'POST' && url.pathname === '/api/home/cache/clean')
    return clean(res, await readJson(req))
  if (req.method === 'GET' && url.pathname === '/api/settings')
    return send(res, 200, await settingsOf())
  if (req.method === 'PUT' && url.pathname === '/api/settings') {
    const saved = await saveSettings(await readJson(req))
    if (!saved.ok) return send(res, saved.status, { error: saved.error })
    return send(res, 200, await settingsOf())
  }
  if (req.method === 'GET' && url.pathname === '/api/logins') {
    const { values } = await loadSettings()
    return send(res, 200, await loginsOf(project, values.postWith))
  }
  if (req.method === 'GET' && url.pathname === '/api/account')
    return send(res, 200, await accountOf())
  return send(res, 404, { error: 'not found' })
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((error) => {
    if (error instanceof ClientError) {
      const close = error.status === 413 ? { connection: 'close' } : {}
      send(res, error.status, { error: error.message }, close)
      return
    }
    // Internal details stay in the server's log, never in a response.
    console.error(
      `tranchant home: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
    )
    send(res, 500, { error: 'internal error' })
  })
})

server.on('error', (/** @type {NodeJS.ErrnoException} */ error) => {
  if (error.code !== 'EADDRINUSE') throw error
  console.log(`PORT_BUSY ${port} is used by another program`)
  process.exit(3)
})

server.listen(port, '127.0.0.1', () => {
  const address = server.address()
  listening = typeof address === 'object' && address ? address.port : port
  for (const host of ['127.0.0.1', 'localhost'])
    origins.add(`http://${host}:${listening}`)
  if (standalone) remember(`http://127.0.0.1:${listening}`)
  console.log(`READY http://127.0.0.1:${listening} home project=${project}`)
  // The cache's rule, checked once the app opens (a session may run in a clone): nothing waits on it.
  if (standalone)
    cleanWorktrees()
      .then(
        ({ removed, kept }) => {
          for (const dir of removed)
            console.error(`tranchant home: ${dir}, its reviews settled: removed`)
          for (const one of kept)
            console.error(`tranchant home: ${one.dir} kept: ${oneLine(one.said)}`)
          return undefined
        },
        (error) =>
          console.error(`tranchant home: the worktrees: ${oneLine(String(error))}`),
      )
      .then(() => cleanCache())
      .then(
        ({ removed, failed, unforgotten }) => {
          for (const one of removed)
            console.error(
              `tranchant home: ${one.dir} unused for ${UNUSED_DAYS} days: removed`,
            )
          for (const one of [...failed, ...unforgotten])
            console.error(`tranchant home: ${one.key} not cleaned: ${oneLine(one.said)}`)
          return undefined
        },
        (error) => console.error(`tranchant home: the cache: ${oneLine(String(error))}`),
      )
})
// A clone half made is no clone: it stops with the server, its folder removed by a cleanup a day later.
process.on('exit', stopClones)

/**
 * Records the standalone app for the next `tranchant`, removed when it ends,
 * and ends it once no page has asked anything for IDLE_MS.
 * @param {string} url
 */
function remember(url) {
  const file = appFile(project)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(appRecord(project, url))}\n`)
  const forget = () => rmSync(file, { force: true })
  process.on('exit', forget)
  for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM', 'SIGHUP']))
    process.on(signal, () => process.exit(0))
  setInterval(
    () => {
      if (streams > 0 || Date.now() - lastAsked < IDLE_MS) return
      console.error(
        `tranchant home: no page for ${Math.round(IDLE_MS / 60_000)} minutes: stopped`,
      )
      process.exit(0)
    },
    Math.min(60_000, IDLE_MS),
  ).unref()
}
