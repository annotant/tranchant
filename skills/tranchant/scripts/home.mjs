#!/usr/bin/env node
// home.mjs --project <dir>
// Tranchant opened on no review (`/tranchant`): serves the page as the
// project's home on a free port of 127.0.0.1, which lists the project's open
// pull or merge requests with the CLI the settings' `postWith` names (or the
// one the origin remote names), once `auth status` says the user is logged
// in (lib/forge.mjs). Prints `READY <url> home project=<dir>`, then one line
// per pick the hooks act on: `REVIEW <url>` as `/tranchant review <url>`,
// `COMMENTS <url>` as `/tranchant comments <url>`, `OPEN <dir>` as
// `/tranchant <dir>`. A url picked is one the home listed, never the page's.
// The hooks start it and read its lines: run by hand, a pick does nothing.
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { errorCode } from './lib/errors.mjs'
import {
  ForgeRefusal,
  TABS,
  forgeOf,
  isTab,
  knownReviews,
  listRequests,
  loginOf,
} from './lib/forge.mjs'
import { oneLine } from './lib/format.mjs'
import { CSP, send, shell } from './lib/page.mjs'
import { PLUGIN_ROOT, PLUGIN_VERSION, SKILL_DIR } from './lib/project.mjs'
import {
  SettingsRefusal,
  loadSettings,
  readSettings,
  writeSettings,
} from './lib/settings.mjs'

const flag = process.argv.indexOf('--project')
const given = flag === -1 ? undefined : process.argv[flag + 1]
if (!given) {
  console.error('usage: home.mjs --project <dir>')
  process.exit(2)
}
const project = path.resolve(given)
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
  return {
    ...base,
    forge: { tool: forge.tool, host: forge.host, path: forge.path, web: forge.web },
    login,
  }
}

/** The settings writes, one after the other. @type {Promise<unknown>} */
let settingsWriting = Promise.resolve()

/**
 * Sets the settings' `postWith`, the rest of the file as it stands.
 * @param {http.ServerResponse} res
 * @param {unknown} postWith
 */
function setCli(res, postWith) {
  const turn = settingsWriting.then(async () => {
    const { settings, problem } = await readSettings()
    // A file this Tranchant cannot read is the person's to mend: never written over.
    if (problem) return send(res, 409, { error: problem })
    try {
      await writeSettings({ ...settings, postWith })
    } catch (error) {
      if (error instanceof SettingsRefusal)
        return send(res, 400, { error: error.message })
      throw error
    }
    return send(res, 200, await homeOf())
  })
  settingsWriting = turn.catch(() => undefined)
  return turn
}

/**
 * The tab's requests, each with its review when the project has one.
 * @param {http.ServerResponse} res
 * @param {string} tab
 */
async function requestsOf(res, tab) {
  if (!isTab(tab)) return send(res, 400, { error: `no tab ${tab}: ${TABS.join(', ')}` })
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
  try {
    ;({ requests, unsized } = await listRequests(forge, tab, project))
  } catch (error) {
    if (!(error instanceof ForgeRefusal)) throw error
    return send(res, 502, { error: error.message })
  }
  const known = await knownReviews(project).catch((error) => {
    // The list stands without them: each request reads as not reviewed yet.
    console.error(`tranchant home: reviews unreadable: ${oneLine(String(error))}`)
    return new Map()
  })
  for (const one of requests) {
    if (!URL_WORD.test(one.url)) continue
    listed.set(one.url, { mine: tab === 'mine' || !!listed.get(one.url)?.mine })
  }
  return send(res, 200, {
    tab,
    tool: forge.tool,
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
 * The pick the hooks act on: a review of `url`, its existing review opened,
 * or its threads brought in.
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
  if (action === 'review') {
    picked.set(url, Date.now())
    console.log(`REVIEW ${url}`)
    return send(res, 202, { started: 'review' })
  }
  if (action === 'comments') {
    if (!seen.mine)
      return send(res, 400, { error: 'only your own request brings its threads in' })
    picked.set(url, Date.now())
    console.log(`COMMENTS ${url}`)
    return send(res, 202, { started: 'comments' })
  }
  if (action === 'open') {
    const known = (await knownReviews(project)).get(url)
    if (!known) return send(res, 404, { error: 'no review of it yet' })
    picked.set(url, Date.now())
    console.log(`OPEN ${known.dir}`)
    return send(res, 202, { started: 'open' })
  }
  return send(res, 400, { error: 'action: review, open or comments' })
}

/** @param {http.IncomingMessage} req @param {http.ServerResponse} res */
async function handle(req, res) {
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
  if (req.method === 'PUT' && url.pathname === '/api/home/cli')
    return setCli(res, (await readJson(req))?.postWith)
  if (req.method === 'GET' && url.pathname === '/api/home/requests')
    return requestsOf(res, url.searchParams.get('tab') ?? 'requested')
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
  console.log(`READY http://127.0.0.1:${listening} home project=${project}`)
})
