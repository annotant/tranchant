// The Metrics screen's figures (`GET /api/metrics`): the project's reviews,
// read as lib/estimate.mjs reads them. A past folder is data a fix's agent
// could have written: one that cannot be read is left out and counted, said
// once on stderr, never a failure of the page.
import path from 'node:path'
import { errorCode, why } from './errors.mjs'
import { filesOf } from './estimate.mjs'
import { MAX_FILE, readSmall, sizeOf } from './files.mjs'
import { LENS_NAME, parseDecisions, sumUsage, validateEnvelope } from './format.mjs'
import { pastAgents, reviewUsage, shown } from './usage.mjs'
import { reviewRoots } from './worktrees.mjs'

/** @typedef {import('./format.mjs').Usage} Usage */
/** @typedef {import('./format.mjs').Status} Status */
/** @typedef {import('./usage.mjs').Kind} Kind */
/** @typedef {Usage & { tokens: number }} Shown */
/**
 * One lens a review planned or counted. `ran`: its reviewer or a verifier
 * started, or it landed a finding. `reviewer`, `verifiers`: their figures,
 * null when none reported, what a reset removed left out. `landed` its
 * findings, those its verifier removed included; `confirmed` those standing
 * that a verifier confirmed (all of them, in a review not verified); `kept`
 * those of `confirmed` fixed, posted or moved; `verified` those a verifier
 * ran on, and `unconfirmed` those of them it removed or did not confirm.
 * @typedef {{ name: string, files?: number, ran: boolean, reviewer: Shown | null, verifiers: Shown | null, landed: number, confirmed: number, kept: number, verified: number, unconfirmed: number }} MetricsLens
 */
/**
 * A process review's stage, as the Metrics screen averages it: the runner's
 * tokens in it (null when nothing split them), its agents' and how many,
 * and its funnel.
 * @typedef {{ name: string | null, runner: number | null, agents: number, children: number, tokens: number, candidates: number | null, added: number, kept: number }} MetricsStage
 */
/**
 * A process review's spend, split: its total, the runner's before any stage
 * (`setup`), between or after them (`outside`) and not split (`unsplit`),
 * and its stages; lib/split.mjs's, without its agents.
 * @typedef {{ total: number, runner: number | null, splitBy: import('./split.mjs').SplitBy, setup: number | null, outside: number | null, unsplit: number, difference: number, stages: MetricsStage[] }} MetricsProcess
 */
/**
 * One review, as the Metrics screen reads it. `kinds` holds what a reset
 * removed too, so the kinds sum to `total`. `notReported`: its agents that
 * reported no figure. `process`: a process review's split, null otherwise.
 * @typedef {{ id: string, title: string, createdAt: string, current: boolean, group: string | null, battle: { a: string, b: string } | null, status: Status, stopped: boolean, verify: boolean, total: Shown | null, kinds: { kind: Kind, agents: number, usage: Shown | null }[], notReported: number, lenses: MetricsLens[], process: MetricsProcess | null }} MetricsReview
 */
/**
 * `scanned` the folders read, `skipped` those of them left out.
 * @typedef {{ reviews: MetricsReview[], scanned: number, skipped: number }} Metrics
 */

/** The most review folders read: the last written. */
export const SCANNED = 30
/** Folders read at once: each holds a few dozen files. */
const PARALLEL = 4
/** As lib/estimate.mjs caps them: a review lands a few dozen findings of a few KiB. */
const MAX_FINDINGS = 1000
const MAX_FINDING = 256 * 1024
const KEPT = new Set(['fixed', 'posted', 'moved'])

/** A past review's figures, by folder, kept while its files stay the same. @type {Map<string, { stamp: string, review: MetricsReview | undefined }>} */
const cache = new Map()
const said = new Set()

/** @param {string} line */
function say(line) {
  if (said.has(line)) return
  said.add(line)
  console.error(`tranchant metrics: ${line}`)
}

/** A file's stamp; none when it is not there. @param {string} file */
const stampOf = (file) =>
  sizeOf(file).then(
    (info) => info.stamp,
    (error) => {
      if (errorCode(error) === 'ENOENT') return '-'
      throw error
    },
  )

/** A small file's JSON; undefined when it is not there. @param {string} file @param {number} max */
const readJson = (file, max) =>
  readSmall(file, max).then(
    (text) => JSON.parse(text),
    (error) => {
      if (errorCode(error) === 'ENOENT') return undefined
      throw error
    },
  )

/**
 * Its findings, each with its id, its lens and whether a verifier confirmed
 * it: `findings/`, else those still inline in review.json.
 * @param {string} dir
 * @param {string[]} names
 * @param {any} envelope
 * @returns {Promise<{ id: string, lens?: string, verified?: boolean, originAgent?: string }[]>}
 */
