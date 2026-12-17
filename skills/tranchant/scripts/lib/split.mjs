// Where a review's tokens went, past the sums by kind and lens that
// lib/usage.mjs makes: a process review's spend split by stage (its runner
// apart from its agents), agent and part, with each stage's funnel from
// candidates to findings kept; and, for any review, the files its agents read
// that cost the most. Read from what the review folder holds: the runner's
// figure at each stage's start and end (process/stages.json), the agents'
// run files, the ledger of turns (lib/ledger.mjs) and the process's reports.
import { tokensOf } from './format.mjs'
import { readChildren, readReports, readStages } from './process.mjs'

/** @typedef {import('./format.mjs').Usage} Usage */
/** @typedef {import('./ledger.mjs').LedgerEntry} LedgerEntry */
/**
 * One agent as lib/usage.mjs counts it: its run file's name, its figure
 * (none when it reported none), whether it still works.
 * @typedef {{ name: string, usage?: Usage, running?: true }} Agent
 */
/**
 * A child of the runner in a stage's row: its name, what its Agent call said
 * it does, its part, its tokens (null when it reported none), its turns in
 * the ledger.
 * @typedef {{ name: string, description?: string, part?: string, tokens: number | null, partial?: true, running?: true, turns?: number }} SplitChild
 */
/**
 * A stage's funnel: the candidates its agents raised (the process's tables'
 * rows that name their origin; null when none does), the findings of theirs
 * the process added, those of them kept (standing, confirmed when the review
 * is verified, not dropped), and the stage's tokens per finding kept.
 * @typedef {{ candidates: number | null, added: number, kept: number, perKept: number | null }} Funnel
 */
/**
 * A row of the split: a stage (`name` null for the agents started under no
 * stage), the runner's tokens in it (null when nothing split it), its
 * agents', their parts and the agents themselves.
 * @typedef {{ name: string | null, shown?: string, parts?: string, runs?: number, runner: number | null, agents: number, tokens: number, running?: true, children: SplitChild[], byPart: { part: string, agents: number, tokens: number }[], funnel: Funnel }} StageRow
 */

/** How the runner's figure was split: by its marks at each stage's start and end, by its turns in the ledger, or not at all. @typedef {'marks' | 'ledger' | 'none'} SplitBy */

/** Characters per token, to read a result's size as tokens: an estimate. */
const CHARS_PER_TOKEN = 4
/** The most files the split names: the costliest. */
const MAX_FILES = 12
/** The funnel's key for the runner's own candidates and findings, apart from any stage. */
const RUNNER = Symbol('runner')

/**
 * The runner's tokens by stage, from its marks: each stretch between two marks
 * goes to the stage started last that still runs, else to `setup` before any
 * stage started, else to `outside`; the stretch after the last mark too. The
 * stretches sum to the runner's figure, a mark past it read as it.
 * @param {import('./process.mjs').Stage[]} stages
 * @param {number} total The runner's tokens.
 */
export function runnerByMarks(stages, total) {
  const marks = stages
    .flatMap((stage) =>
      (stage.usage ?? []).flatMap((run) => [
        { at: tokensOf(run.atStart), start: true, stage: stage.name },
        ...(run.atEnd
          ? [{ at: tokensOf(run.atEnd), start: false, stage: stage.name }]
          : []),
      ]),
    )
    .toSorted((a, b) => a.at - b.at || Number(a.start) - Number(b.start))
  if (!marks.length) return undefined
  /** @type {Map<string, number>} */
  const byStage = new Map()
  let setup = 0
  let outside = 0
  let started = false
  /** @type {string[]} */
  let active = []
  let was = 0
  /** @param {number} upTo */
  const spend = (upTo) => {
    const to = Math.min(Math.max(upTo, was), total)
    const stretch = Math.max(0, to - was)
    const current = active.at(-1)
    if (current !== undefined) byStage.set(current, (byStage.get(current) ?? 0) + stretch)
    else if (started) outside += stretch
    else setup += stretch
    was = Math.max(was, to)
  }
  for (const mark of marks) {
    spend(mark.at)
    active = active.filter((one) => one !== mark.stage)
    if (mark.start) {
      active.push(mark.stage)
      started = true
    }
  }
  spend(total)
  return { byStage, setup, outside }
}

/**
 * The runner's tokens by stage, from its turns in the ledger: each turn goes
 * to the stage it was taken in, before the first one to `setup`, after it with
 * none to `outside`; what the ledger misses of its figure stays unsplit.
 * @param {LedgerEntry[]} turns The runner's, in order.
 * @param {number} total
 */
export function runnerByLedger(turns, total) {
  if (!turns.length) return undefined
  /** @type {Map<string, number>} */
  const byStage = new Map()
  let setup = 0
  let outside = 0
  let started = false
  let counted = 0
  for (const turn of turns) {
    const tokens = tokensOf(turn.usage)
    counted += tokens
    if (turn.stage) {
      started = true
      byStage.set(turn.stage, (byStage.get(turn.stage) ?? 0) + tokens)
    } else if (started) outside += tokens
    else setup += tokens
  }
  return { byStage, setup, outside, unsplit: Math.max(0, total - counted) }
}

