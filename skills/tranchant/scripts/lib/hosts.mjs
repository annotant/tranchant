// The host of a checkout: one background Claude Code session (`claude --bg`)
// that runs the app's picks there, on the user's subscription, with the
// app's own plugin (`--plugin-dir`), whatever Claude Code installed. In
// `<state>/hosts/<hash of the checkout>/`: `host.json` is the app's (the
// start claim, its token, the session's id and the Tranchant it was started
// for, mode 0600), `state.json` the host's (hosting, refused or stopped, the
// Tranchant it runs, and what it does: `activity`), `inbox/` the picks the
// app writes, `reading/`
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
import { alive, withFileLock } from './filelock.mjs'
import { oneLine } from './format.mjs'
import { hashOf, IDENTITY, sameIdentity, STATE_ROOT } from './project.mjs'

/** The line `claude --bg` is given: the mod drops it with no model turn, host.mjs checks its token. */
const MARKER = 'tranchant-host'
/** The name `claude agents` lists the host under. */
const HOST_NAME = 'Tranchant host'
/** A host started this recently may not have recorded itself yet. */
const STARTING_MS = 60_000
/** `claude agents --json` past this says nothing. */
const AGENTS_MS = 10_000
/** `claude --bg` past this did not start the host. */
const START_MS = 60_000
/** A pick no host took from the inbox in this long never will be. */
const PICKUP_MS = 90_000

/** state.json's format this code writes and reads. */
export const HOST_FORMAT = 1

/** `claude`, or TRANCHANT_CLAUDE's program (the tests'). */
const claudeProgram = () => process.env.TRANCHANT_CLAUDE || 'claude'

const hostsDir = () => path.join(STATE_ROOT, 'hosts')

/** Where the hosts note what no one sees in a background session. */
const hostsLog = () => path.join(hostsDir(), 'hosts.log')

/** The checkout's host folder. @param {string} checkout */
export const hostDir = (checkout) => path.join(hostsDir(), hashOf(checkout))

const hostFile = (/** @type {string} */ dir) => path.join(dir, 'host.json')
const stateFile = (/** @type {string} */ dir) => path.join(dir, 'state.json')
const claimFile = (/** @type {string} */ dir, /** @type {string} */ url) =>
  path.join(dir, 'picks', `${hashOf(url)}.json`)
const pickFile = (
  /** @type {string} */ dir,
  /** @type {'inbox' | 'reading' | 'done'} */ folder,
  /** @type {string} */ id,
) => path.join(dir, folder, `${id}.json`)
const readerFile = (/** @type {string} */ dir, /** @type {string} */ id) =>
  path.join(dir, 'reading', `${id}.reader`)
/** A reader's note before its rename won: never another reader's. */
const ownReaderFile = (
  /** @type {string} */ dir,
  /** @type {string} */ id,
  /** @type {number} */ pid,
) => path.join(dir, 'reading', `${id}.${pid}.reader`)

/**
 * @typedef {import('./project.mjs').Identity} Identity
 * @typedef {{ checkout: string, token: string, asked: number, app: number, starting?: true, id?: string, plugin?: Identity }} HostRecord
 * @typedef {{ dir: string, title: string, running: number, queued: number, pages: boolean }} HostedReview
 * @typedef {{ status: 'busy' | 'waiting' | 'idle', waitingFor?: string, agents: number, queued: number, reviews: HostedReview[], at: number }} Activity
 * @typedef {{ format?: number, token: string, session: string, state: 'hosting' | 'refused' | 'stopped', said?: string, at: number, version?: string, root?: string, activity?: Activity }} HostState
 * @typedef {'own' | 'other' | 'foreign' | 'newer'} Standing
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
 * Whether the host `record` names may still read its inbox: started less
 * than a minute ago, or recorded as hosting since, and listed by `claude
 * agents`. Undefined when the listing failed: nothing is known.
 * @param {HostRecord} record
 * @param {HostState | undefined} state
 * @param {number} now
 */
