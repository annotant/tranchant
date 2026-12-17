// The Metrics screen's figures, across the project's reviews: the server reads
// each review (`/api/metrics`); this filters them, sums them and words them.
// Pure, so it is tested alone.
import { type Usage, type UsageKind } from './domain'
import { RUNNER_LINES } from './split'
import { formatTokens } from './tokens'

/** As lib/metrics.mjs's MetricsLens says: `kept` ⊆ `confirmed` ⊆ `landed`, `unconfirmed` ⊆ `verified`. */
export interface MetricsLens {
  name: string
  files?: number
  ran: boolean
  reviewer: Usage | null
  verifiers: Usage | null
  landed: number
  confirmed: number
  kept: number
  verified: number
  unconfirmed: number
}

/** As lib/metrics.mjs's MetricsStage says: a process review's stage, its tokens and its funnel. */
interface MetricsStage {
  name: string | null
  runner: number | null
  agents: number
  children: number
  tokens: number
  candidates: number | null
  added: number
  kept: number
}

/** As lib/metrics.mjs's MetricsProcess says: a process review's spend, split. */
interface MetricsProcess {
  total: number
  runner: number | null
  splitBy: 'marks' | 'ledger' | 'none'
  setup: number | null
  outside: number | null
  unsplit: number
  difference: number
  stages: MetricsStage[]
}

export interface MetricsReview {
  id: string
  title: string
  createdAt: string
  /** The review this page serves. */
  current: boolean
  group: string | null
  battle: { a: string; b: string } | null
  status: 'preparing' | 'reviewing' | 'complete' | 'refused'
  stopped: boolean
  verify: boolean
  total: Usage | null
  /** What a reset removed included: they sum to `total`. */
  kinds: { kind: UsageKind; agents: number; usage: Usage | null }[]
  notReported: number
  lenses: MetricsLens[]
  /** A process review's split; null otherwise, absent from older servers. */
  process?: MetricsProcess | null
}

/** What `GET /api/metrics` answers: the reviews the oldest first, the folders read and those left out. */
export interface MetricsPayload {
  reviews: MetricsReview[]
  scanned: number
  skipped: number
}

/** `none`: lenses picked one by one. */
export type GroupKey = 'all' | 'none' | 'battle' | `group:${string}`

export interface GroupOption {
  key: GroupKey
  label: string
}