/**
 * A process review's spend split by stage, agent and part, and each stage's
 * funnel; null when the review ran no process.
 * @param {string} dir
 * @param {{ agents: Agent[], findings: { id: string, originAgent?: string, verified?: boolean }[], states: Record<string, string>, planned?: import('./process.mjs').PlannedStage[], verify: boolean, ledger: LedgerEntry[] }} known
 */
export async function processSplit(
  dir,
  { agents, findings, states, planned, verify, ledger },
) {
  const runnerRuns = agents.filter((one) => one.name === 'pr-process')
  const childRuns = agents.filter((one) => one.name.startsWith('px-'))
  if (!runnerRuns.length && !childRuns.length) return null
  /** @type {string[]} */
  const problems = []
  /** @param {string} what @returns {(error: unknown) => never[]} */
  const none = (what) => (error) => {
    problems.push(`${what}: ${error instanceof Error ? error.message : String(error)}`)
    return []
  }
  /** @type {import('./process.mjs').Child[]} */
  const info = await readChildren(dir).catch(none('agents'))
  /** @type {import('./process.mjs').Stage[]} */
  const stages = await readStages(dir).catch(none('stages'))
  /** @type {{ reports: import('./process.mjs').PublishedReport[] }} */
  const published = await readReports(dir).catch((error) => ({
    reports: none('reports')(error),
  }))

  const runnerTokens = runnerRuns.reduce((sum, one) => sum + tokensOf(one.usage), 0)
  const runnerTurns = ledger.filter((one) => one.agent === 'pr-process')
  const byMarks = runnerByMarks(stages, runnerTokens)
  const byLedger = byMarks ? undefined : runnerByLedger(runnerTurns, runnerTokens)
  const runnerSplit = byMarks ?? byLedger
  /** @type {SplitBy} */
  const splitBy = byMarks ? 'marks' : byLedger ? 'ledger' : 'none'

  const infoOf = new Map(info.map((one) => [one.name, one]))
  /** A candidate's or a finding's place in the funnel: its agent's stage, null for none, the runner apart. @param {string} origin */
  const funnelKey = (origin) =>
    origin === 'pr' ? RUNNER : (infoOf.get(origin)?.stage ?? null)
  const turnsOf = new Map()
  for (const one of ledger) turnsOf.set(one.agent, (turnsOf.get(one.agent) ?? 0) + 1)

  /** @type {Map<string, Agent[]>} */
  const runsOf = new Map()
  for (const one of childRuns)
    runsOf.set(one.name, [...(runsOf.get(one.name) ?? []), one])
  /** @type {(SplitChild & { stage?: string })[]} */
  const children = [...runsOf.entries()].map(([name, runs]) => {
    const child = infoOf.get(name)
    const reported = runs.filter((one) => one.usage)
    const tokens = reported.reduce((sum, one) => sum + tokensOf(one.usage), 0)
    const unreported = runs.some((one) => !one.usage && !one.running)
    return {
      name,
      ...(child?.stage && { stage: child.stage }),
      ...(child?.description && { description: child.description }),
      ...(child?.part && { part: child.part }),
      tokens: reported.length ? tokens : null,
      ...((unreported || reported.some((one) => one.usage?.partial)) && {
        partial: /** @type {const} */ (true),
      }),
      ...(runs.some((one) => one.running) && { running: /** @type {const} */ (true) }),
      ...(turnsOf.has(name) && { turns: turnsOf.get(name) }),
    }
  })

  /** @type {Map<string | null | symbol, number>} */
  const candidates = new Map()
  let anyOrigin = false
  for (const report of published.reports)
    for (const row of report.rows)
      if (row.origin) {
        anyOrigin = true
        const key = funnelKey(row.origin)
        candidates.set(key, (candidates.get(key) ?? 0) + 1)
      }
  /** @type {Map<string | null | symbol, number>} */
  const added = new Map()
  /** @type {Map<string | null | symbol, number>} */
  const kept = new Map()
  for (const finding of findings) {
    if (!finding.originAgent) continue
    const key = funnelKey(finding.originAgent)
    added.set(key, (added.get(key) ?? 0) + 1)
    if ((!verify || finding.verified === true) && states[finding.id] !== 'dropped')
      kept.set(key, (kept.get(key) ?? 0) + 1)
  }

  const plannedOf = new Map((planned ?? []).map((one) => [one.name, one]))
  const names = [
    ...new Set([
      ...(planned ?? []).map((one) => one.name),
      ...stages.map((one) => one.name),
      ...children.flatMap((one) => (one.stage ? [one.stage] : [])),
    ]),
  ]
  const runsCount = new Map(stages.map((one) => [one.name, one.runs]))
  /** @param {string | null} name @returns {StageRow} */
  const rowOf = (name) => {
    const own = children
      .filter((one) => (one.stage ?? null) === name)
      .map(({ stage: _stage, ...one }) => one)
    const agentTokens = own.reduce((sum, one) => sum + (one.tokens ?? 0), 0)
    const runner =
      name === null ? null : (runnerSplit?.byStage.get(name) ?? (runnerSplit ? 0 : null))
    const tokens = agentTokens + (runner ?? 0)
    /** @type {Map<string, { agents: number, tokens: number }>} */
    const parts = new Map()
    for (const one of own)
      if (one.part) {
        const was = parts.get(one.part) ?? { agents: 0, tokens: 0 }
        parts.set(one.part, {
          agents: was.agents + 1,
          tokens: was.tokens + (one.tokens ?? 0),
        })
      }
    const keptHere = kept.get(name) ?? 0
    const plan = name === null ? undefined : plannedOf.get(name)
    const runs = name === null ? undefined : runsCount.get(name)
    return {
      name,
      ...(plan?.shown && { shown: plan.shown }),
      ...(plan?.parts && { parts: plan.parts }),
      ...(runs && { runs }),
      runner,
      agents: agentTokens,
      tokens,
      ...(own.some((one) => one.running) && { running: /** @type {const} */ (true) }),
      children: own,
      byPart: [...parts.entries()].map(([part, one]) => ({ part, ...one })),
      funnel: {
        candidates: anyOrigin ? (candidates.get(name) ?? 0) : null,
        added: added.get(name) ?? 0,
        kept: keptHere,
        perKept: keptHere ? Math.round(tokens / keptHere) : null,
      },
    }
  }
  const rows = names.map(rowOf)
  if (children.some((one) => !one.stage)) rows.push(rowOf(null))

  const setup = runnerSplit ? runnerSplit.setup : null
  const outside = runnerSplit ? runnerSplit.outside : null
  const unsplit = byLedger ? byLedger.unsplit : splitBy === 'none' ? runnerTokens : 0
  const total = runnerTokens + children.reduce((sum, one) => sum + (one.tokens ?? 0), 0)
  const summed =
    rows.reduce((sum, one) => sum + one.tokens, 0) +
    (setup ?? 0) +
    (outside ?? 0) +
    unsplit
  return {
    total,
    runner: runnerRuns.some((one) => one.usage) ? runnerTokens : null,
    ...(runnerRuns.some((one) => one.running) && {
      running: /** @type {const} */ (true),
    }),
    splitBy,
    setup,
    outside,
    unsplit,
    stages: rows,
    runnerFindings: {
      candidates: anyOrigin ? (candidates.get(RUNNER) ?? 0) : null,
      added: added.get(RUNNER) ?? 0,
      kept: kept.get(RUNNER) ?? 0,
    },
    difference: total - summed,
    ...(problems.length > 0 && { problems }),
  }
}