async function liveness(record, state, now) {
  const own = state?.token === record.token ? state : undefined
  if (own?.state === 'refused' || own?.state === 'stopped') return false
  const young = now - record.asked < STARTING_MS
  if (record.starting) return young
  if (!record.id || (!young && own?.state !== 'hosting')) return false
  const agents = await listAgents()
  if (!agents) return undefined
  return agents.some(
    (one) =>
      (one.id === record.id || one.sessionId?.startsWith(record.id ?? '-')) &&
      one.state !== 'stopped',
  )
}

/** The Tranchant a host said it runs, once it said so. @param {HostState | undefined} state @returns {Partial<Identity> | undefined} */
const ranBy = (state) =>
  state?.version === undefined ? undefined : { version: state.version, root: state.root }

/** @param {Partial<Identity> | undefined} one */
const named = (one) =>
  one?.version ? `${one.version}${one.root ? ` (${one.root})` : ''}` : 'an older version'

/**
 * How a host stands to this app: its `own`; started for an`other` Tranchant
 * (an app updated since, a clone's), replaced once free; `foreign`, started
 * for this one by a Claude Code that loaded another; `newer`, its state of a
 * format this code does not know.
 * @param {HostRecord} record
 * @param {HostState | undefined} state
 * @returns {Standing}
 */
function standingOf(record, state) {
  const own = state?.token === record.token ? state : undefined
  if (Number.isInteger(own?.format) && Number(own?.format) > HOST_FORMAT) return 'newer'
  if (!sameIdentity(record.plugin, IDENTITY)) return 'other'
  const ran = ranBy(own)
  return ran && !sameIdentity(ran, IDENTITY) ? 'foreign' : 'own'
}

/** Why a session started for one Tranchant and running another takes no pick. @param {Partial<Identity> | undefined} ran @param {Identity} asked */
export const foreignWords = (ran, asked) =>
  `the background session loaded Tranchant ${named(ran)}, not the app's ${named(asked)}: this Claude Code does not let --plugin-dir win over a plugin it installed. Update Claude Code, or uninstall that plugin`

const NEWER =
  'a newer Tranchant started the background session there: update this app (tranchant update)'

/**
 * What keeps a host from being stopped now, and until when: its agents, or
 * a pick that waits. Read under host.json's lock.
 * @param {string} dir
 * @param {HostRecord} record
 * @param {HostState | undefined} state
 * @returns {Promise<{ why: string, until: string } | undefined>}
 */
async function busyWith(dir, record, state) {
  const activity = state?.token === record.token ? state.activity : undefined
  if (activity && (activity.agents || activity.queued))
    return {
      why: `${activity.agents} agent(s) of it run, ${activity.queued} wait`,
      until: 'once they ended',
    }
  for (const folder of /** @type {const} */ (['inbox', 'reading']))
    if ((await pickIds(dir, folder)).length)
      return { why: 'a pick waits for it', until: 'once it is answered' }
  return undefined
}

/**
 * The checkout's host, started when none is live, on this app's plugin:
 * `{ host }` its record, or why none runs: `{ missing }` (no `--bg` in this
 * Claude Code, or no Claude Code: the app opens a terminal instead),
 * `{ untrusted }` (the folder was never trusted), `{ refused }` (a live host
 * of another Tranchant still works, or loaded another than asked),
 * `{ failed }`. A live host of another Tranchant, free, is replaced. A host
 * replaced is stopped, in case its session still runs without ever having
 * hosted.
 * @param {string} checkout
 * @param {{ now?: () => number }} [options]
 * @returns {Promise<{ host: HostRecord } | { missing: string } | { untrusted: string } | { refused: string } | { failed: string }>}
 */