async function findingsOf(dir, names, envelope) {
  /** @type {any[]} */
  let read = Array.isArray(envelope.findings) ? envelope.findings : []
  if (names.length) {
    read = []
    // One at a time: each read holds a handle, and a folder may hold a thousand.
    for (const name of names)
      read.push(await readJson(path.join(dir, 'findings', name), MAX_FINDING))
  }
  return read.flatMap((/** @type {any} */ one) =>
    one && typeof one === 'object' && typeof one.id === 'string'
      ? [
          {
            id: one.id,
            ...(typeof one.lens === 'string' && { lens: one.lens }),
            ...(one.verified === true && { verified: true }),
            ...(typeof one.originAgent === 'string' && { originAgent: one.originAgent }),
          },
        ]
      : [],
  )
}

/**
 * A kind's figure, now and before its resets: partial when a part ran agents
 * that reported nothing, as lib/usage.mjs sums one.
 * @param {{ agents: number, usage: Usage | null | undefined }[]} parts
 */
function kindSum(parts) {
  const sum = sumUsage(parts.map((one) => one.usage ?? undefined))
  const missing = parts.some((one) => one.agents > 0 && !one.usage)
  return shown(sum && missing ? { ...sum, partial: true } : sum)
}

/**
 * One review's figures.
 * @param {string} dir
 * @param {string} head review.json's stamp.
 * @param {boolean} current Whether it is the review the server serves: never cached, its agents may be at work.
 * @param {number} since When the serving session started, in ms.
 * @returns {Promise<MetricsReview | undefined>} Undefined when no agent reported a figure and it planned or counted no lens.
 */
async function reviewOf(dir, head, current, since) {
  const found = (await filesOf(dir, 'findings', '.json')).slice(0, MAX_FINDINGS)
  if (current) return readReview(dir, found, current, since)
  const runs = await filesOf(dir, 'reviewers', '.jsonl')
  const stamp = (
    await Promise.all([
      ...['decisions.json', 'usage.json', 'ledger.jsonl', 'process/stages.json'].map(
        (name) => stampOf(path.join(dir, name)),
      ),
      ...runs.map((name) => stampOf(path.join(dir, 'reviewers', name))),
      ...found.map((name) => stampOf(path.join(dir, 'findings', name))),
    ])
  ).join('\n')
  const kept = cache.get(dir)
  if (kept?.stamp === `${head}\n${stamp}`) return kept.review
  const review = await readReview(dir, found, current, since)
  cache.set(dir, { stamp: `${head}\n${stamp}`, review })
  return review
}

/**
 * @param {string} dir
 * @param {string[]} found Its findings' files.
 * @param {boolean} current
 * @param {number} since
 * @returns {Promise<MetricsReview | undefined>}
 */