/**
 * The files the review's agents read that cost the most, an estimate: each
 * read's size in tokens (CHARS_PER_TOKEN characters each) times the turns of
 * its agent from the one that read it to its end, which send it again. The
 * turns are the ledger's when it holds the agent's, else its tool steps
 * after the read and its last answer.
 * @param {{ name: string, steps: Record<string, any>[] }[]} runs Each review agent's run file, its steps in order.
 * @param {LedgerEntry[]} ledger
 */
export function fileCosts(runs, ledger) {
  /** @type {Map<string, number[]>} */
  const turnsAt = new Map()
  for (const one of ledger)
    turnsAt.set(one.agent, [...(turnsAt.get(one.agent) ?? []), one.at])
  /** @type {Map<string, { path: string, reads: number, size: number, tokens: number, agents: Set<string> }>} */
  const files = new Map()
  for (const { name, steps } of runs) {
    const tools = steps.filter(
      (step) => step.kind !== 'start' && step.kind !== 'end' && step.kind !== 'note',
    )
    const turns = turnsAt.get(name)
    for (const [i, step] of tools.entries()) {
      if (
        typeof step.path !== 'string' ||
        !step.path ||
        !Number.isSafeInteger(step.size) ||
        step.size <= 0
      )
        continue
      const after = turns
        ? turns.filter((at) => at >= Number(step.at)).length
        : tools.length - i
      const tokens = Math.ceil(step.size / CHARS_PER_TOKEN) * Math.max(after, 1)
      const was = files.get(step.path) ?? {
        path: step.path,
        reads: 0,
        size: 0,
        tokens: 0,
        agents: new Set(),
      }
      was.reads += 1
      was.size = Math.max(was.size, step.size)
      was.tokens += tokens
      was.agents.add(name)
      files.set(step.path, was)
    }
  }
  return [...files.values()]
    .toSorted((a, b) => b.tokens - a.tokens || a.path.localeCompare(b.path))
    .slice(0, MAX_FILES)
    .map(({ agents, ...one }) => ({ ...one, agents: [...agents].toSorted() }))
}