export async function ensureHost(checkout, { now = Date.now } = {}) {
  const dir = hostDir(checkout)
  const file = hostFile(dir)
  /** @type {{ host: HostRecord } | { refused: string } | { start: HostRecord, replaced?: string }} */
  const decided = await withFileLock(file, async () => {
    const record = await readJson(file)
    /** @type {string | undefined} */
    let replaced
    if (isRecord(record) && record.checkout === checkout) {
      /** @type {HostState | undefined} */
      const state = await readJson(stateFile(dir))
      const live = await liveness(record, state, now())
      if (live !== false) {
        const standing = standingOf(record, state)
        if (standing === 'own') return { host: record }
        if (standing === 'newer') return { refused: NEWER }
        if (standing === 'foreign')
          return { refused: foreignWords(ranBy(state), IDENTITY) }
        const busy = await busyWith(dir, record, state)
        if (busy)
          return {
            refused: `the background session there runs Tranchant ${named(record.plugin ?? ranBy(state))}, not this app's ${IDENTITY.version}, and ${busy.why}: it is replaced ${busy.until}, pick again then`,
          }
        replaced = record.id
      } else if (
        record.id &&
        !(state?.token === record.token && ['refused', 'stopped'].includes(state.state))
      )
        replaced = record.id
    }
    /** @type {HostRecord} */
    const fresh = {
      checkout,
      token: randomBytes(16).toString('hex'),
      asked: now(),
      app: process.pid,
      starting: true,
      plugin: IDENTITY,
    }
    await writeWhole(file, fresh, 0o600)
    return { start: fresh, ...(replaced && { replaced }) }
  })
  if (!('start' in decided)) return decided
  if (decided.replaced)
    await runClaude(['stop', decided.replaced], { timeout: AGENTS_MS })
  const fresh = decided.start
  const ran = await runClaude(
    ['--bg', '--plugin-dir', IDENTITY.root, '-n', HOST_NAME, `${MARKER} ${fresh.token}`],
    { cwd: checkout, timeout: START_MS },
  )
  const id = /backgrounded\s*·\s*([0-9a-f]{8})/.exec(ran.stdout)?.[1]
  return withFileLock(file, async () => {
    const record = await readJson(file)
    const ours = isRecord(record) && record.token === fresh.token
    if (id && ran.code === 0) {
      // Its session finds no host.json holding its token, and stops itself.
      if (!ours) return { failed: 'another start took its place: pick it again' }
      const { starting: _started, ...rest } = fresh
      /** @type {HostRecord} */
      // Its minute to record itself runs from here: `claude --bg` may take a while.
      const started = { ...rest, id, asked: now() }
      await writeWhole(file, started, 0o600)
      return { host: started }
    }
    if (ours) await rm(file, { force: true })
    const said = oneLine(
      (ran.stderr.trim() || ran.stdout.trim()).split('\n')[0] ||
        (ran.code === null
          ? `claude --bg did not answer in ${START_MS / 1000} seconds`
          : `claude --bg exited ${ran.code} with no session id`),
    )
    if (ran.missing || /unknown option ['"]?--bg/.test(said)) return { missing: said }
    if (/not trusted/i.test(said)) return { untrusted: said }
    return { failed: said }
  })
}

/** The folder pick `id` waits in, if it waits. @param {string} dir @param {string} id */
async function whereIs(dir, id) {
  for (const folder of /** @type {const} */ (['inbox', 'reading'])) {
    /** @type {Pick | undefined} */
    const pick = await readJson(pickFile(dir, folder, id))
    if (pick) return { folder, pick }
  }
  return undefined
}

/**
 * Why pick `pick`, waiting in `folder`, will never be answered by a host,
 * or undefined while one may still answer it.
 * @param {string} dir
 * @param {'inbox' | 'reading'} folder
 * @param {Pick} pick
 * @param {number} now
 */
async function deadEnd(dir, folder, pick, now) {
  if (folder === 'reading')
    return (await readersOf(dir, pick.id)).some(alive)
      ? undefined
      : 'the background session stopped while it ran this pick: pick it again'
  const record = await readJson(hostFile(dir))
  if (!isRecord(record) || record.token !== pick.token)
    return 'the background session it went to did not start, or was replaced: pick it again'
  /** @type {HostState | undefined} */
  const state = await readJson(stateFile(dir))
  const own = state?.token === pick.token ? state : undefined
  if (own?.state === 'refused') return own.said ?? 'the host refused to run'
  if (own?.state === 'stopped')
    return 'the background session stopped as this pick was written: pick it again'
  if (now - Math.max(pick.asked, record.asked) < PICKUP_MS) return undefined
  return own?.state === 'hosting'
    ? `the background session did not read it: pick it again (see ${hostsLog()})`
    : `the background session did not load Tranchant, and never became this project's host: update Claude Code, then pick it again (see ${hostsLog()})`
}

/**
 * Writes the pick `line` of `url` into the host's inbox, claiming the
 * request: `{ pick }`, or `{ held }` while an earlier pick of it may still
 * be answered by the same host (`token`, the host's). An earlier pick no
 * host will answer is answered refused first, its claim released.
 * @param {string} checkout
 * @param {{ url: string, line: string, token: string }} asked
 * @returns {Promise<{ pick: Pick } | { held: true }>}
 */
export async function writePick(checkout, { url, line, token }) {
  const dir = hostDir(checkout)
  const earlier = await readJson(claimFile(dir, url))
  if (typeof earlier?.pick === 'string' && PICK_ID.test(earlier.pick))
    await pickState(checkout, earlier.pick)
  return withFileLock(hostFile(dir), async () => {
    const claim = await readJson(claimFile(dir, url))
    if (
      typeof claim?.pick === 'string' &&
      PICK_ID.test(claim.pick) &&
      claim.token === token &&
      !(await answerOf(dir, claim.pick)) &&
      (await whereIs(dir, claim.pick))
    )
      return { held: true }
    /** @type {Pick} */
    const pick = {
      id: `${Date.now()}-${randomBytes(4).toString('hex')}`,
      line,
      url,
      token,
      asked: Date.now(),
    }
    await writeWhole(claimFile(dir, url), { url, pick: pick.id, token, at: pick.asked })
    await writeWhole(pickFile(dir, 'inbox', pick.id), pick)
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
 * What became of pick `id`: its answer, or waiting; a pick no host will
 * answer (its host refused itself, was replaced, stopped while it ran it, or
 * never took it) is answered refused, its claim released.
 * @param {string} checkout
 * @param {string} id
 * @param {{ now?: () => number }} [options]
 * @returns {Promise<Answer | { waiting: true } | undefined>} undefined: no such pick.
 */
export async function pickState(checkout, id, { now = Date.now } = {}) {
  if (!PICK_ID.test(id)) return undefined
  const dir = hostDir(checkout)
  const answer = await answerOf(dir, id)
  if (answer) return answer
  const waiting = await whereIs(dir, id)
  // Answered between the two reads: the answer is written before the pick moves.
  if (!waiting) return answerOf(dir, id)
  const said = await deadEnd(dir, waiting.folder, waiting.pick, now())
  if (!said) return { waiting: true }
  if (waiting.folder === 'inbox') {
    // Out of the inbox first: a host whose rename wins runs it, and answers it itself.
    await mkdir(path.join(dir, 'done'), { recursive: true })
    try {
      await rename(pickFile(dir, 'inbox', id), pickFile(dir, 'done', id))
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return { waiting: true }
      throw error
    }
  }
  /** @type {Answer} */
  const refused = { refused: true, said }
  await answerPick(dir, id, refused)
  return refused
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
 * Whether session `session` is still the host of `dir`: its state names it
 * hosting, and host.json still holds its token.
 * @param {string} dir
 * @param {string} session
 */
export async function stillHost(dir, session) {
  /** @type {HostState | undefined} */
  const state = await readJson(stateFile(dir))
  if (state?.session !== session || state.state !== 'hosting') return undefined
  const record = await readJson(hostFile(dir))
  return isRecord(record) && record.token === state.token ? record : undefined
}

/**
 * The host folder whose state names session `session` as hosting, its
 * token still host.json's: a host's session after a reload.
 * @param {string} session
 * @returns {Promise<{ dir: string, record: HostRecord } | undefined>}
 */
export async function hostOfSession(session) {
  for (const name of await readdir(hostsDir()).catch(() => [])) {
    const dir = path.join(hostsDir(), name)
    const record = await stillHost(dir, session)
    if (record) return { dir, record }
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

/** Notes what happened to a host, as no one sees a background session. @param {string} text */
export async function logHosts(text) {
  await mkdir(hostsDir(), { recursive: true })
  await appendFile(hostsLog(), `${new Date().toISOString()} ${oneLine(text)}\n`)
}

/**
 * Answers pick `id`: the answer in `done/`, the pick moved beside it from
 * wherever it waits, and its request's claim released if it still names it.
 * @param {string} dir
 * @param {string} id
 * @param {Answer} answer
 */
export async function answerPick(dir, id, answer) {
  if (!PICK_ID.test(id)) throw new Error(`${id} is not a pick`)
  await writeWhole(path.join(dir, 'done', `${id}.answer.json`), answer)
  const waiting = await whereIs(dir, id)
  if (waiting) {
    try {
      await rename(pickFile(dir, waiting.folder, id), pickFile(dir, 'done', id))
    } catch (error) {
      if (errorCode(error) !== 'ENOENT') throw error
    }
  }
  await clearReaders(dir, id)
  /** @type {Pick | undefined} */
  const pick = waiting?.pick ?? (await readJson(pickFile(dir, 'done', id)))
  const url = pick?.url
  if (typeof url !== 'string') return
  await withFileLock(hostFile(dir), async () => {
    const claim = await readJson(claimFile(dir, url))
    if (claim?.pick === id) await rm(claimFile(dir, url), { force: true })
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
 * Takes pick `id` out of the inbox into `reading/`, its reader noted first:
 * `{ pick }` when this rename won (undefined when the file does not parse),
 * undefined when another reader's did.
 * @param {string} dir
 * @param {string} id
 * @param {number} reader The pid of the session that acts on it: a pick whose session is gone is lost.
 * @returns {Promise<{ pick: Pick | undefined } | undefined>}
 */
export async function takePick(dir, id, reader) {
  await mkdir(path.join(dir, 'reading'), { recursive: true })
  const own = ownReaderFile(dir, id, reader)
  await writeFile(own, String(reader))
  try {
    await rename(pickFile(dir, 'inbox', id), pickFile(dir, 'reading', id))
  } catch (error) {
    await rm(own, { force: true })
    if (errorCode(error) === 'ENOENT') return undefined
    throw error
  }
  await rename(own, readerFile(dir, id))
  return { pick: await readJson(pickFile(dir, 'reading', id)) }
}

/**
 * The pids that may be reading pick `id`: the one whose rename won, or
 * while it is noting itself, each one still trying.
 * @param {string} dir
 * @param {string} id
 * @returns {Promise<number[]>}
 */
export async function readersOf(dir, id) {
  const won = Number(await readFile(readerFile(dir, id), 'utf8').catch(() => ''))
  if (Number.isInteger(won) && won > 0) return [won]
  const names = await readdir(path.join(dir, 'reading')).catch(() => [])
  return names.flatMap((name) => {
    const pid = Number(new RegExp(`^${id}\\.(\\d+)\\.reader$`).exec(name)?.[1])
    return Number.isInteger(pid) && pid > 0 ? [pid] : []
  })
}

/** Removes every reader's note of pick `id`. @param {string} dir @param {string} id */
async function clearReaders(dir, id) {
  await rm(readerFile(dir, id), { force: true })
  for (const pid of await readersOf(dir, id))
    await rm(ownReaderFile(dir, id, pid), { force: true })
}

/** Removes what `done/` holds of picks made before `days` ago. @param {string} dir @param {number} days */
export async function cleanDone(dir, days) {
  const before = Date.now() - days * 86_400_000
  for (const name of await readdir(path.join(dir, 'done')).catch(() => [])) {
    const at = Number(/^(\d+)-/.exec(name)?.[1])
    if (Number.isFinite(at) && at < before)
      await rm(path.join(dir, 'done', name), { force: true })
  }
}

// What the host does, for the app's panel: the host writes it, the app reads it.

/** @param {unknown} value @param {number} max */
const count = (value, max = 10_000) =>
  Number.isInteger(value) && Number(value) >= 0 ? Math.min(Number(value), max) : 0

/**
 * What a host said it does, held to its shape: undefined when it is none.
 * @param {any} given
 * @returns {Activity | undefined}
 */
export function activityOf(given) {
  if (!['busy', 'waiting', 'idle'].includes(given?.status)) return undefined
  const reviews = Array.isArray(given.reviews) ? given.reviews.slice(0, 50) : []
  return {
    status: given.status,
    ...(given.status === 'waiting' &&
      typeof given.waitingFor === 'string' && {
        waitingFor: oneLine(given.waitingFor).slice(0, 40),
      }),
    agents: count(given.agents),
    queued: count(given.queued),
    reviews: reviews.flatMap((/** @type {any} */ one) =>
      typeof one?.dir === 'string' && path.isAbsolute(one.dir)
        ? [
            {
              dir: one.dir,
              title: oneLine(typeof one.title === 'string' ? one.title : '').slice(
                0,
                200,
              ),
              running: count(one.running),
              queued: count(one.queued),
              pages: one.pages === true,
            },
          ]
        : [],
    ),
    at: Date.now(),
  }
}

/**
 * Writes what session `session` does into the state of the checkout it
 * hosts: false when it hosts none any more.
 * @param {string} session
 * @param {Activity} activity
 */
export async function noteActivity(session, activity) {
  const found = await hostOfSession(session)
  if (!found) return false
  return withFileLock(hostFile(found.dir), async () => {
    /** @type {HostState | undefined} */
    const state = await readJson(stateFile(found.dir))
    const record = await readJson(hostFile(found.dir))
    if (state?.session !== session || state.state !== 'hosting') return false
    if (!isRecord(record) || record.token !== state.token) return false
    // The Tranchant it runs now: a reload since it recorded itself may have changed it.
    await writeWhole(stateFile(found.dir), {
      ...state,
      format: HOST_FORMAT,
      ...IDENTITY,
      activity,
    })
    return true
  })
}

/**
 * The host stops itself: under the lock the app writes picks under, with no
 * pick waiting nor being read, its state says `stopped`, and a pick written
 * after that starts a new host. False while a pick waits; true too for a
 * session that hosts nothing any more, which has nothing to write.
 * @param {string} session
 */
export async function retireHost(session) {
  const found = await hostOfSession(session)
  if (!found) return true
  return withFileLock(hostFile(found.dir), async () => {
    for (const folder of /** @type {const} */ (['inbox', 'reading']))
      if ((await pickIds(found.dir, folder)).length) return false
    /** @type {HostState | undefined} */
    const state = await readJson(stateFile(found.dir))
    if (state?.session !== session) return true
    const { activity: _done, ...rest } = state
    await writeWhole(stateFile(found.dir), { ...rest, state: 'stopped', at: Date.now() })
    return true
  })
}

/**
 * @typedef {{ checkout: string, id: string, version?: string, root?: string, standing: Standing, outdated: boolean, orphan: boolean, blocked: boolean, activity?: Activity }} LiveHost
 * `outdated`: not this app's own. `orphan`: the app that started it is gone.
 */

/**
 * The hosts that run now, each with what it said it does and how it stands
 * to this app: recorded as hosting, and listed by `claude agents`, which
 * also says one is `blocked`, waiting on the user, when the host itself
 * stopped writing. A listing that fails keeps the hosts their state names.
 * What a state of a newer format says it does is not read.
 * @returns {Promise<LiveHost[]>}
 */
export async function liveHosts() {
  /** @type {{ record: HostRecord, state: HostState }[]} */
  const hosting = []
  for (const name of await readdir(hostsDir()).catch(() => [])) {
    const dir = path.join(hostsDir(), name)
    const record = await readJson(hostFile(dir))
    /** @type {HostState | undefined} */
    const state = await readJson(stateFile(dir))
    if (!isRecord(record) || !record.id || state?.token !== record.token) continue
    if (state.state === 'hosting') hosting.push({ record, state })
  }
  if (!hosting.length) return []
  const agents = await listAgents()
  return hosting.flatMap(({ record, state }) => {
    const listed = agents?.find(
      (one) => one.id === record.id || one.sessionId?.startsWith(record.id ?? '-'),
    )
    if (agents && (!listed || listed.state === 'stopped')) return []
    const standing = standingOf(record, state)
    const ran = standing === 'newer' ? undefined : (ranBy(state) ?? record.plugin)
    return [
      {
        checkout: record.checkout,
        id: record.id ?? '',
        ...(ran?.version && { version: ran.version }),
        ...(ran?.root && { root: ran.root }),
        standing,
        outdated: standing !== 'own',
        orphan: !alive(record.app),
        blocked: listed?.state === 'blocked',
        ...(standing !== 'newer' && state.activity && { activity: state.activity }),
      },
    ]
  })
}

/**
 * Stops the hosts of another Tranchant that are free, so the next pick
 * starts one on this app's: those `hosts` lists whose app is gone, with no
 * agent, no pick and no page open on a review. Another app that still runs
 * keeps its own. Resolves to the checkouts whose host was stopped.
 * @param {LiveHost[]} hosts
 */
export async function retireOthers(hosts) {
  /** @type {string[]} */
  const stopped = []
  for (const host of hosts) {
    if (host.standing !== 'other' || !host.orphan) continue
    if (host.activity?.reviews.some((one) => one.pages)) continue
    const done = await stopHost(host.checkout)
    if ('stopped' in done) stopped.push(host.checkout)
  }
  return stopped
}

/**
 * Start the host again: the checkout's host is stopped and forgotten, so the
 * next pick starts one on the app's version. Refused while an agent of it
 * runs or waits, or a pick waits for it.
 * @param {string} checkout
 * @returns {Promise<{ stopped: string } | { busy: string } | { none: true }>}
 */
export async function stopHost(checkout) {
  const dir = hostDir(checkout)
  const decided = await withFileLock(hostFile(dir), async () => {
    const record = await readJson(hostFile(dir))
    if (!isRecord(record) || record.checkout !== checkout || !record.id)
      return /** @type {const} */ ({ none: true })
    const { id } = record
    if (typeof id !== 'string') return /** @type {const} */ ({ none: true })
    const busy = await busyWith(dir, record, await readJson(stateFile(dir)))
    if (busy) return { busy: `${busy.why}: start it again ${busy.until}` }
    // Its session finds no host.json holding its token, and reads its inbox no more.
    await rm(hostFile(dir), { force: true })
    return { stopped: id }
  })
  if ('stopped' in decided && decided.stopped) {
    const ran = await runClaude(['stop', decided.stopped], { timeout: AGENTS_MS })
    // Its session still stops itself: its inbox's reader finds it is the host no more.
    if (ran.code !== 0)
      await logHosts(
        `claude stop ${decided.stopped} of ${checkout}: ${oneLine(ran.stderr) || `exited ${ran.code}`}`,
      )
  }
  return decided
}
