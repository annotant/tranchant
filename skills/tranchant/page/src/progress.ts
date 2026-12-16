// Where a `/tranchant review` stands, by lens, from its agents. Pure, so it is tested alone.
import { activityOf, stepKey } from './activity'
import {
  formatDuration,
  plural,
  type Finding,
  type PlannedStage,
  type ProcessChild,
  type ProcessRun,
  type Review,
  type ReviewAgent,
  type Step,
} from './domain'

/** `interrupted`: Pause now ended it, and it runs again from the start on Resume. */
type Outcome = 'running' | 'done' | 'failed' | 'interrupted'

/**
 * A lens's reviewer: its state and how many of the findings still standing
 * bear its lens; `queued` when it has not started yet.
 */
export interface LensProgress {
  lens: string
  state: Outcome | 'queued'
  findings: number
}

/** The verifiers of one lens's findings. */
export interface VerifyProgress {
  lens: string
  state: Outcome
  done: number
  total: number
}

/** An agent still at work, and what it does. */
interface AgentNow {
  name: string
  who: string
  step: string
}

/** What a finding's verifier made of it. */
type Check = 'verified' | 'amended' | 'verifying' | 'unverified'

/** A finding of a lens, with its verifier's verdict and words. */
interface ReportFinding {
  id: string
  title: string
  check: Check
  verifier?: string
}

/** What one lens checked: its verdict, its own report, its findings and its steps. */
export interface LensReport {
  lens: string
  state: Outcome
  verdict: string
  /** Its last words, Markdown; absent until it says something. */
  report?: string
  gist: string
  /** "3 files · 15 commands", or empty. */
  looked: string
  steps: { key: string; text: string }[]
  findings: ReportFinding[]
}

export interface ReviewProgress {
  /** The summary agent's state, once it started. */
  summarizer?: Outcome
  lenses: LensProgress[]
  verifying: VerifyProgress[]
  now: AgentNow[]
  reports: LensReport[]
  done: number
  total: number
  /** The lenses whose reviewer stopped before it finished: not covered. */
  stopped: string[]
}

type ReviewFinding = Pick<Finding, 'id' | 'title' | 'verified'>

/** Where a review's agents stand: running, pausing (those at work finish), paused, stopped from the page, or done. */
export type ReviewPhase = 'running' | 'pausing' | 'paused' | 'stopped' | 'done'

/** The phase of a review, from its status, its pause or stop and its agents still at work. */
export function phaseOf(
  review: Pick<Review, 'status' | 'paused' | 'stopped'>,
  agents: readonly Pick<ReviewAgent, 'running'>[],
): ReviewPhase {
  if (review.stopped) return 'stopped'
  if (review.status !== 'reviewing') return 'done'
  if (review.paused) return agents.some((agent) => agent.running) ? 'pausing' : 'paused'
  return 'running'
}

/** The group of a verifier whose finding matches no reviewer's lens. */
export const OTHER = 'other'

const stateOf = (agent: ReviewAgent): Outcome =>
  agent.running
    ? 'running'
    : agent.outcome === 'failed' || agent.outcome === 'interrupted'
      ? agent.outcome
      : 'done'

/** A finding id's lens: reviewers name theirs `<lens>-<n>`; the longest wins, `a-b-1` is `a-b`'s. */
export function lensOf(id: string, lenses: readonly string[]): string | undefined {
  let found: string | undefined
  for (const lens of lenses)
    if (id.startsWith(`${lens}-`) && lens.length > (found?.length ?? -1)) found = lens
  return found
}

/** Why an agent stopped: its last step before the end, when that one failed. */
function stoppedText(steps: readonly Step[]) {
  const last = steps.findLast((step) => step.kind !== 'end')
  return last?.state === 'failed' ? `stopped: ${activityOf(last)}` : 'stopped'
}

/** What a running agent is doing: the step still running, else its latest. */
function doing(steps: readonly Step[]) {
  const step = steps.findLast((one) => one.state === 'running') ?? steps.at(-1)
  return step && step.kind !== 'end' ? activityOf(step) : 'Starting'
}

const lastWords = (steps: readonly Step[]) =>
  steps.findLast((step) => step.kind === 'note')?.label

// The agents name files by their absolute path; the page names them from the project.
const relative = (text: string, project: string) =>
  project ? text.split(`${project.replace(/\/+$/, '')}/`).join('') : text

/** The sentences a report opens with that only repeat its verdict. */
const VERDICT = /^(no finding|i added \S+ findings?|verified|amended)\b/i

