// What a review waiting to start should spend, from the project's past
// reviews (Ready to start the review's Tokens fact and its rows' `~`). Per
// lens: the median of its reviewer's tokens per changed file it read over its
// last runs, times the files it reads now, plus its verifications' median
// times its median findings; plus the summary's median. No history file: the
// review folders the state keeps are the history, read bounded. A past
// folder is data a fix's agent could have written: one that cannot be read
// is left out, said once on stderr, never a failure of the page. The same
// scan gives Settings › Lenses each lens's average over its last reviews, and
// the home's panel what a request's review would spend before it is started.
import { readdir } from 'node:fs/promises'
import path from 'node:path'
import { errorCode, why } from './errors.mjs'
import { readSmall, sizeOf } from './files.mjs'
import { LENS_NAME, sumUsage, tokensOf } from './format.mjs'
import { pastAgents } from './usage.mjs'
import { reviewRoots } from './worktrees.mjs'

/** @typedef {import('./format.mjs').Usage} Usage */
/**
 * What one past review spent on one lens: `reviewer` its reviewer's tokens,
 * none when one of its reviewer's runs reported no whole figure;
 * `verifications` one per finding whose verifiers all reported one;
 * `findings` the findings it sent to verification, whole or not;
 * `confirmed` those of its findings a verifier confirmed; `verified` whether
 * every finding it landed had its verification whole, those still queued at
 * a stop included.
 * @typedef {{ hash: string, files?: number, reviewer?: number, verifications: number[], findings: number, confirmed: number, verified: boolean }} PastLens
 */
/**
 * `complete`: its status says so and no stop cut it; a review cut or still
 * under way says little of what a lens costs. `verify`: its findings went to
 * verifiers. `group` the group it ran, `process` whether it ran the group's
 * process; `spent` what its review agents spent, when each reported a whole
 * figure (a fix or a discussion is no part of a review's cost).
 * @typedef {{ id: string, createdAt: number, complete: boolean, verify: boolean, recorded: boolean, summary?: number, group?: string, process: boolean, spent?: number, lenses: Map<string, PastLens> }} PastReview
 */
/**
 * What `/api/review` answers as `estimate` while a review waits: `recorded`
 * whether a past review of the project recorded its tokens; `summary` the
 * summary agent's median, null with none; `lenses` only those with a past
 * run, `tokens` for the files they read now. `reviews`: the past reviews
 * (folder names) a figure comes from, so the page counts those of the
 * lenses on.
 * @typedef {{ tokens: number, reviews: string[] }} Part
 * @typedef {{ recorded: boolean, summary: Part | null, lenses: (Part & { name: string, perFile: number, runs: number })[] }} Estimate
 */

/**
 * A lens's average over its last reviews, as Settings › Lenses says it:
 * `tokens` its reviewer's and its verifications', `confirmed` its findings
 * a verifier confirmed (to two decimals: the page divides by it), a review;
 * `runs` the reviews averaged.
 * @typedef {{ tokens: number, confirmed: number, runs: number }} LensHistory
 */

/** The agents a review runs before its findings are settled. */
const REVIEW_KINDS = new Set(['summary', 'reviewers', 'process', 'verifiers'])
/** The most past reviews read: the last written. */
const SCANNED = 20
/** The runs of a lens its medians are taken over. */
const RUNS = 5
/** The reviews a lens's average in Settings is taken over. */
const AVERAGED = 10
/** The most findings of a past review read: a review lands a few dozen. */
const MAX_FINDINGS = 1000
/** A finding's file past this size is not read: one is a few KiB, and the scan runs on every Settings load. */
const MAX_FINDING = 256 * 1024
/** The most an estimate says, as readUsage caps a count. */
const MAX_TOKENS = 1e12

/** A past review's sums, by folder, kept while its review.json and run files stay the same. @type {Map<string, { stamp: string, past: PastReview | undefined }>} */
const cache = new Map()
/** What was said of unreadable folders: once each, not at every poll. */
const said = new Set()

/** @param {string} line */
function say(line) {
  if (said.has(line)) return
  said.add(line)
  console.error(`tranchant estimate: ${line}`)
}

