// The Metrics screen's figures (`GET /api/metrics`): the project's reviews,
// what each spent by kind and by lens, and what its lenses' findings came to.
// Read from the review folders the state keeps, the newest written first and
// bounded, as lib/estimate.mjs reads them; the page sums and filters them. A
// past folder is data a fix's agent could have written: one that cannot be
// read is left out, said once on stderr, never a failure of the page.
import { readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { errorCode } from './errors.mjs'
import { LENS_NAME, sumUsage, tokensOf } from './format.mjs'
import { createStore } from './store.mjs'
import { pastAgents, reviewUsage } from './usage.mjs'

/** @typedef {import('./format.mjs').Usage} Usage */
/** @typedef {import('./format.mjs').State} State */
/** @typedef {Usage & { tokens: number }} Shown */
/**
 * One lens a review ran: its reviewer's and its verifiers' figures, null when
 * none reported; `landed` its findings, those its verifier removed included;
 * `confirmed` those standing that a verifier confirmed (all of them, in a
 * review not verified); `kept` those fixed, posted or moved; `dropped` those
 * removed by their verifier or dropped by the reviewer; `verified` those a
 * verifier ran on.
 * @typedef {{ name: string, files?: number, reviewer: Shown | null, verifiers: Shown | null, landed: number, confirmed: number, kept: number, dropped: number, verified: number }} MetricsLens
 */
/**
 * One review, as the Metrics screen reads it. `kinds` holds what a reset
 * removed too, so the kinds sum to `total`. `notReported`: its agents that
 * reported no figure.
 * @typedef {{ id: string, title: string, createdAt: string, current: boolean, group: string | null, battle: { a: string, b: string } | null, process: boolean, status: string, stopped: boolean, verify: boolean, total: Shown | null, kinds: { kind: string, agents: number, usage: Shown | null }[], notReported: number, lenses: MetricsLens[] }} MetricsReview
 */
/** @typedef {{ reviews: MetricsReview[], scanned: number, skipped: number }} Metrics */

/** The most review folders read: the last written. */
export const SCANNED = 30
/** A file past this size is not read: no review's file is that large. */
const MAX_FILE = 16 * 1024 * 1024
const KEPT = new Set(['fixed', 'posted', 'moved'])

/** What was said of unreadable folders: once each, not at every open. */
const said = new Set()

/** @param {string} line */
function say(line) {
  if (said.has(line)) return
  said.add(line)
  console.error(`tranchant metrics: ${line}`)
}

/** Why a read failed, in a few words. @param {unknown} error */
const why = (error) => {
  const code = errorCode(error)
  if (typeof code === 'string') return code
  return error instanceof Error ? error.message : String(error)
}

/** @param {Usage | null | undefined} usage @returns {Shown | null} */
const shown = (usage) => (usage ? { ...usage, tokens: tokensOf(usage) } : null)

/**
 * Throws unless every file the store and the sums read in `dir` is a regular
 * file of a sane size: a FIFO or a device would hold the server's answer.
 * @param {string} dir
 */
async function checkFiles(dir) {
  const one = async (/** @type {string} */ file) => {
    const info = await stat(file).catch((error) => {
      if (errorCode(error) === 'ENOENT') return undefined
      throw error
    })
    if (info && (!info.isFile() || info.size > MAX_FILE))
      throw new Error(`${path.relative(dir, file)}: not a file, or larger than 16 MiB`)
  }
  const inside = async (/** @type {string} */ sub, /** @type {string} */ ext) =>
    (await readdir(path.join(dir, sub)).catch(() => []))
      .filter((name) => name.endsWith(ext))
      .map((name) => path.join(dir, sub, name))
  const files = [
    path.join(dir, 'review.json'),
    path.join(dir, 'decisions.json'),
    path.join(dir, 'usage.json'),
    ...(await inside('findings', '.json')),
    ...(await inside('reviewers', '.jsonl')),
  ]
  for (const file of files) await one(file)
}

/**
 * One review's figures.
 * @param {string} dir
 * @param {boolean} current Whether it is the review the server serves.
 * @param {number} since When the serving session started, in ms.
 * @returns {Promise<MetricsReview | undefined>} Undefined when it ran no agent and reported nothing.
 */
async function readOne(dir, current, since) {
  await checkFiles(dir)
  const { review, decisions } = await createStore(dir).readAll()
  const usage = await reviewUsage(dir, {
    review,
    decisions: decisions.findings,
    since,
  })
  const agents = await pastAgents(dir)
  const standing = new Set(review.findings.map((one) => one.id))
  const stateOf = (/** @type {string} */ id) => decisions.findings[id]?.state ?? 'open'
  const figures = new Map(usage.lenses.map((one) => [one.lens, one]))
  const planned = (review.lenses ?? []).filter((one) => LENS_NAME.test(one.name))
  const names = [...new Set([...planned.map((one) => one.name), ...figures.keys()])]
  const verify = review.verify === true
  /** @type {MetricsLens[]} */
  const lenses = names.map((name) => {
    const own = review.findings.filter((one) => one.lens === name)
    const checked = new Set(
      agents.flatMap((one) =>
        one.kind === 'verifiers' && one.lens === name && one.finding ? [one.finding] : [],
      ),
    )
    const removed = [...checked].filter((id) => !standing.has(id)).length
    const files = planned.find((one) => one.name === name)?.files
    const figure = figures.get(name)
    return {
      name,
      ...(Number.isSafeInteger(files) && { files }),
      reviewer: figure?.reviewer ?? null,
      verifiers: figure?.verifiers ?? null,
      landed: own.length + removed,
      confirmed: own.filter((one) => !verify || one.verified === true).length,
      kept: own.filter((one) => KEPT.has(stateOf(one.id))).length,
      dropped: removed + own.filter((one) => stateOf(one.id) === 'dropped').length,
      verified: checked.size,
    }
  })
  const reset = usage.reset?.kinds ?? []
  const kinds = [...new Set([...usage.kinds, ...reset].map((one) => one.kind))].map(
    (kind) => {
      const parts = [
        ...usage.kinds.filter((one) => one.kind === kind),
        ...reset.filter((one) => one.kind === kind),
      ]
      return {
        kind,
        agents: parts.reduce((sum, one) => sum + one.agents, 0),
        usage: shown(sumUsage(parts.map((one) => one.usage ?? undefined))),
      }
    },
  )
  if (!usage.total && !lenses.length) return undefined
  return {
    id: path.basename(dir),
    title: review.title ?? '',
    createdAt: review.createdAt,
    current,
    group: review.group ?? null,
    battle: review.battle ? { a: review.battle.a, b: review.battle.b } : null,
    process: !!review.process,
    status: review.status ?? 'complete',
    stopped: !!review.stopped,
    verify,
    total: usage.total,
    kinds,
    notReported: usage.notReported.length,
    lenses,
  }
}

/**
 * The project's reviews, the oldest first: at most SCANNED, the last written.
 * @param {string} dir The review the server serves: its folder's siblings are the others.
 * @param {{ since: number }} options
 * @returns {Promise<Metrics>}
 */
export async function projectMetrics(dir, { since }) {
  const root = path.dirname(dir)
  const names = await readdir(root).catch((error) => {
    say(`${root}: ${why(error)}, no review read`)
    return []
  })
  const stamped = await Promise.all(
    names.map((name) =>
      stat(path.join(root, name, 'review.json')).then(
        (info) =>
          info.isFile() ? { dir: path.join(root, name), at: info.mtimeMs } : undefined,
        () => undefined,
      ),
    ),
  )
  const newest = stamped
    .flatMap((one) => (one ? [one] : []))
    .toSorted((a, b) => b.at - a.at)
    .slice(0, SCANNED)
  let skipped = 0
  const read = await Promise.all(
    newest.map((one) =>
      readOne(one.dir, path.resolve(one.dir) === path.resolve(dir), since).catch(
        (error) => {
          skipped += 1
          say(`${one.dir}: ${why(error)}, left out`)
          return undefined
        },
      ),
    ),
  )
  return {
    reviews: read
      .flatMap((one) => (one ? [one] : []))
      .toSorted((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)),
    scanned: newest.length,
    skipped,
  }
}