async function readReview(dir, found, current, since) {
  const envelope = JSON.parse(await readSmall(path.join(dir, 'review.json'), MAX_FILE))
  const problems = validateEnvelope(envelope)
  if (problems.length) throw new Error(`review.json: ${problems[0]}`)
  if (!Number.isFinite(Date.parse(envelope.createdAt)))
    throw new Error('review.json: createdAt is not a date')
  const findings = await findingsOf(dir, found, envelope)
  const text = await readSmall(path.join(dir, 'decisions.json'), MAX_FILE).catch(
    (error) => {
      if (errorCode(error) === 'ENOENT') return undefined
      throw error
    },
  )
  const decisions = text === undefined ? {} : parseDecisions(text).findings
  const usage = await reviewUsage(dir, {
    review: {
      findings,
      project: envelope.project,
      verify: envelope.verify === true,
      ...(envelope.process && { process: envelope.process }),
    },
    decisions,
    since,
  })
  const agents = await pastAgents(dir)
  const standing = new Set(findings.map((one) => one.id))
  const stateOf = (/** @type {string} */ id) => decisions[id]?.state ?? 'open'
  const figures = new Map(usage.lenses.map((one) => [one.lens, one]))
  /** @type {{ name: string, files?: number }[]} */
  const planned = (envelope.lenses ?? []).filter((/** @type {{ name: string }} */ one) =>
    LENS_NAME.test(one.name),
  )
  const names = [...new Set([...planned.map((one) => one.name), ...figures.keys()])]
  const verify = envelope.verify === true
  /** @type {MetricsLens[]} */
  const lenses = names.map((name) => {
    const own = findings.filter((one) => one.lens === name)
    const checked = new Set(
      agents.flatMap((one) =>
        one.kind === 'verifiers' && one.lens === name && one.finding ? [one.finding] : [],
      ),
    )
    const removed = [...checked].filter((id) => !standing.has(id)).length
    const confirmed = own.filter((one) => !verify || one.verified === true)
    const files = planned.find((one) => one.name === name)?.files
    const figure = figures.get(name)
    return {
      name,
      ...(Number.isSafeInteger(files) && { files }),
      ran:
        own.length > 0 ||
        checked.size > 0 ||
        agents.some((one) => one.kind === 'reviewers' && one.lens === name),
      reviewer: figure?.reviewer ?? null,
      verifiers: figure?.verifiers ?? null,
      landed: own.length + removed,
      confirmed: confirmed.length,
      kept: confirmed.filter((one) => KEPT.has(stateOf(one.id))).length,
      verified: checked.size,
      unconfirmed:
        removed +
        own.filter((one) => checked.has(one.id) && one.verified !== true).length,
    }
  })
  const reset = usage.reset?.kinds ?? []
  /** @type {MetricsReview['kinds']} */
  const kinds = [...new Set([...usage.kinds, ...reset].map((one) => one.kind))].map(
    (kind) => {
      const parts = [...usage.kinds, ...reset].filter((one) => one.kind === kind)
      return {
        kind,
        agents: parts.reduce((sum, one) => sum + one.agents, 0),
        usage: kindSum(parts),
      }
    },
  )
  if (!usage.total && !lenses.length) return undefined
  return {
    id: path.basename(dir),
    title: envelope.title ?? '',
    createdAt: envelope.createdAt,
    current,
    group: envelope.group ?? null,
    battle: envelope.battle ? { a: envelope.battle.a, b: envelope.battle.b } : null,
    status: envelope.status ?? 'complete',
    stopped: !!envelope.stopped,
    verify,
    total: usage.total,
    kinds,
    notReported: usage.notReported.length,
    lenses,
    process: usage.process
      ? {
          total: usage.process.total,
          runner: usage.process.runner,
          splitBy: usage.process.splitBy,
          setup: usage.process.setup,
          outside: usage.process.outside,
          unsplit: usage.process.unsplit,
          difference: usage.process.difference,
          stages: usage.process.stages.map((one) => ({
            name: one.name,
            runner: one.runner,
            agents: one.agents,
            children: one.children.length,
            tokens: one.tokens,
            candidates: one.funnel.candidates,
            added: one.funnel.added,
            kept: one.funnel.kept,
          })),
        }
      : null,
  }
}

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
 * The project's reviews, the oldest first: at most SCANNED, the one served and the last written.
 * @param {string} dir The review the server serves: its folder's siblings are the others.
 * @param {{ since: number }} options
 * @returns {Promise<Metrics>}
 */
export async function projectMetrics(dir, { since }) {
  // A request's review lies in its worktree's folder: the checkout's and its worktrees' are the project's too.
  const roots = await reviewRoots(dir)
  let skipped = 0
  /** @param {string} where @param {unknown} error */
  const leaveOut = (where, error) => {
    skipped += 1
    say(`${where}: ${why(error)}, left out`)
    return undefined
  }
  const names = (
    await Promise.all(
      roots.map((root) =>
        filesOf(root, '.', '').then(
          (found) => found.map((name) => path.join(root, name)),
          (/** @type {unknown} */ error) => {
            if (root === path.dirname(dir) || errorCode(error) !== 'ENOENT')
              say(`${root}: ${why(error)}, no review read`)
            return []
          },
        ),
      ),
    )
  ).flat()
  const stamped = await Promise.all(
    names.map((one) =>
      sizeOf(path.join(one, 'review.json')).then(
        (info) => ({ dir: one, ...info }),
        (error) => {
          const code = errorCode(error)
          return code === 'ENOENT' || code === 'ENOTDIR'
            ? undefined
            : leaveOut(one, error)
        },
      ),
    ),
  )
  const served = path.resolve(dir)
  const listed = stamped
    .flatMap((one) => (one ? [one] : []))
    .toSorted((a, b) => b.at - a.at)
  const own = listed.find((one) => path.resolve(one.dir) === served)
  const others = listed.filter((one) => one !== own)
  const newest = own ? [own, ...others.slice(0, SCANNED - 1)] : others.slice(0, SCANNED)
  const kept = new Set(newest.map((one) => one.dir))
  for (const one of cache.keys())
    if (roots.includes(path.dirname(one)) && !kept.has(one)) cache.delete(one)
  const unreadable = skipped
  const read = await inTurns(newest, (one) =>
    reviewOf(one.dir, one.stamp, one === own, since).catch((error) =>
      leaveOut(one.dir, error),
    ),
  )
  return {
    reviews: read
      .flatMap((one) => (one ? [one] : []))
      .toSorted((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)),
    scanned: newest.length + unreadable,
    skipped,
  }
}
