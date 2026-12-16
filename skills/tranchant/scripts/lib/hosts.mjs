// The host of a checkout: one background Claude Code session (`claude --bg`)
// that runs the app's picks there, on the user's subscription. In
// `<state>/hosts/<hash of the checkout>/`: `host.json` is the app's (the
// start claim, its token and the session's id, mode 0600), `state.json` the
// host's (hosting, refused), `inbox/` the picks the app writes, `reading/`
// those a host took, `done/` those answered with their answer, `picks/` one
// claim per request. Every write of host.json, of a claim and of a pick into
// the inbox holds host.json's lock. docs/review-file.md, The host.
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import {
  appendFile,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import path from 'node:path'
import { errorCode } from './errors.mjs'
import { withFileLock } from './filelock.mjs'
import { oneLine } from './format.mjs'
import { hashOf, STATE_ROOT } from './project.mjs'

/** The line `claude --bg` is given: the mod drops it, with no model turn, and checks the token. */
const MARKER = 'tranchant-host'
/** The name `claude agents` lists the host under. */
const HOST_NAME = 'Tranchant host'
/** A start claimed this recently, whose id `claude --bg` has not printed yet, is live. */
const STARTING_MS = 60_000
/** `claude agents --json` past this says nothing. */
const AGENTS_MS = 10_000
/** `claude --bg` past this did not start the host. */
const START_MS = 60_000

/** `claude`, or TRANCHANT_CLAUDE's program (the tests'). */
const claudeProgram = () => process.env.TRANCHANT_CLAUDE || 'claude'

const hostsDir = () => path.join(STATE_ROOT, 'hosts')

/** The checkout's host folder. @param {string} checkout */
export const hostDir = (checkout) => path.join(hostsDir(), hashOf(checkout))

const hostFile = (/** @type {string} */ dir) => path.join(dir, 'host.json')
const stateFile = (/** @type {string} */ dir) => path.join(dir, 'state.json')
const claimFile = (/** @type {string} */ dir, /** @type {string} */ url) =>
  path.join(dir, 'picks', `${hashOf(url)}.json`)

/**
 * @typedef {{ checkout: string, token: string, asked: number, app: number, starting?: true, id?: string }} HostRecord
 * @typedef {{ token: string, session: string, state: 'hosting' | 'refused', said?: string, at: number }} HostState
 * @typedef {{ id: string, line: string, url: string, token: string, asked: number }} Pick
 * @typedef {{ served: true, review: string, said: string } | { refused: true, said: string }} Answer
 */

/** The JSON in `file`, or undefined when it is not there or does not parse. @param {string} file */
async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return undefined
  }
}

/** `value` as JSON, whole: a temp file renamed over `file`. @param {string} file @param {unknown} value @param {number} [mode] */
async function writeWhole(file, value, mode = 0o644) {
  await mkdir(path.dirname(file), { recursive: true })
  const temp = `${file}.${randomBytes(6).toString('hex')}.tmp`
  try {
    await writeFile(temp, `${JSON.stringify(value)}\n`, { mode })
    await rename(temp, file)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined)
    throw error
  }
}

/** @param {any} record @returns {record is HostRecord} */
const isRecord = (record) =>
  typeof record?.checkout === 'string' &&
  typeof record.token === 'string' &&
  Number.isFinite(record.asked)

/**
 * The background sessions `claude agents --json` lists, or undefined when it
 * fails or does not answer in time: that says nothing about a host.
 * @returns {Promise<{ id?: string, sessionId?: string, state?: string }[] | undefined>}
 */
async function listAgents() {
  const ran = await runClaude(['agents', '--json'], { timeout: AGENTS_MS })
  if (ran.code !== 0) return undefined
  try {
    const agents = JSON.parse(ran.stdout)
    return Array.isArray(agents) ? agents : undefined
  } catch {
    return undefined
  }
}