/** The middle value, or the mean of the two middle ones; none of nothing. */
export function median(/** @type {number[]} */ values) {
  if (!values.length) return undefined
  const sorted = values.toSorted((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2
    ? (sorted[mid] ?? 0)
    : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
}

/**
 * Agents' tokens summed, when every one of them reported a whole figure.
 * @param {{ usage?: Usage }[]} agents
 */
function whole(agents) {
  if (!agents.length || agents.some((one) => !one.usage || one.usage.partial))
    return undefined
  return tokensOf(sumUsage(agents.map((one) => one.usage)))
}

/** The files of a past review's folder `sub`, sorted; none when it has no such folder. */
export async function filesOf(
  /** @type {string} */ dir,
  /** @type {string} */ sub,
  /** @type {string} */ ext,
) {
  const names = await readdir(path.join(dir, sub)).catch((error) => {
    if (errorCode(error) === 'ENOENT') return []
    throw error
  })
  return names.filter((name) => name.endsWith(ext)).toSorted()
}

/**
 * By lens, the ids of a past review's findings that stand, and those of them
 * confirmed: a removed one has no file left. A finding names its lens by
 * `lens` alone. Undefined when one cannot be read: its tokens still count for
 * the estimate, its averages are unknown.
 * @param {string} dir
 */
async function standingOf(dir) {
  try {
    return await readStanding(dir)
  } catch (error) {
    say(
      `${dir}: a finding cannot be read (${why(error)}), left out of the lenses' averages`,
    )
    return undefined
  }
}

/** @param {string} dir */
async function readStanding(dir) {
  /** @type {Map<string, { ids: Set<string>, confirmed: number }>} */
  const byLens = new Map()
  const files = (await filesOf(dir, 'findings', '.json')).slice(0, MAX_FINDINGS)
  for (const name of files) {
    /** @type {any} */
    const finding = await readSmall(path.join(dir, 'findings', name), MAX_FINDING)
      .then((text) => JSON.parse(text))
      .catch((error) => {
        // Removed since the listing: it stands no more. Anything else leaves the review out.
        if (errorCode(error) === 'ENOENT') return undefined
        throw error
      })
    if (
      !finding ||
      typeof finding !== 'object' ||
      typeof finding.id !== 'string' ||
      typeof finding.lens !== 'string'
    )
      continue
    const lens = byLens.get(finding.lens) ?? { ids: new Set(), confirmed: 0 }
    lens.ids.add(finding.id)
    if (finding.verified === true) lens.confirmed += 1
    byLens.set(finding.lens, lens)
  }
  return byLens
}

/**
 * One past review's sums, read from review.json, its run files' `end`
 * steps and its findings; undefined when it ran neither a lens nor a
 * process, or its review.json is unsound.
 * @param {string} dir
 * @returns {Promise<PastReview | undefined>}
 */
async function readPast(dir) {
  /** @type {any} */
  const review = JSON.parse(await readSmall(path.join(dir, 'review.json')))
  const createdAt = Date.parse(review?.createdAt)
  const process = !!review?.process && typeof review.process === 'object'
  const ran = Array.isArray(review?.lenses) ? review.lenses : []
  // A process may run no lens of its group's: its reviews are still its estimate's past.
  if (!Number.isFinite(createdAt) || (!ran.length && !process)) return undefined
  const agents = await pastAgents(dir)
  const verify = review.verify === true
  const standing = await standingOf(dir)
  const of = (/** @type {string} */ kind, /** @type {string} */ lens) =>
    agents.filter((one) => one.kind === kind && one.lens === lens)
  /** @type {Map<string, PastLens>} */
  const lenses = new Map()
  for (const lens of ran) {
    if (
      typeof lens?.name !== 'string' ||
      !LENS_NAME.test(lens.name) ||
      typeof lens.hash !== 'string'
    )
      continue
    /** @type {Map<string, { usage?: Usage }[]>} */
    const byFinding = new Map()
    for (const one of of('verifiers', lens.name))
      if (one.finding)
        byFinding.set(one.finding, [...(byFinding.get(one.finding) ?? []), one])
    const reviewer = whole(of('reviewers', lens.name))
    const own = standing?.get(lens.name)
    const verifications = [...byFinding.values()].map((runs) => whole(runs))
    lenses.set(lens.name, {
      hash: lens.hash,
      ...(Number.isSafeInteger(lens.files) && { files: lens.files }),
      ...(reviewer !== undefined && { reviewer }),
      verifications: verifications.flatMap((tokens) =>
        tokens === undefined ? [] : [tokens],
      ),
      findings: byFinding.size,
      confirmed: own?.confirmed ?? 0,
      // A finding whose verifier never ran (queued at a stop, lost) has no run file: its cost is missing too.
      verified:
        !!standing &&
        verifications.every((tokens) => tokens !== undefined) &&
        (!verify || [...(own?.ids ?? [])].every((id) => byFinding.has(id))),
    })
  }
  const summary = whole(agents.filter((one) => one.kind === 'summary'))
  const spent = whole(agents.filter((one) => REVIEW_KINDS.has(one.kind)))
  return {
    id: path.basename(dir),
    createdAt,
    complete:
      (review.status === undefined || review.status === 'complete') && !review.stopped,
    verify,
    recorded: agents.some((one) => one.usage),
    ...(summary !== undefined && { summary }),
    ...(typeof review.group === 'string' &&
      LENS_NAME.test(review.group) && { group: review.group }),
    process,
    ...(spent !== undefined && { spent }),
    lenses,
  }
}

/**
 * One past review, from the cache while its files stay the same: a completed
 * review is read once.
 * @param {string} dir
 * @param {string} head review.json's stamp.
 */
async function pastReview(dir, head) {
  const runs = path.join(dir, 'reviewers')
  const files = await Promise.all(
    (await filesOf(dir, 'reviewers', '.jsonl')).map(
      async (name) => `${name}=${(await sizeOf(path.join(runs, name))).stamp}`,
    ),
  )
  // A verifier confirms a finding, or removes it, in its file: the sums change with it.
  const found = await Promise.all(
    // A findings folder that cannot be listed: standingOf says it, the tokens still count.
    (await filesOf(dir, 'findings', '.json').catch(() => []))
      .slice(0, MAX_FINDINGS)
      .map((name) =>
        sizeOf(path.join(dir, 'findings', name)).then(
          (info) => `findings/${name}=${info.stamp}`,
          // Unreadable: standingOf says it; the stamp changes once the file does.
          () => `findings/${name}=?`,
        ),
      ),
  )
  const stamp = [head, ...files, ...found].join('\n')
  const kept = cache.get(dir)
  if (kept?.stamp === stamp) return kept.past
  try {
    const past = await readPast(dir)
    cache.set(dir, { stamp, past })
    return past
  } catch (error) {
    // Unsound as it stands: not read again until it changes.
    cache.set(dir, { stamp, past: undefined })
    throw error
  }
}

/**
 * The project's past reviews that ran lenses or a process before `before`, the newest
 * first: at most SCANNED read, the last written.
 * @param {string} dir A review of the project, the one waiting to start for an estimate.
 * @param {number} before In ms: a past review was created before.
 * @param {boolean} [mine] Whether `dir` is one of them: never for its own estimate.
 */
async function pastReviews(dir, before, mine = false) {
  // A request's review lies in its worktree's folder: the checkout's and its worktrees' are the project's too.
  return pastIn(await reviewRoots(dir), path.dirname(dir), before, mine ? undefined : dir)
}

/**
 * The past reviews that lie in `roots` and ran lenses or a process before `before`, the
 * newest first, at most SCANNED read.
 * @param {string[]} roots
 * @param {string} own The root whose absence is said.
 * @param {number} before
 * @param {string} [skip] A review left out: the one waiting to start.
 */
async function pastIn(roots, own, before, skip) {
  const names = (
    await Promise.all(
      roots.map((root) =>
        readdir(root).then(
          (found) => found.map((name) => path.join(root, name)),
          (error) => {
            if (root === own || errorCode(error) !== 'ENOENT')
              say(`${root}: ${why(error)}, no past review read`)
            return []
          },
        ),
      ),
    )
  ).flat()
  const stamped = await Promise.all(
    names
      .filter((one) => one !== skip)
      .map((one) =>
        sizeOf(path.join(one, 'review.json')).then(
          (info) => ({ dir: one, ...info }),
          (error) => {
            const code = errorCode(error)
            if (code !== 'ENOENT' && code !== 'ENOTDIR')
              say(`${one}: ${why(error)}, left out`)
            return undefined
          },
        ),
      ),
  )
  const newest = stamped
    .flatMap((one) => (one ? [one] : []))
    .toSorted((a, b) => b.at - a.at)
    .slice(0, SCANNED)
  const kept = new Set(newest.map((one) => one.dir))
  for (const one of cache.keys())
    if (roots.includes(path.dirname(one)) && !kept.has(one)) cache.delete(one)
  const read = await Promise.all(
    newest.map((one) =>
      pastReview(one.dir, one.stamp).catch((error) => {
        say(`${one.dir}: ${why(error)}, left out`)
        return undefined
      }),
    ),
  )
  return read
    .flatMap((one) => (one && one.createdAt < before ? [one] : []))
    .toSorted((a, b) => b.createdAt - a.createdAt)
}

/**
 * A lens's last runs that count, the newest first: the same prompt as now
 * (its hash; unknown, its last run's), its reviewer whole, and on at least one
 * file.
 * @param {PastReview[]} past
 * @param {string} name
 * @param {string | undefined} hash
 */
function runsOf(past, name, hash) {
  /** @type {{ review: PastReview, lens: PastLens & { files: number, reviewer: number } }[]} */
  const runs = []
  let prompt = hash
  for (const review of past) {
    const lens = review.lenses.get(name)
    if (!lens) continue
    prompt ??= lens.hash
    // Its prompt changed: what ran before says nothing of what runs now, back to it or not.
    if (lens.hash !== prompt) break
    const { files, reviewer } = lens
    if (!files || files < 1 || reviewer === undefined) continue
    runs.push({ review, lens: { ...lens, files, reviewer } })
    if (runs.length === RUNS) break
  }
  return runs
}

const capped = (/** @type {number} */ tokens) => Math.min(Math.round(tokens), MAX_TOKENS)

/** The most files a lens of `review` read: at least one. @param {PastReview} review */
const widestOf = (review) =>
  Math.max(1, ...[...review.lenses.values()].map((one) => one.files ?? 0))

/**
 * The estimate of a review waiting to start, for each of its lenses that
 * reads a changed file, on or off: the page sums those its switches turn on.
 * @param {string} dir The review's folder.
 * @param {{ name: string, files?: number, hash?: string }[]} rows lenses.json's rows.
 * @param {string} createdAt The review's: what was created after is not its past.
 * @returns {Promise<Estimate>}
 */
export async function estimateOf(dir, rows, createdAt) {
  const before = Date.parse(createdAt)
  const past = await pastReviews(dir, Number.isFinite(before) ? before : Infinity)
  if (!past.some((one) => one.recorded))
    return { recorded: false, summary: null, lenses: [] }
  const summaries = past.filter((one) => one.summary !== undefined).slice(0, RUNS)
  const summary = median(summaries.map((one) => one.summary ?? 0))
  /** @type {Estimate['lenses']} */
  const lenses = []
  for (const row of rows) {
    const files = row.files ?? 0
    if (!Number.isSafeInteger(files) || files < 1 || !LENS_NAME.test(row.name)) continue
    const runs = runsOf(past, row.name, row.hash)
    if (!runs.length) continue
    const perFile = median(runs.map((run) => run.lens.reviewer / run.lens.files)) ?? 0
    const verification = median(runs.flatMap((run) => run.lens.verifications)) ?? 0
    const findings = median(runs.map((run) => run.lens.findings)) ?? 0
    lenses.push({
      name: row.name,
      tokens: capped(perFile * files + verification * findings),
      perFile: capped(perFile),
      runs: runs.length,
      reviews: runs.map((run) => run.review.id),
    })
  }
  return {
    recorded: true,
    summary:
      summary === undefined
        ? null
        : { tokens: capped(summary), reviews: summaries.map((one) => one.id) },
    lenses,
  }
}

/**
 * A lens's average over its last AVERAGED complete reviews since its prompt
 * last changed (its hash; unknown, its last run's), verified, its reviewer and
 * every verification whole; null with none.
 * @param {PastReview[]} past
 * @param {string} name
 * @param {string | undefined} hash
 * @returns {LensHistory | null}
 */
function averageOf(past, name, hash) {
  /** @type {{ tokens: number, confirmed: number }[]} */
  const runs = []
  let prompt = hash
  for (const review of past) {
    const lens = review.lenses.get(name)
    if (!lens) continue
    prompt ??= lens.hash
    // The same rule as the estimate's: a prompt changed starts its history over.
    if (lens.hash !== prompt) break
    // A review not verified confirmed nothing: its findings would read as none found.
    if (
      !review.complete ||
      !review.verify ||
      lens.reviewer === undefined ||
      !lens.verified
    )
      continue
    runs.push({
      tokens: lens.reviewer + lens.verifications.reduce((sum, one) => sum + one, 0),
      confirmed: lens.confirmed,
    })
    if (runs.length === AVERAGED) break
  }
  if (!runs.length) return null
  const mean = (/** @type {'tokens' | 'confirmed'} */ key) =>
    runs.reduce((sum, one) => sum + one[key], 0) / runs.length
  return {
    tokens: capped(mean('tokens')),
    confirmed: Math.round(mean('confirmed') * 100) / 100,
    runs: runs.length,
  }
}

/**
 * Each lens's average in the project's reviews, in `lenses`' order: Settings
 * › Lenses. The review the page serves counts once it is complete.
 * @param {string} dir A review of the project: its folder's siblings are the others.
 * @param {{ name: string, hash?: string }[]} lenses
 * @returns {Promise<(LensHistory | null)[]>}
 */
export async function lensHistories(dir, lenses) {
  const past = await pastReviews(dir, Infinity, true)
  return lenses.map((one) =>
    LENS_NAME.test(one.name) ? averageOf(past, one.name, one.hash) : null,
  )
}

/**
 * What a set of lenses would spend on a request not yet reviewed: `tokens`,
 * from `reviews` past reviews of the project; `missing` the lenses with no
 * past run that counts (runsOf), left out of the figure.
 * @typedef {{ tokens: number, reviews: number, missing: string[] }} Ahead
 */

/**
 * What a review of a request would spend with each set of lenses the home's
 * panel offers, from the project's past reviews in `roots` (its checkout's
 * and its worktrees', lib/worktrees.mjs's checkoutRoots): a set of lenses, each lens's median per changed file times the
 * share of the files it read in its past reviews times the request's
 * changed files (unknown, its own past runs' median files) plus its
 * verifications, and the summary's median; a group's process, the median of
 * what its past complete reviews spent, whatever their size. null for a set
 * no past review tells of.
 * @param {string[]} roots
 * @param {{ key: string, lenses: string[], process?: string }[]} sets `process`: the group whose process runs.
 * @param {number | undefined} files The request's changed files, when the forge gave them.
 * @returns {Promise<Record<string, Ahead | null>>}
 */
export async function estimateAhead(roots, sets, files) {
  // No root is said missing: a project with no review yet has none.
  const past = await pastIn(roots, '', Infinity)
  const recorded = past.some((one) => one.recorded)
  const summaries = past.filter((one) => one.summary !== undefined).slice(0, RUNS)
  const summary = median(summaries.map((one) => one.summary ?? 0)) ?? 0
  /** @param {{ lenses: string[], process?: string }} set @returns {Ahead | null} */
  const aheadOf = (set) => {
    if (!recorded) return null
    if (set.process !== undefined) {
      const runs = past
        .filter(
          (one) =>
            one.group === set.process &&
            one.process &&
            one.complete &&
            one.spent !== undefined,
        )
        .slice(0, RUNS)
      if (!runs.length) return null
      return {
        tokens: capped(median(runs.map((one) => one.spent ?? 0)) ?? 0),
        reviews: runs.length,
        missing: [],
      }
    }
    let tokens = 0
    /** @type {Set<string>} */
    const reviews = new Set()
    /** @type {string[]} */
    const missing = []
    for (const name of set.lenses) {
      const runs = LENS_NAME.test(name) ? runsOf(past, name, undefined) : []
      if (!runs.length) {
        missing.push(name)
        continue
      }
      const perFile = median(runs.map((run) => run.lens.reviewer / run.lens.files)) ?? 0
      // A lens reads the files its paths match: its share of a past change, the widest lens's count standing for that change's.
      const share = median(runs.map((run) => run.lens.files / widestOf(run.review))) ?? 1
      const read =
        files !== undefined && Number.isSafeInteger(files) && files > 0
          ? Math.max(1, Math.round(share * files))
          : (median(runs.map((run) => run.lens.files)) ?? 0)
      const verification = median(runs.flatMap((run) => run.lens.verifications)) ?? 0
      const findings = median(runs.map((run) => run.lens.findings)) ?? 0
      tokens += perFile * read + verification * findings
      for (const run of runs) reviews.add(run.review.id)
    }
    if (!reviews.size) return null
    return { tokens: capped(tokens + summary), reviews: reviews.size, missing }
  }
  return Object.fromEntries(sets.map((set) => [set.key, aheadOf(set)]))
}
