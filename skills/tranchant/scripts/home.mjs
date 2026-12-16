#!/usr/bin/env node
// home.mjs --project <dir> [--standalone]
// Tranchant opened on no review: serves the page as the project's home, the
// app, on a free port of 127.0.0.1. It lists the project's open pull or merge
// requests with the CLI the settings' `postWith` names (or the one the origin
// remote names), once `auth status` says the user is logged in
// (lib/forge.mjs), each marked for the user or theirs; the page opens on
// those checks, who you are, where you are, what it lists. Prints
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
  listCommandOf,
  listRequests,
  loginCommandOf,
  loginOf,
  whoOf,
} from './lib/forge.mjs'
import { oneLine } from './lib/format.mjs'
import { CSP, send, shell } from './lib/page.mjs'
import { PLUGIN_ROOT, PLUGIN_VERSION, SKILL_DIR } from './lib/project.mjs'
import { loadSettings } from './lib/settings.mjs'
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
const MAX_BODY = 10_000
/** A url printed for the hooks: one word, never a line break. */
const URL_WORD = /^https:\/\/[^\s]+$/
/** How long a pick holds its request: a second click starts nothing more. */
const PICK_MS = 30_000
/** With no session to end it, the standalone app ends when no page has asked anything for this long. */
const IDLE_MS = Number(process.env.TRANCHANT_IDLE_MS ?? 30 * 60_000)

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
const loginNames = new Map()
let lastAsked = Date.now()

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
          said: `${tool} did not answer within ${ASIDE_MS / 1000} seconds`,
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
    standalone,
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
  const logins = await Promise.all(
    forge
      ? [
          loginAs(forge.tool, forge.host, true),
          loginAside(OTHER[forge.tool].tool, OTHER[forge.tool].host, false),
        ]
      : [OTHER.glab, OTHER.gh].map((one) => loginAside(one.tool, one.host, true)),
  )
  return {
    ...base,
    ...(forge && {
      forge: {
        tool: forge.tool,
        host: forge.host,
        path: forge.path,
        web: forge.web,
        lists: listCommandOf(forge),
      },
    }),
    ...(reason && { reason }),
    logins,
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