/**
 * Runs `claude` with `args`: its exit code (null when it could not run, or
 * timed out), what it printed, and whether it is not there at all.
 * @param {string[]} args
 * @param {{ cwd?: string, timeout: number }} options
 * @returns {Promise<{ code: number | null, stdout: string, stderr: string, missing?: true }>}
 */
function runClaude(args, { cwd, timeout }) {
  return new Promise((resolve) => {
    execFile(
      claudeProgram(),
      args,
      { cwd, timeout, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        const code = error ? (typeof error.code === 'number' ? error.code : null) : 0
        resolve({
          code,
          stdout,
          stderr,
          ...(errorCode(error) === 'ENOENT' && { missing: true }),
        })
      },
    )
  })
}

/**
 * Whether the host `record` names may still read its inbox: its start
 * claimed less than a minute ago, or its session listed, and its own state
 * not refused. Undefined when the listing failed: nothing is known.
 * @param {HostRecord} record
 * @param {HostState | undefined} state
 * @param {number} now
 */
async function liveness(record, state, now) {
  if (state?.token === record.token && state.state === 'refused') return false
  if (record.starting) return now - record.asked < STARTING_MS
  if (!record.id) return false
  const agents = await listAgents()
  if (!agents) return undefined
  return agents.some(
    (one) =>
      (one.id === record.id || one.sessionId?.startsWith(record.id ?? '-')) &&
      one.state !== 'stopped',
  )
}

/**
 * The checkout's host, started when none is live: `{ live }` (or `{ unknown }`
 * when `claude agents` did not answer) with its record, `{ started }` with
 * the new one, or why none runs: `{ missing }` (no `--bg` in this Claude
 * Code: the app opens a terminal instead), `{ untrusted }` (the folder was
 * never trusted), `{ failed }`.
 * @param {string} checkout
 * @param {{ now?: () => number }} [options]
 * @returns {Promise<{ live: HostRecord } | { unknown: HostRecord } | { started: HostRecord } | { missing: string } | { untrusted: string } | { failed: string }>}
 */