function median(values: readonly number[]) {
  if (!values.length) return undefined
  const sorted = values.toSorted((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2
    ? (sorted[mid] ?? 0)
    : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
}

const groupKey = (review: MetricsReview): GroupKey =>
  review.group ? `group:${review.group}` : review.battle ? 'battle' : 'none'

/** Every review, then each group a review ran, then battles and lenses alone. */
export function groupOptions(reviews: readonly MetricsReview[]): GroupOption[] {
  const keys = new Set(reviews.map(groupKey))
  const groups = [
    ...new Set(reviews.flatMap((one) => (one.group ? [one.group] : []))),
  ].toSorted()
  return [
    { key: 'all', label: 'All reviews' },
    ...groups.map((name): GroupOption => ({ key: `group:${name}`, label: name })),
    ...(keys.has('battle') ? [{ key: 'battle' as const, label: 'Battles' }] : []),
    ...(keys.has('none') ? [{ key: 'none' as const, label: 'Lenses, no group' }] : []),
  ]
}

export function pickReviews(
  reviews: readonly MetricsReview[],
  { group, last }: { group: GroupKey; last: number },
) {
  const of = group === 'all' ? reviews : reviews.filter((one) => groupKey(one) === group)
  return of.slice(-last)
}

function groupLabel(review: MetricsReview) {
  if (review.group) return review.group
  if (review.battle) return `battle · ${review.battle.a} vs ${review.battle.b}`
  return 'lenses, no group'
}

/** A floor: a part partial or not reported. */
const floorOf = (usage: Usage | null | undefined) => !usage || !!usage.partial

/** `at least 2.90M` when the figure is a floor. */
const amount = (tokens: number, floor: boolean) =>
  `${floor ? 'at least ' : ''}${formatTokens(Math.round(tokens))}`

/** The share of the input read from the cache, in percent; null with no input. */
export function cacheShareOf(figures: readonly (Usage | null | undefined)[]) {
  let read = 0
  let all = 0
  for (const usage of figures)
    for (const one of usage?.models ?? []) {
      read += one.cacheRead
      all += one.input + one.cacheRead + one.cacheWrite
    }
  return all ? Math.round((read / all) * 100) : null
}

const tokens = (usage: Usage | null | undefined) => usage?.tokens ?? 0

/** Its verifiers' figure is a floor: partial, or findings sent to verifiers that reported none. */
const verifiersFloor = (lens: MetricsLens, verify: boolean) =>
  !!lens.verifiers?.partial || (verify && lens.landed > 0 && !lens.verifiers)

const lensFloor = (lens: MetricsLens, verify: boolean) =>
  floorOf(lens.reviewer) || verifiersFloor(lens, verify)

export interface Overview {
  reviews: string
  /** Complete, stopped and under way. */
  reviewsNote: string
  tokens: string
  /** `≈ $41.20`, when every review that reported is priced. */
  usd?: string
  median: string
  cache: string
  perKept: string
  perKeptNote: string
}

/** Its total is a floor: partial, or an agent of it reported nothing. */
const reviewFloor = (review: MetricsReview) =>
  !!review.total?.partial || review.notReported > 0

const settled = (review: MetricsReview) =>
  review.stopped || review.status === 'complete' || review.status === 'refused'

export function overviewOf(reviews: readonly MetricsReview[]): Overview {
  const totals = reviews.flatMap((one) => (one.total ? [one.total] : []))
  const sum = totals.reduce((all, one) => all + one.tokens, 0)
  const floor = reviews.some(reviewFloor)
  const priced = totals.length > 0 && totals.every((one) => one.usd !== undefined)
  const usd = totals.reduce((all, one) => all + (one.usd ?? 0), 0)
  const stopped = reviews.filter((one) => one.stopped).length
  const refused = reviews.filter((one) => !one.stopped && one.status === 'refused').length
  const going = reviews.filter((one) => !settled(one)).length
  const complete = reviews.length - stopped - refused - going
  const runs = reviews.flatMap((review) =>
    review.lenses.filter((lens) => lens.ran).map((lens) => ({ review, lens })),
  )
  const kept = runs.reduce((all, { lens }) => all + lens.kept, 0)
  const landed = runs.reduce((all, { lens }) => all + lens.landed, 0)
  const lensTokens = runs.reduce(
    (all, { lens }) => all + tokens(lens.reviewer) + tokens(lens.verifiers),
    0,
  )
  const lensesFloor = runs.some(({ review, lens }) => lensFloor(lens, review.verify))
  const middle = median(totals.map((one) => one.tokens))
  const cache = cacheShareOf(totals)
  return {
    reviews: String(reviews.length),
    reviewsNote: [
      `${complete} complete`,
      ...(stopped ? [`${stopped} stopped`] : []),
      ...(refused ? [`${refused} refused`] : []),
      ...(going ? [`${going} under way`] : []),
    ].join(', '),
    tokens: totals.length ? amount(sum, floor) : '—',
    ...(priced && { usd: `≈ $${usd.toFixed(2)}` }),
    median: middle === undefined ? '—' : amount(middle, floor),
    cache: cache === null ? '—' : `${cache} %`,
    perKept: kept && lensTokens ? amount(lensTokens / kept, lensesFloor) : '—',
    perKeptNote: `${kept} kept of ${landed} landed`,
  }
}

/** The chart's series, in stacking order, bottom first. */
export const SERIES = [
  { key: 'reviewers', label: 'Reviewers', kinds: ['reviewers'] },
  { key: 'verifiers', label: 'Verifiers', kinds: ['verifiers'] },
  { key: 'process', label: 'Process', kinds: ['process'] },
  { key: 'fixes', label: 'Fixes', kinds: ['fixes'] },
  {
    key: 'other',
    label: 'Summary, discussions, cleanings',
    kinds: ['summary', 'discussions', 'cleanings'],
  },
] as const satisfies readonly {
  key: string
  label: string
  kinds: readonly UsageKind[]
}[]

export interface Bar {
  id: string
  date: string
  title: string
  group: string
  current: boolean
  total: string
  /** Its total over the tallest bar's, 0 to 1. */
  height: number
  /** Per series, in SERIES' order: its tokens, and its share of this bar. */
  parts: {
    key: (typeof SERIES)[number]['key']
    tokens: number
    text: string
    share: number
  }[]
}

/** `Dec 15`, in the reader's time zone. */
const dayOf = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

export function barsOf(reviews: readonly MetricsReview[]): Bar[] {
  const tallest = Math.max(0, ...reviews.map((one) => tokens(one.total)))
  return reviews.map((review) => {
    const whole = tokens(review.total)
    const parts = SERIES.map((series) => {
      const part = review.kinds
        .filter((one) => (series.kinds as readonly string[]).includes(one.kind))
        .reduce((all, one) => all + tokens(one.usage), 0)
      return {
        key: series.key,
        tokens: part,
        text: part ? formatTokens(part) : '—',
        share: whole ? part / whole : 0,
      }
    })
    const floor = reviewFloor(review)
    return {
      id: review.id,
      date: dayOf(review.createdAt),
      title: review.title,
      group: groupLabel(review),
      current: review.current,
      total: review.total ? amount(whole, floor) : '—',
      height: tallest ? whole / tallest : 0,
      parts,
    }
  })
}

export type LensSort =
  'runs' | 'perRun' | 'perFile' | 'landed' | 'confirmed' | 'kept' | 'perKept'

export interface LensRow {
  lens: string
  runs: number
  perRun: number | null
  perFile: number | null
  landed: number
  /** Confirmed over the findings a verifier checked, in percent. */
  confirmed: number | null
  /** Kept over confirmed, in percent. */
  kept: number | null
  keptCount: number
  perKept: number | null
  /** Its figures are floors: a part not reported, or partial. */
  floor: boolean
  /** Kept per run, its last 10 runs, the oldest first. */
  spark: number[]
  /** Nothing kept in its last FLAG_RUNS runs in settled reviews. */
  keptNothing: boolean
  verified: number
  notConfirmed: number
  /** Its verifiers' tokens over the findings they checked. */
  perVerified: number | null
}

const SPARK_RUNS = 10
/** The runs a lens needs before "kept nothing" says anything. */
export const FLAG_RUNS = 3

export function lensRowsOf(reviews: readonly MetricsReview[]): LensRow[] {
  const byLens = new Map<string, { review: MetricsReview; lens: MetricsLens }[]>()
  for (const review of reviews)
    for (const lens of review.lenses.filter((one) => one.ran))
      byLens.set(lens.name, [...(byLens.get(lens.name) ?? []), { review, lens }])
  return [...byLens.entries()].map(([name, runs]): LensRow => {
    const spent = runs.reduce(
      (all, { lens }) => all + tokens(lens.reviewer) + tokens(lens.verifiers),
      0,
    )
    const confirmed = runs.reduce((all, { lens }) => all + lens.confirmed, 0)
    const kept = runs.reduce((all, { lens }) => all + lens.kept, 0)
    const verified = runs.reduce((all, { lens }) => all + lens.verified, 0)
    const unconfirmed = runs.reduce((all, { lens }) => all + lens.unconfirmed, 0)
    const verifying = runs.reduce((all, { lens }) => all + tokens(lens.verifiers), 0)
    // A partial figure would pull the median down unseen: only whole ones.
    const perFile = median(
      runs.flatMap(({ lens }) =>
        lens.reviewer && !lens.reviewer.partial && lens.files
          ? [lens.reviewer.tokens / lens.files]
          : [],
      ),
    )
    const last = runs.filter(({ review }) => settled(review)).slice(-FLAG_RUNS)
    return {
      lens: name,
      runs: runs.length,
      perRun: spent ? spent / runs.length : null,
      perFile: perFile ?? null,
      landed: runs.reduce((all, { lens }) => all + lens.landed, 0),
      confirmed: verified
        ? Math.round(((verified - unconfirmed) / verified) * 100)
        : null,
      kept: confirmed ? Math.round((kept / confirmed) * 100) : null,
      keptCount: kept,
      perKept: kept && spent ? spent / kept : null,
      floor: runs.some(({ review, lens }) => lensFloor(lens, review.verify)),
      spark: runs.slice(-SPARK_RUNS).map(({ lens }) => lens.kept),
      keptNothing: last.length === FLAG_RUNS && last.every(({ lens }) => lens.kept === 0),
      verified,
      notConfirmed: unconfirmed,
      perVerified: verified && verifying ? verifying / verified : null,
    }
  })
}

/** A row's value to sort by: a lens that spent and kept nothing costs the most per kept finding. */
function valueOf(row: LensRow, key: LensSort) {
  if (key === 'perKept') return row.perKept ?? (row.perRun ? Infinity : -1)
  return row[key] ?? -1
}

/** The rows sorted on `key`, the most first when `descending`; ties by name. */
export function sortLensRows(
  rows: readonly LensRow[],
  key: LensSort,
  descending: boolean,
) {
  return rows.toSorted((a, b) => {
    const diff = valueOf(a, key) - valueOf(b, key)
    return (descending ? -diff : diff) || a.lens.localeCompare(b.lens)
  })
}

export const cellTokens = (value: number | null, floor = false) =>
  value === null ? '—' : amount(value, floor)

export interface Verification {
  tokens: string
  share: string
  perFinding: string
  checked: number
  notConfirmed: number
}

/** What the reviews' verifiers spent, and what they did not confirm. */
export function verificationOf(
  reviews: readonly MetricsReview[],
  rows: readonly LensRow[],
): Verification {
  const verifiers = reviews.flatMap((review) =>
    review.kinds.filter((one) => one.kind === 'verifiers'),
  )
  const spent = verifiers.reduce((all, one) => all + tokens(one.usage), 0)
  const floor = verifiers.some((one) => floorOf(one.usage))
  const whole = reviews.reduce((all, one) => all + tokens(one.total), 0)
  const checked = rows.reduce((all, one) => all + one.verified, 0)
  // What a reset removed is in the kinds but not in the findings checked: the lenses' figures.
  const perChecked = reviews.reduce(
    (all, review) =>
      all + review.lenses.reduce((sum, lens) => sum + tokens(lens.verifiers), 0),
    0,
  )
  const perCheckedFloor = reviews.some((review) =>
    review.lenses.some((lens) => verifiersFloor(lens, review.verify)),
  )
  return {
    tokens: spent ? amount(spent, floor) : '—',
    share: whole && spent ? `${Math.round((spent / whole) * 100)} %` : '—',
    perFinding:
      checked && perChecked ? amount(perChecked / checked, perCheckedFloor) : '—',
    checked,
    notConfirmed: rows.reduce((all, one) => all + one.notConfirmed, 0),
  }
}

/** A sparkline's points in a `width` × `height` box, 2px in from its edges. */
export function sparkPoints(values: readonly number[], width: number, height: number) {
  if (!values.length) return ''
  const top = Math.max(1, ...values)
  const step = values.length > 1 ? (width - 4) / (values.length - 1) : 0
  return values
    .map((value, i) => {
      const x = values.length > 1 ? 2 + i * step : width / 2
      const y = height - 2 - (value / top) * (height - 4)
      return `${Math.round(x * 10) / 10},${Math.round(y * 10) / 10}`
    })
    .join(' ')
}

/**
 * A line of the Process by stage card: a stage of the reviews' process, or
 * its runner outside any, averaged over the reviews that ran it, and its
 * tokens in each of them, the oldest first, to see a change from one to the
 * next.
 */
export interface StageAverage {
  key: string
  name: string
  /** How many of the reviews ran it. */
  reviews: number
  runner: number | null
  agents: number
  children: number
  tokens: number
  /** The funnel's, null for the runner's own lines: no agent, no funnel. */
  candidates: number | null
  added: number | null
  kept: number | null
  perKept: number | null
  /** Its tokens in each review that ran it, the oldest first. */
  trend: number[]
}

/** The runner's spend outside any stage, as a stage with no agent. */
const alone = (spent: number): MetricsStage => ({
  name: null,
  runner: spent,
  agents: 0,
  children: 0,
  tokens: spent,
  candidates: null,
  added: 0,
  kept: 0,
})

const mean = (values: readonly number[]) =>
  values.length ? values.reduce((sum, one) => sum + one, 0) / values.length : 0

/**
 * The process reviews' stages, averaged over the reviews that ran each: the
 * runner before any stage, each stage as the reviews list them, then the
 * runner between and after them. Empty when none ran a process.
 */
export function stageAveragesOf(reviews: readonly MetricsReview[]): StageAverage[] {
  const runs = reviews.flatMap((one) => (one.process ? [one.process] : []))
  if (!runs.length) return []
  const lines = new Map<
    string,
    { name: string; runner: boolean; stages: MetricsStage[] }
  >()
  const add = (key: string, name: string, stage: MetricsStage, runner = false) => {
    const was = lines.get(key) ?? { name, runner, stages: [] }
    was.stages.push(stage)
    lines.set(key, was)
  }
  for (const run of runs)
    if (run.setup) add('setup', RUNNER_LINES.setup.name, alone(run.setup), true)
  for (const run of runs)
    for (const stage of run.stages)
      // A stage the plan names that never ran is no run of it.
      if (
        stage.tokens ||
        stage.children ||
        stage.runner ||
        stage.candidates !== null ||
        stage.added
      )
        add(`stage:${stage.name ?? ''}`, stage.name ?? 'No stage', stage)
  for (const run of runs) {
    if (run.outside) add('outside', RUNNER_LINES.outside.name, alone(run.outside), true)
    if (run.unsplit) add('unsplit', RUNNER_LINES.unsplit.name, alone(run.unsplit), true)
  }
  return [...lines.entries()].map(([key, { name, runner, stages }]) => {
    const runners = stages.flatMap((one) => (one.runner === null ? [] : [one.runner]))
    const candidates = stages.flatMap((one) =>
      one.candidates === null ? [] : [one.candidates],
    )
    const spent = mean(stages.map((one) => one.tokens))
    const kept = mean(stages.map((one) => one.kept))
    return {
      key,
      name,
      reviews: stages.length,
      runner: runners.length ? mean(runners) : null,
      agents: mean(stages.map((one) => one.agents)),
      children: mean(stages.map((one) => one.children)),
      tokens: spent,
      candidates: candidates.length ? mean(candidates) : null,
      added: runner ? null : mean(stages.map((one) => one.added)),
      kept: runner ? null : kept,
      perKept: !runner && kept ? spent / kept : null,
      trend: stages.map((one) => one.tokens),
    }
  })
}