/** A report's point in one line: its first sentence past the verdict, plain. */
export function gistOf(report: string) {
  const plain = report
    .replace(/[*`#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  // A list item's bullet starts a sentence once the report's lines are joined.
  const sentences = plain.split(/(?<=[.!?])\s+/).map((one) => one.replace(/^[-•]\s+/, ''))
  return sentences.find((one) => !VERDICT.test(one)) ?? ''
}

/** What a lens looked at, counted: distinct files read, commands, searches. */
function lookedAt(steps: readonly Step[]) {
  const files = new Set(
    steps.filter((step) => step.kind === 'read').map((step) => step.label),
  )
  const count = (kind: string) => steps.filter((step) => step.kind === kind).length
  return [
    files.size && plural(files.size, 'file'),
    count('bash') && plural(count('bash'), 'command'),
    count('search') && plural(count('search'), 'search', 'searches'),
  ]
    .filter(Boolean)
    .join(' · ')
}

function checkOf(finding: ReviewFinding, verifier: ReviewAgent | undefined): Check {
  const words = verifier && lastWords(verifier.steps)
  if (verifier?.running) return 'verifying'
  if (words && /^amended/i.test(words)) return 'amended'
  return finding.verified === true ? 'verified' : 'unverified'
}

const RUNNER = 'pr-process'
/** The lens of a process's findings, `process-<n>`. */
const PROCESS_LENS = 'process'

/** An agent as the Now row names it, the agents a process's runner started by what their Agent call said they do. */
function nowNameOf(name: string, children: ReadonlyMap<string, string>) {
  if (name.startsWith('rv-')) return name.slice(3)
  if (name.startsWith('vf-')) return `verifying ${name.slice(3)}`
  if (name.startsWith('sm-')) return 'summarizing the change'
  if (name === RUNNER) return 'process'
  return children.get(name) ?? name
}

/**
 * The review's progress from its agents (`sm-summary`, `rv-<lens>`, `pr-process`,
 * `px-<n>`, `vf-<finding id>`) and its findings; `planned`, the lenses it runs,
 * adds those not started yet, queued; `children`, a process's agents by name,
 * what each one does.
 */
export function progressOf(
  agents: readonly ReviewAgent[],
  findings: readonly ReviewFinding[],
  project = '',
  planned: readonly string[] = [],
  children: ReadonlyMap<string, string> = new Map(),
): ReviewProgress {
  const reviewers = agents.filter((agent) => agent.name.startsWith('rv-'))
  const started = reviewers.map((agent) => agent.name.slice(3))
  const queued = planned.filter((lens) => !started.includes(lens))
  const runs = agents.some((agent) => agent.name === RUNNER)
  const names = [...started, ...queued, ...(runs ? [PROCESS_LENS] : [])]
  const byLensFindings = new Map<string, ReviewFinding[]>()
  for (const finding of findings) {
    const lens = lensOf(finding.id, names)
    if (lens) byLensFindings.set(lens, [...(byLensFindings.get(lens) ?? []), finding])
  }
  const lenses: LensProgress[] = [
    ...reviewers.map((agent) => {
      const lens = agent.name.slice(3)
      return {
        lens,
        state: stateOf(agent),
        findings: byLensFindings.get(lens)?.length ?? 0,
      }
    }),
    ...queued.map((lens) => ({ lens, state: 'queued' as const, findings: 0 })),
  ]

  const byLens = new Map<string, VerifyProgress>()
  for (const agent of agents) {
    if (!agent.name.startsWith('vf-')) continue
    const lens = lensOf(agent.name.slice(3), names) ?? OTHER
    const group = byLens.get(lens) ?? { lens, state: 'done', done: 0, total: 0 }
    const state = stateOf(agent)
    group.total += 1
    if (state === 'running') group.state = 'running'
    else if (state === 'interrupted') {
      if (group.state !== 'running') group.state = 'interrupted'
    } else {
      group.done += 1
      if (state === 'failed' && group.state === 'done') group.state = 'failed'
    }
    byLens.set(lens, group)
  }

  const verifiers = new Map(
    agents
      .filter((agent) => agent.name.startsWith('vf-'))
      .map((agent) => [agent.name.slice(3), agent]),
  )
  const reports = reviewers.map((agent): LensReport => {
    const lens = agent.name.slice(3)
    const state = stateOf(agent)
    const own = byLensFindings.get(lens) ?? []
    const words = lastWords(agent.steps)
    const report = words === undefined ? undefined : relative(words, project)
    const verdict =
      state === 'running'
        ? doing(agent.steps)
        : state === 'interrupted'
          ? 'interrupted · runs again on Resume'
          : state === 'failed'
            ? stoppedText(agent.steps)
            : own.length
              ? plural(own.length, 'finding')
              : 'no finding'
    return {
      lens,
      state,
      verdict,
      ...(report !== undefined && { report }),
      gist: report === undefined ? '' : gistOf(report),
      looked: lookedAt(agent.steps),
      steps: agent.steps
        .filter((step) => !['start', 'end', 'note'].includes(step.kind))
        .map((step) => ({
          key: stepKey(step),
          text: relative(activityOf(step), project),
        })),
      findings: own.map((finding) => {
        const verifier = verifiers.get(finding.id)
        const said = verifier && lastWords(verifier.steps)
        return {
          id: finding.id,
          title: finding.title,
          check: checkOf(finding, verifier),
          ...(said !== undefined && { verifier: relative(said, project) }),
        }
      }),
    }
  })

  const summarizer = agents.find((agent) => agent.name.startsWith('sm-'))
  return {
    ...(summarizer && { summarizer: stateOf(summarizer) }),
    lenses,
    verifying: [...byLens.values()],
    now: agents
      .filter((agent) => agent.running)
      .map((agent) => ({
        name: agent.name,
        who: nowNameOf(agent.name, children),
        step: relative(doing(agent.steps), project),
      })),
    reports,
    // An interrupted agent runs again, and a queued lens is still to run: neither is done.
    done: agents.filter((agent) => {
      const state = stateOf(agent)
      return state !== 'running' && state !== 'interrupted'
    }).length,
    total: agents.length + queued.length,
    stopped: lenses.filter((one) => one.state === 'failed').map((one) => one.lens),
  }
}

/** An agent a process's runner started, as its chip shows it. */
export interface ChildProgress {
  name: string
  /** What its Agent call said it does; its run file's name when it said nothing. */
  label: string
  state: Outcome
}

/**
 * A stage of a process review, as its chevron shows it, and the agents it started.
 * `open`: left running, by a runner Pause now interrupted or a review no longer at work;
 * `pending`: planned, not started (not reached once stopped); `skipped`: planned, never started by a review done.
 */
export interface StageProgress {
  /** What the page shows: the plan's words for a stage it plans, its number apart. */
  name: string
  state: 'running' | 'done' | 'open' | 'pending' | 'skipped'
  /** Its place in the plan, from 1. */
  number?: number
  /** Started under a name the plan does not have. */
  extra?: true
  /** How many times it started, when more than once. */
  runs?: number
  /** While it runs, the share of its agents that ended; none when it started none and said none: Tranchant cannot count. */
  part?: number
  /** "2 of 5 agents ended", "3 agents · 4m 10s". */
  sub: string
  agents: ChildProgress[]
}

export interface ProcessProgress {
  stages: StageProgress[]
  /** The agents started under no stage the process reported: every one while it names none. */
  unstaged: ChildProgress[]
  /** The last stage started, while it runs and the review is at work: the one the header names. */
  current?: string
  runnerStarted: boolean
}

/** An agent's work over: one interrupted runs again on Resume, so it has not. */
const hasEnded = (state: Outcome | 'queued') =>
  state !== 'running' && state !== 'interrupted' && state !== 'queued'

/** Why a stage the runner never ended stays so, by where the review stands. */
const OPEN_WORDS: Record<ReviewPhase, string> = {
  running: 'interrupted',
  pausing: 'interrupted',
  paused: 'paused',
  stopped: 'stopped before it ended',
  done: 'never ended',
}

/** What a planned stage not started says, by where the review stands. */
const PENDING_WORDS: Record<ReviewPhase, string> = {
  running: 'not started',
  pausing: 'not started',
  paused: 'not started',
  stopped: 'not reached',
  done: 'skipped',
}

/** "3. Review wave" shows as "Review wave": the chevron numbers it by its place in the plan. */
const unnumbered = (name: string) => name.replace(/^\s*\d+[.):]\s+/, '') || name

type RunStage = ProcessRun['stages'][number]

/** A chevron's stage: one started the plan does not name, or one the plan names, started or not. */
type Placed =
  { stage: RunStage } | { stage?: RunStage; planned: PlannedStage; number: number }

/**
 * The stages in the order the chevrons show them: the plan's, each one
 * started or not, and those it does not name after the last planned one
 * started before them; with no plan, those started, in their order.
 */
function stagesInPlace(
  started: readonly RunStage[],
  plan: readonly PlannedStage[],
): Placed[] {
  if (!plan.length) return started.map((stage) => ({ stage }))
  const byName = new Map(started.map((stage) => [stage.name, stage]))
  const at = new Map(plan.map((step, i) => [step.name, i]))
  const after = new Map<number, RunStage[]>()
  let last = -1
  for (const stage of started) {
    const place = at.get(stage.name)
    if (place !== undefined) last = place
    else after.set(last, [...(after.get(last) ?? []), stage])
  }
  const extras = (place: number) => (after.get(place) ?? []).map((stage) => ({ stage }))
  return [
    ...extras(-1),
    ...plan.flatMap((planned, i): Placed[] => {
      const stage = byName.get(planned.name)
      return [{ ...(stage && { stage }), planned, number: i + 1 }, ...extras(i)]
    }),
  ]
}

/**
 * A process review's stages and the agents its runner started, each under
 * its stage: those its review planned (`plan`) from the start, in the plan's
 * order, the others where they started.
 */
export function processProgressOf(
  run: ProcessRun,
  agents: readonly ReviewAgent[],
  phase: ReviewPhase = 'running',
  plan: readonly PlannedStage[] = [],
): ProcessProgress {
  const byName = new Map(agents.map((agent) => [agent.name, agent]))
  const named = new Set(run.stages.map((stage) => stage.name))
  const chip = (child: ProcessChild): ChildProgress => {
    const agent = byName.get(child.name)
    return {
      name: child.name,
      label: child.description ?? child.name,
      // Listed before its run file was read: just started.
      state: agent ? stateOf(agent) : 'running',
    }
  }
  const live = phase === 'running' || phase === 'pausing'
  // Pause now leaves the stage it cut running, and the runner starts over: only the last started runs.
  const last = run.stages.reduce<RunStage | undefined>(
    (latest, stage) => (!latest || stage.startedAt >= latest.startedAt ? stage : latest),
    undefined,
  )
  const runningNow = live && last?.state === 'running' ? last.name : undefined
  const stages = stagesInPlace(run.stages, plan).map((placed): StageProgress => {
    const { stage } = placed
    const name =
      'planned' in placed
        ? unnumbered(placed.planned.shown ?? placed.planned.name)
        : placed.stage.name
    const place = {
      name,
      ...('planned' in placed
        ? { number: placed.number }
        : plan.length > 0 && { extra: true as const }),
      ...(stage?.runs !== undefined && stage.runs > 1 && { runs: stage.runs }),
    }
    if (!stage)
      return {
        ...place,
        state: phase === 'done' ? 'skipped' : 'pending',
        sub: PENDING_WORDS[phase],
        agents: [],
      }
    const children = run.children.filter((child) => child.stage === stage.name)
    const own = children.map(chip)
    // A stage run again counts its last run's agents, as its expect does; it lists them all.
    const thisRun = stage.runs
      ? children
          .filter((child) => (child.startedAt ?? stage.startedAt) >= stage.startedAt)
          .map(chip)
      : own
    const ended = thisRun.filter((one) => hasEnded(one.state)).length
    const expected = Math.max(stage.expect ?? 0, thisRun.length)
    const count = expected ? `${ended} of ${plural(expected, 'agent')} ended` : ''
    if (stage.state === 'running' && stage.name === runningNow)
      return {
        ...place,
        state: 'running',
        ...(expected && { part: ended / expected }),
        sub: count || 'running',
        agents: own,
      }
    if (stage.state === 'running')
      return {
        ...place,
        state: 'open',
        sub: [count, OPEN_WORDS[phase]].filter(Boolean).join(' · '),
        agents: own,
      }
    const took = Number.isFinite(stage.endedAt)
      ? formatDuration(Number(stage.endedAt) - stage.startedAt)
      : ''
    return {
      ...place,
      state: 'done',
      sub:
        [own.length && plural(own.length, 'agent'), took].filter(Boolean).join(' · ') ||
        'ended',
      agents: own,
    }
  })
  const current = stages.find((stage) => stage.state === 'running')?.name
  return {
    stages,
    unstaged: run.children
      .filter((child) => child.stage === undefined || !named.has(child.stage))
      .map(chip),
    ...(current !== undefined && { current }),
    runnerStarted: agents.some((agent) => agent.name === RUNNER),
  }
}

/** A process's agents by name, what each one does, as the Now row names them. */
export const childLabels = (run: ProcessRun | undefined): ReadonlyMap<string, string> =>
  new Map(
    (run?.children ?? []).flatMap((child) =>
      child.description ? [[child.name, child.description] as const] : [],
    ),
  )