export async function ensureHost(checkout, { now = Date.now } = {}) {
  const dir = hostDir(checkout)
  const file = hostFile(dir)
  /** @type {{ live: HostRecord } | { unknown: HostRecord } | { start: HostRecord }} */
  const decided = await withFileLock(file, async () => {
    const record = await readJson(file)
    if (isRecord(record) && record.checkout === checkout) {
      const live = await liveness(record, await readJson(stateFile(dir)), now())
      if (live) return { live: record }
      if (live === undefined) return { unknown: record }
    }
    /** @type {HostRecord} */
    const fresh = {
      checkout,
      token: randomBytes(16).toString('hex'),
      asked: now(),
      app: process.pid,
      starting: true,
    }
    await writeWhole(file, fresh, 0o600)
    return { start: fresh }
  })
  if (!('start' in decided)) return decided
  const fresh = decided.start
  const ran = await runClaude(['--bg', '-n', HOST_NAME, `${MARKER} ${fresh.token}`], {
    cwd: checkout,
    timeout: START_MS,
  })
  const id = /backgrounded\s*·\s*([0-9a-f]{8})/.exec(ran.stdout)?.[1]
  return withFileLock(file, async () => {
    const record = await readJson(file)
    const ours = isRecord(record) && record.token === fresh.token
    if (id && ran.code === 0) {
      const { starting: _started, ...rest } = fresh
      /** @type {HostRecord} */
      const started = { ...rest, id }
      if (ours) await writeWhole(file, started, 0o600)
      return { started }
    }
    if (ours) await rm(file, { force: true })
    const said = oneLine(
      (ran.stderr.trim() || ran.stdout.trim()).split('\n')[0] ||
        `claude exited ${ran.code ?? 'before it printed an id'}`,
    )
    if (ran.missing || /unknown option ['"]?--bg/.test(said)) return { missing: said }
    if (/not trusted/i.test(said)) return { untrusted: said }
    return { failed: said }
  })
}

/**
 * Writes the pick `line` of `url` into the host's inbox, claiming the
 * request: `{ pick }`, or `{ held }` while an earlier pick of it waits for
 * its answer from a host still live (`token`, the host's). A claim of a host
 * gone is taken over, and its pick, never read, removed.
 * @param {string} checkout
 * @param {{ url: string, line: string, token: string }} asked
 * @returns {Promise<{ pick: Pick } | { held: true }>}
 */
export async function writePick(checkout, { url, line, token }) {
  const dir = hostDir(checkout)
  return withFileLock(hostFile(dir), async () => {
    const claim = await readJson(claimFile(dir, url))
    if (typeof claim?.pick === 'string') {
      if (claim.token === token && !(await answerOf(dir, claim.pick)))
        return { held: true }
      if (claim.token !== token)
        await rm(path.join(dir, 'inbox', `${path.basename(claim.pick)}.json`), {
          force: true,
        })
    }
    /** @type {Pick} */
    const pick = {
      id: `${Date.now()}-${randomBytes(4).toString('hex')}`,
      line,
      url,
      token,
      asked: Date.now(),
    }
    await writeWhole(claimFile(dir, url), { url, pick: pick.id, token, at: pick.asked })
    await writeWhole(path.join(dir, 'inbox', `${pick.id}.json`), pick)
    return { pick }
  })
}

/** The answer written for pick `id`, if any. @param {string} dir @param {string} id @returns {Promise<Answer | undefined>} */
async function answerOf(dir, id) {
  const answer = await readJson(path.join(dir, 'done', `${id}.answer.json`))
  return answer?.served === true || answer?.refused === true ? answer : undefined
}

/** A pick id as the inbox names it: never a path. */
const PICK_ID = /^\d+-[0-9a-f]{8}$/

/**
 * What became of pick `id`: its answer, or the host's refusal of itself
 * (then the pick and its claim go: no host will read it), or waiting.
 * @param {string} checkout
 * @param {string} id
 * @returns {Promise<Answer | { waiting: true } | undefined>} undefined: no such pick.
 */
export async function pickState(checkout, id) {
  if (!PICK_ID.test(id)) return undefined
  const dir = hostDir(checkout)
  const answer = await answerOf(dir, id)
  if (answer) return answer
  const where = ['inbox', 'reading'].map((one) => path.join(dir, one, `${id}.json`))
  /** @type {Pick | undefined} */
  let pick
  for (const file of where) pick ??= await readJson(file)
  if (!pick) return undefined
  /** @type {HostState | undefined} */
  const state = await readJson(stateFile(dir))
  if (state?.token !== pick.token || state.state !== 'refused') return { waiting: true }
  const said = state.said ?? 'the host refused to run'
  await withFileLock(hostFile(dir), async () => {
    await rm(where[0] ?? '', { force: true })
    const claim = await readJson(claimFile(dir, pick.url))
    if (claim?.pick === id) await rm(claimFile(dir, pick.url), { force: true })
  })
  return { refused: true, said }
}

// The host's side: host.mjs and link.mjs, run by the session that hosts.

/**
 * The host folder whose host.json holds `token`, and its record: how a
 * session started with the marker finds its checkout.
 * @param {string} token
 * @returns {Promise<{ dir: string, record: HostRecord } | undefined>}
 */
export async function hostOfToken(token) {
  for (const name of await readdir(hostsDir()).catch(() => [])) {
    const dir = path.join(hostsDir(), name)
    const record = await readJson(hostFile(dir))
    if (isRecord(record) && record.token === token) return { dir, record }
  }
  return undefined
}

/**
 * The host folder whose state names session `session` as hosting, its
 * token still host.json's: a host's session after a reload or a restart.
 * @param {string} session
 * @returns {Promise<{ dir: string, record: HostRecord } | undefined>}
 */
export async function hostOfSession(session) {
  for (const name of await readdir(hostsDir()).catch(() => [])) {
    const dir = path.join(hostsDir(), name)
    const state = await readJson(stateFile(dir))
    if (state?.session !== session || state.state !== 'hosting') continue
    const record = await readJson(hostFile(dir))
    if (isRecord(record) && record.token === state.token) return { dir, record }
  }
  return undefined
}

/**
 * Writes the host's state, unless host.json names another host since.
 * @param {string} dir
 * @param {HostState} state
 */
export async function writeState(dir, state) {
  return withFileLock(hostFile(dir), async () => {
    const record = await readJson(hostFile(dir))
    if (!isRecord(record) || record.token !== state.token) return false
    await writeWhole(stateFile(dir), state)
    return true
  })
}

/** Notes why a session stopped itself, as no one sees a background session. @param {string} text */
export async function logHosts(text) {
  await mkdir(hostsDir(), { recursive: true })
  await appendFile(
    path.join(hostsDir(), 'hosts.log'),
    `${new Date().toISOString()} ${oneLine(text)}\n`,
  )
}

/**
 * Answers pick `id`: the answer in `done/`, the pick moved beside it, and
 * its request's claim released.
 * @param {string} dir
 * @param {string} id
 * @param {Answer} answer
 */
export async function answerPick(dir, id, answer) {
  if (!PICK_ID.test(id)) throw new Error(`${id} is not a pick`)
  await writeWhole(path.join(dir, 'done', `${id}.answer.json`), answer)
  const reading = path.join(dir, 'reading', `${id}.json`)
  /** @type {Pick | undefined} */
  const pick = await readJson(reading)
  await rename(reading, path.join(dir, 'done', `${id}.json`)).catch(() => undefined)
  await rm(path.join(dir, 'reading', `${id}.reader`), { force: true })
  if (!pick?.url) return
  await withFileLock(hostFile(dir), async () => {
    const claim = await readJson(claimFile(dir, pick.url))
    if (claim?.pick === id) await rm(claimFile(dir, pick.url), { force: true })
  })
}

/** The ids of the picks waiting in `dir`'s `folder`, oldest first. @param {string} dir @param {'inbox' | 'reading'} folder */
export async function pickIds(dir, folder) {
  const names = await readdir(path.join(dir, folder)).catch(() => [])
  return names
    .filter((name) => name.endsWith('.json'))
    .map((name) => name.slice(0, -'.json'.length))
    .filter((id) => PICK_ID.test(id))
    .toSorted()
}

/**
 * Takes pick `id` out of the inbox into `reading/`, noting who reads it:
 * the pick when this rename won, undefined when another reader's did.
 * @param {string} dir
 * @param {string} id
 * @param {number} reader The pid of the reader: a pick whose reader died is lost.
 * @returns {Promise<Pick | undefined>}
 */
export async function takePick(dir, id, reader) {
  const reading = path.join(dir, 'reading', `${id}.json`)
  await mkdir(path.dirname(reading), { recursive: true })
  try {
    await rename(path.join(dir, 'inbox', `${id}.json`), reading)
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return undefined
    throw error
  }
  await writeFile(path.join(dir, 'reading', `${id}.reader`), String(reader))
  return readJson(reading)
}

/** The pid that took pick `id`, when it noted one. @param {string} dir @param {string} id */
export async function readerOf(dir, id) {
  const pid = Number(
    await readFile(path.join(dir, 'reading', `${id}.reader`), 'utf8').catch(() => ''),
  )
  return Number.isInteger(pid) && pid > 0 ? pid : undefined
}

/** Removes what `done/` holds from before `days` ago. @param {string} dir @param {number} days */
export async function cleanDone(dir, days) {
  const before = Date.now() - days * 86_400_000
  for (const name of await readdir(path.join(dir, 'done')).catch(() => [])) {
    const at = Number(/^(\d+)-/.exec(name)?.[1])
    if (Number.isFinite(at) && at < before)
      await rm(path.join(dir, 'done', name), { force: true })
  }
}
