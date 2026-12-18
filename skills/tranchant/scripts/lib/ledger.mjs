// A review's ledger of turns (ledger.jsonl, beside review.json): one line per
// response of a review agent, what it spent and what it read since the one
// before, which the hooks write at the agent's end. Described in
// docs/review-file.md.
import { access, mkdir, open } from 'node:fs/promises'
import path from 'node:path'
import { errorCode } from './errors.mjs'
import { withFileLock } from './filelock.mjs'
import { readSmall } from './files.mjs'
import { MAX_STEP_TEXT, isLine, readUsage } from './format.mjs'

/** @typedef {import('./format.mjs').Usage} Usage */
/**
 * A tool result a turn read: its tool, the file it read (from the project)
 * or the command it ran, and its size in characters.
 * @typedef {{ tool: string, path?: string, command?: string, size: number }} LedgerRead
 */
/**
 * One response of a review agent: its run file's name, its place among the
 * agent's responses (from 0), the stage in force and the agent's part of it,
 * what the response cost, and the tool results it read.
 * @typedef {{ at: number, agent: string, turn: number, stage?: string, part?: string, usage: Usage, reads?: LedgerRead[] }} LedgerEntry
 */

const AGENT = /^[\w-]{1,80}$/
const TOOL = /^[\w.:-]{1,120}$/
const MAX_STAGE = MAX_STEP_TEXT
const MAX_PART = 40
const MAX_PATH = 400
const MAX_COMMAND = 200
/** A turn reads a few dozen results at most: past these, the rest go unrecorded. */
const MAX_READS = 64
const MAX_SIZE = 1e10
const MAX_LEDGER = 64 * 1024 * 1024

const ledgerPath = (/** @type {string} */ dir) => path.join(dir, 'ledger.jsonl')

/** @param {unknown} value @returns {value is Record<string, any>} */
const isObject = (value) =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * A read, checked; unsound, undefined.
 * @param {unknown} raw
 * @returns {LedgerRead | undefined}
 */
function readOf(raw) {
  if (!isObject(raw) || typeof raw.tool !== 'string' || !TOOL.test(raw.tool))
    return undefined
  if (!Number.isSafeInteger(raw.size) || raw.size < 0 || raw.size > MAX_SIZE)
    return undefined
  return {
    tool: raw.tool,
    ...(isLine(raw.path, MAX_PATH) && { path: raw.path }),
    ...(isLine(raw.command, MAX_COMMAND) && { command: raw.command }),
    size: raw.size,
  }
}

/**
 * An entry, checked; unsound, undefined: its usage a figure the review file
 * takes, its texts one line each.
 * @param {unknown} raw
 * @returns {LedgerEntry | undefined}
 */
function entryOf(raw) {
  if (!isObject(raw) || typeof raw.agent !== 'string' || !AGENT.test(raw.agent))
    return undefined
  if (!Number.isFinite(raw.at) || !Number.isSafeInteger(raw.turn) || raw.turn < 0)
    return undefined
  const usage = readUsage(raw.usage)
  if (!usage) return undefined
  const reads = Array.isArray(raw.reads)
    ? raw.reads.slice(0, MAX_READS).flatMap((one) => readOf(one) ?? [])
    : []
  return {
    at: raw.at,
    agent: raw.agent,
    turn: raw.turn,
    ...(isLine(raw.stage, MAX_STAGE) && { stage: raw.stage }),
    ...(isLine(raw.part, MAX_PART) && { part: raw.part }),
    usage,
    ...(reads.length > 0 && { reads }),
  }
}

/**
 * Agent `agent`'s turns appended to review `dir`'s ledger, under the file's
 * lock, each checked and filed under that name. Refused, with why, for an
 * agent whose run file a reset removed since (its turns went with it) and
 * past MAX_LEDGER, which the ledger is read whole within.
 * @param {string} dir
 * @param {string} agent Its run file's name.
 * @param {unknown[]} entries
 * @returns {Promise<{ written: number, refused?: string }>}
 */
export async function appendLedger(dir, agent, entries) {
  if (!AGENT.test(agent)) return { written: 0, refused: `${agent} is no agent's name` }
  const lines = entries.flatMap((raw) => {
    const entry = entryOf(isObject(raw) ? { ...raw, agent } : raw)
    return entry ? [`${JSON.stringify(entry)}\n`] : []
  })
  if (!lines.length) return { written: 0 }
  if (await wasReset(dir, agent))
    return {
      written: 0,
      refused: `${agent}'s run file is gone: the review was reset since`,
    }
  const file = ledgerPath(dir)
  const text = lines.join('')
  await mkdir(path.dirname(file), { recursive: true })
  return withFileLock(file, async () => {
    const handle = await open(file, 'a')
    try {
      const { size } = await handle.stat()
      if (size + Buffer.byteLength(text) > MAX_LEDGER)
        return { written: 0, refused: `the ledger would pass ${MAX_LEDGER} bytes` }
      await handle.appendFile(text)
      return { written: lines.length }
    } finally {
      await handle.close()
    }
  })
}

/**
 * Whether a reset removed agent `agent`'s run file. A cleaning's agent has
 * none in the review: its cleaning, which a reset leaves, records it.
 * @param {string} dir
 * @param {string} agent
 */
async function wasReset(dir, agent) {
  if (agent.startsWith('cl-')) return false
  return access(path.join(dir, 'reviewers', `${agent}.jsonl`)).then(
    () => false,
    () => true,
  )
}

/**
 * The review's ledger, every sound line in its order, and how many lines it
 * left out as unsound; none when there is none.
 * @param {string} dir
 * @returns {Promise<{ entries: LedgerEntry[], skipped: number }>}
 */
export async function readLedger(dir) {
  let text
  try {
    text = await readSmall(ledgerPath(dir), MAX_LEDGER)
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return { entries: [], skipped: 0 }
    throw error
  }
  let skipped = 0
  const entries = text.split('\n').flatMap((line) => {
    if (!line.trim()) return []
    let entry
    try {
      entry = entryOf(JSON.parse(line))
    } catch {
      entry = undefined
    }
    if (!entry) skipped += 1
    return entry ?? []
  })
  return { entries, skipped }
}
