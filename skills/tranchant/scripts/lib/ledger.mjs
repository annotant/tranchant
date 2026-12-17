// A review's ledger of turns (ledger.jsonl, beside review.json): one line per
// response of a review agent, what it spent and what it read since the one
// before, which the hooks write at the agent's end. Described in
// docs/review-file.md.
import { appendFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { errorCode } from './errors.mjs'
import { withFileLock } from './filelock.mjs'
import { readSmall } from './files.mjs'
import { isLine, readUsage } from './format.mjs'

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
const MAX_STAGE = 160
const MAX_PART = 40
const MAX_PATH = 400
const MAX_COMMAND = 200
/** A turn reads a few dozen results at most: past these, the rest go unrecorded. */
const MAX_READS = 64
const MAX_SIZE = 1e10
/** A review's agents take a few thousand turns at most. */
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
 * Appends agent `agent`'s entries, each checked, the unsound left out, under
 * the ledger's lock. Answers how many were written.
 * @param {string} dir
 * @param {string} agent Its run file's name: every entry is filed under it.
 * @param {unknown[]} entries
 */
export async function appendLedger(dir, agent, entries) {
  if (!AGENT.test(agent)) return 0
  const lines = entries.flatMap((raw) => {
    const entry = entryOf(isObject(raw) ? { ...raw, agent } : raw)
    return entry ? [`${JSON.stringify(entry)}\n`] : []
  })
  if (!lines.length) return 0
  const file = ledgerPath(dir)
  await mkdir(path.dirname(file), { recursive: true })
  await withFileLock(file, () => appendFile(file, lines.join('')))
  return lines.length
}

/**
 * The review's ledger, every sound line in its order; none when there is none.
 * @param {string} dir
 * @returns {Promise<LedgerEntry[]>}
 */
export async function readLedger(dir) {
  let text
  try {
    text = await readSmall(ledgerPath(dir), MAX_LEDGER)
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return []
    throw error
  }
  return text.split('\n').flatMap((line) => {
    if (!line.trim()) return []
    try {
      return entryOf(JSON.parse(line)) ?? []
    } catch {
      return []
    }
  })
}
