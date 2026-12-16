#!/usr/bin/env node
// home.mjs --project <dir> [--standalone]
// Tranchant opened on no review: serves the page as the project's home, the
// app, on a free port of 127.0.0.1. It lists the project's open pull or merge
// requests with the CLI the settings' `postWith` names (or the one the origin
// remote names), once `auth status` says the user is logged in
// (lib/forge.mjs), each marked for the user or theirs. Prints
// `READY <url> home project=<dir>`. A url picked is one the home listed,
// never the page's.
// - From a session (`/tranchant`, the hooks read its stdout): one line per
//   pick, `REVIEW <url>` run as `/tranchant review <url>`, `COMMENTS <url>`
//   as `/tranchant comments <url>`, `OPEN <dir>` as `/tranchant <dir>`.
// - `--standalone` (the `tranchant` command, app.mjs): no session reads it,
//   so a pick opens a terminal running `claude` on that command in the
//   project (lib/terminal.mjs). It records where it listens (lib/apps.mjs),
//   and stops after TRANCHANT_IDLE_MS (30 minutes) with no request: an open
//   page asks /api/health every minute.
// It serves and writes the user's settings (/api/settings) as a review's
// server does, the same page from the app, and /api/logins and
// /api/account for Settings › Forge. The lenses and groups are counted, not
// changed: adding one starts an agent, which only a review's session runs.
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { appFile } from './lib/apps.mjs'
import { errorCode } from './lib/errors.mjs'
import {
  ForgeRefusal,
  forgeOf,
  knownReviews,
  listRequests,
  loginOf,
  loginsOf,
  whoOf,
} from './lib/forge.mjs'
import { oneLine } from './lib/format.mjs'
import { CSP, send, shell } from './lib/page.mjs'
import { readGroups } from './lib/groups.mjs'
import { lockRoot, PLUGIN_ROOT, PLUGIN_VERSION, SKILL_DIR } from './lib/project.mjs'
import { DEFAULTS, SETTINGS_FILE, loadSettings, saveSettings } from './lib/settings.mjs'
import { describeLenses } from './lib/userlens.mjs'
import { openTerminal } from './lib/terminal.mjs'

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
const CHUNKS = path.join(path.dirname(PAGE), 'chunks')
const CHUNK = /^\/chunks\/([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)\.js$/
const port = Number(process.env.TRANCHANT_PORT ?? 0)
const MAX_BODY = 100_000
/** A url printed for the hooks: one word, never a line break. */
const URL_WORD = /^https:\/\/[^\s]+$/
/** How long a pick holds its request: a second click starts nothing more. */
const PICK_MS = 30_000
/** With no session to end it, the standalone app ends when no page has asked anything for this long. */
const IDLE_MS = Number(process.env.TRANCHANT_IDLE_MS ?? 30 * 60_000)

/** The settings' routes, which run gh or glab or write the file: the page's requests alone carry `x-tranchant`. */
const ASKED_BY_PAGE = new Set(['/api/settings', '/api/logins', '/api/account'])

/** The server's own origins, once it listens: the page's requests carry one of them. */
const origins = new Set()

/**
 * By url, what the home listed since it started, and whether it was among
 * the user's own: a pick names one of them.
 * @type {Map<string, { mine: boolean }>}
 */
const listed = new Map()
/** By url, when it was picked. @type {Map<string, number>} */
const picked = new Map()
/** By `<tool> <host>`, the user's login: asked once, it does not change while the app runs. @type {Map<string, string>} */
const logins = new Map()
let lastAsked = Date.now()

/**
 * The user's login with `tool` on `host`, asked once.
 * @param {'gh' | 'glab'} tool
 * @param {string} host
 */
async function loginName(tool, host) {
  const key = `${tool} ${host}`
  const known = logins.get(key)
  if (known) return known
  const name = await whoOf(tool, host, project)
  logins.set(key, name)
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

/** The project's forge and the user's login to its CLI, or why there is none. */
async function homeOf() {
  const { values, problem } = await loadSettings()
  const base = {
    project,
    name: path.basename(project),
    postWith: values.postWith,
    version: PLUGIN_VERSION,
    standalone,
    ...(problem && { settingsProblem: problem }),
  }
  let forge
  try {
    forge = await forgeOf(project, values.postWith)
  } catch (error) {
    if (!(error instanceof ForgeRefusal)) throw error
    return { ...base, reason: error.message }
  }
  const login = await loginOf(forge.tool, forge.host, project)
  let who
  if (login.ok)
    who = await loginName(forge.tool, forge.host).catch((error) => {
      // Said on the list's answer, which needs it: the header goes without.
      console.error(`tranchant home: ${oneLine(String(error))}`)
      return undefined
    })
  return {
    ...base,
    forge: { tool: forge.tool, host: forge.host, path: forge.path, web: forge.web },
    login,
    ...(who && { who }),
  }
}

/**
 * The project's open requests, each with its review when the project has one.
 * @param {http.ServerResponse} res
 */
async function requestsOf(res) {
  const { values } = await loadSettings()
  let forge
  try {
    forge = await forgeOf(project, values.postWith)
  } catch (error) {
    if (!(error instanceof ForgeRefusal)) throw error
    return send(res, 409, { error: error.message })
  }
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
  const known = await knownReviews(project).catch((error) => {
    // The list stands without them: each request reads as not reviewed yet.
    console.error(`tranchant home: reviews unreadable: ${oneLine(String(error))}`)
    return new Map()
  })
  for (const one of requests)
    if (URL_WORD.test(one.url)) listed.set(one.url, { mine: one.mine })
  return send(res, 200, {
    tool: forge.tool,
    command,
    listedAt: new Date().toISOString(),
    unsized,
    requests: requests
      .filter((one) => URL_WORD.test(one.url))
      .map((one) => {
        const review = known.get(one.url)
        return {
          ...one,
          ...(review && {
            review: { status: review.status, createdAt: review.createdAt },
          }),
        }
      }),
  })
}

/**
 * Hands a pick on: to the session that reads this server's lines, or with no
 * session, to a terminal running `claude` on the same command; the command
 * said either way, to paste by hand when no terminal opens.
 * @param {http.ServerResponse} res
 * @param {string} url
 * @param {'review' | 'comments' | 'open'} started
 * @param {string} line `REVIEW <url>`, `COMMENTS <url>` or `OPEN <dir>`
 * @param {string} prompt The command the line stands for in a session.
 */
async function handOn(res, url, started, line, prompt) {
  if (!standalone) {
    picked.set(url, Date.now())
    console.log(line)
    return send(res, 202, { started, via: 'session', command: prompt })
  }
  const opened = await openTerminal(project, prompt)
  if (!opened.ok) return send(res, 502, { error: opened.said, command: opened.line })
  picked.set(url, Date.now())
  return send(res, 202, { started, via: 'terminal', command: opened.line })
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
  if (action === 'review')
    return handOn(res, url, 'review', `REVIEW ${url}`, `/tranchant review ${url}`)
  if (action === 'comments') {
    if (!seen.mine)
      return send(res, 400, { error: 'only your own request brings its threads in' })
    return handOn(res, url, 'comments', `COMMENTS ${url}`, `/tranchant comments ${url}`)
  }
  if (action === 'open') {
    const known = (await knownReviews(project)).get(url)
    if (!known) return send(res, 404, { error: 'no review of it yet' })
    return handOn(res, url, 'open', `OPEN ${known.dir}`, `/tranchant ${known.dir}`)
  }
  return send(res, 400, { error: 'action: review, open or comments' })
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
  if (origin && !origins.has(origin)) throw new ClientError(403, 'origin not allowed')
  // A same-origin GET carries no Origin: a rebound DNS name would read the answers.
  if (!origins.has(`http://${req.headers.host}`))
    throw new ClientError(403, 'origin not allowed')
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
  if (req.method === 'GET' && (url.pathname === '/page.js' || chunk)) {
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
  if (req.method === 'GET' && url.pathname === '/api/health')
    return send(res, 200, { ok: true, home: project, version: PLUGIN_VERSION })
  if (req.method === 'GET' && url.pathname === '/api/home')
    return send(res, 200, await homeOf())
  if (req.method === 'GET' && url.pathname === '/api/home/requests')
    return requestsOf(res)
  if (req.method === 'POST' && url.pathname === '/api/home/pick')
    return pick(res, await readJson(req))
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
  const listening = typeof address === 'object' && address ? address.port : port
  for (const host of ['127.0.0.1', 'localhost'])
    origins.add(`http://${host}:${listening}`)
  if (standalone) remember(`http://127.0.0.1:${listening}`)
  console.log(`READY http://127.0.0.1:${listening} home project=${project}`)
})

/**
 * Records the standalone app for the next `tranchant`, removed when it ends,
 * and ends it once no page has asked anything for IDLE_MS.
 * @param {string} url
 */
function remember(url) {
  const file = appFile(project)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(
    file,
    `${JSON.stringify({ pid: process.pid, url, project, version: PLUGIN_VERSION })}\n`,
  )
  const forget = () => rmSync(file, { force: true })
  process.on('exit', forget)
  for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM', 'SIGHUP']))
    process.on(signal, () => process.exit(0))
  setInterval(
    () => {
      if (Date.now() - lastAsked < IDLE_MS) return
      console.error(
        `tranchant home: no page for ${Math.round(IDLE_MS / 60_000)} minutes: stopped`,
      )
      process.exit(0)
    },
    Math.min(60_000, IDLE_MS),
  ).unref()
}
