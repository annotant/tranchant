// The files of docs/review-file.md, as the page reads them, and the pure rules
// it applies to them: grouping, the moves a finding allows, selections.

export type Ownership = 'ours' | 'theirs'
export type Bucket = 'review' | 'auto'
export type Tag = 'concern' | 'question' | 'suggestion'
/** `preparing` while the lenses build, `reviewing` while findings land, then `complete`; `refused` when a lens could not be built. */
type Status = 'preparing' | 'reviewing' | 'complete' | 'refused'

/** A lens a review ran, as review.json records it. */
interface LensRecord {
  name: string
  source: string
  version?: string
  hash: string
  /** How many changed files it reviews, as the plan counted them. */
  files?: number
}

/** Why a review was refused: the lens, its source, the reason, and what fixes it. */
interface Refusal {
  lens: string
  source: string
  reason: string
  fix?: string
}

/** One row of the Lenses step, as lenses.mjs writes it. */
export interface LensRow {
  name: string
  source: string
  /** `idle`: not built, a waiting review's lens that does not run (off, or no changed file in its paths). */
  state: 'resolving' | 'ready' | 'failed' | 'idle'
  /** In a review waiting to start: the changed files it reads. */
  files?: number
  /** In a review waiting to start: off in the settings; never in a group's, whose rows are its lenses alone. */
  off?: true
  /** In a group's review: off in the settings, run by the group. */
  offInSettings?: true
  /** With `ready`: against the project's previous review. */
  change?: 'unchanged' | 'updated' | 'new'
  version?: string
  /** With `ready`: its built prompt's hash. */
  hash?: string
  /** With `failed`; with `cleaning: 'failed'`, why its last version runs. */
  reason?: string
  fix?: string
  /** A lens the user added: where it lives. */
  scope?: 'global' | 'local'
  /** Its source changed: being cleaned again, cleaned again, its cleaning failed, or held: the change under review changed it. */
  cleaning?: 'running' | 'again' | 'failed' | 'held'
  /** With `ready`: the model its reviewer runs on, an alias's id as it stands today; absent, the session's. */
  model?: string
  /** What chose it: TRANCHANT_MODEL, Auto-detect, the lens's own, or Settings › Agents. */
  modelFrom?: 'forced' | 'auto' | 'lens' | 'reviewers'
  /** On Auto-detect, why the session's: no model in its source, `inherit`, not a Claude model, a frontmatter that cannot be read, or a source the change under review changes. */
  autoWhy?: 'none' | 'inherit' | 'foreign' | 'unreadable' | 'held'
  /** In a battle: the group it runs for, `both` for a shared lens run once. */
  side?: LensSide
  /** In a battle: the lens's own name, when it runs under another (`<name>-a`). */
  of?: string
}

/** Which group of a battle a lens runs for: `both` for a shared lens run once, its findings counting for both. */
export type LensSide = 'a' | 'b' | 'both'

/** The two groups of a battle review, and whether its shared lenses run once per group. */
export interface BattlePick {
  a: string
  b: string
  twice?: true
}

/** A battle review as review.json records it: its groups, and the group each lens ran for. */
export interface BattleRecord extends BattlePick {
  lenses: Record<string, LensSide>
}

/** The page's choices on a review waiting to start: by lens name, on or off for this review. */
export interface StartChoices {
  lenses: Record<string, boolean>
  /** Start saves them as Settings › Lenses does; in a group's review, in the group. */
  remember: boolean
  /** The group picked before Start, `null` for every lens that is on; absent, the plan's. */
  group?: string | null
  /** The battle picked before Start, `null` back to one group; absent, the plan's. */
  battle?: BattlePick | null
}

/** The Lenses step's progress: lenses.json. */
export interface LensesProgress {
  /** `waiting`: built, the review waits for Start the review. */
  state: 'resolving' | 'ready' | 'refused' | 'waiting'
  lenses: LensRow[]
  /** While it waits: why (the settings' Start the review by itself, --no-start, Reset the review, or --battle). */
  wait?: 'setting' | 'flag' | 'reset' | 'battle'
  /** Its own recipe (--recipe): no lens added, none turned off, nothing to save. */
  own?: true
  /** The change's files. */
  changed?: number
  /** The choices of the last Start or Build the lenses again. */
  choices?: StartChoices
  /** Why the plan could not be made again (the settings or the recipe unreadable): the last one stands. */
  problem?: string
  /** The group of lenses the plan runs, when it runs one. */
  group?: string
  /** What the group's review says of its lenses that do not run: removed, or gone. */
  notes?: string[]
  /** The battle the plan runs, when it runs one: its rows each name their `side`. */
  battle?: BattlePick
  /**
   * The group's process, there whenever the plan runs it: read again first,
   * read again for this review and what changed of its steps, held (the
   * change touches its source), or changed and its last version runs.
   */
  process?: {
    name: string
    cleaning?: 'running' | 'again' | 'held' | 'failed'
    reason?: string
    changed?: import('./settings').StepsChanged
  }
}

/** The seven topics, in the order the page lists them within a group. */
export const TOPICS = [
  'Bugs',
  'Security & Permissions',
  'Breaking Changes',
  'Tests',
  'Conventions',
  'Code Quality',
  'Deprecation & Feature Flags',
] as const

export interface Excerpt {
  /** The number of `lines[0]`, new side, 1-based. */
  startLine: number
  lines: string[]
}

export interface Mark {
  /** Within the excerpt, or the hunk's new side. */
  line: number
  /** Columns, 0-based, `from` inclusive and `to` exclusive; absent, the whole line. */
  from?: number
  to?: number
  note?: string
}

export interface Diagram {
  kind: 'svg' | 'text' | 'mermaid'
  source: string
  caption?: string
}

interface Related {
  path: string
  line: number
  excerpt: Excerpt
  marks?: Mark[]
}

/** One comment of a reviewer's thread on the PR/MR. */
interface ThreadComment {
  author: string
  /** Markdown, a third party's. */
  body: string
  at: string
  url?: string
}

/** The PR/MR thread a finding comes from: posting on it replies there. */
export interface Thread {
  forge: 'github' | 'gitlab'
  id: string
  url: string
  /** The reviewer's comment, then its replies. */
  comments: ThreadComment[]
  /** The code it was on is not at `line` in the head any more: `line` is only near it. */
  outdated?: boolean
  /** On the whole file, not on a line. */
  file?: boolean
}

export interface Finding {
  id: string
  topic: string
  bucket: Bucket
  /** `concern` when absent. */
  tag?: Tag
  title: string
  path: string
  /** The anchor line, new side, 1-based. */
  line: number
  excerpt: Excerpt
  /** A unified-diff hunk, shown in place of the excerpt when present. */
  hunk?: string
  marks?: Mark[]
  problem: string
  why: string
  fix: string
  /** The text to post, whole; required when the review is `theirs`, optional on `ours` with an `mr`. */
  comment?: string
  diagram?: Diagram
  related?: Related[]
  /** When it joined the review: set by the import, or by add.mjs. */
  addedAt?: string
  /** A verifier confirmed it; read only when the review's `verify` is true. */
  verified?: boolean
  /** The lens that found it (`/tranchant review`); absent, none did. */
  lens?: string
  /** Where a process review's finding comes from, `<stage> · <agent>` in the process's own words. */
  origin?: string
  /** The agent it comes from, as `add.mjs --origin` gave it: `px-<n>`, or `pr` for the runner. */
  originAgent?: string
  /** Who verified it when not Tranchant's verifier: the process's own step, `<stage> · <agent>`. */
  verifiedBy?: string
  /** The process's own word for what to do with it. */
  disposition?: string
  /** The PR/MR thread it comes from (`/tranchant comments`). */
  thread?: Thread
}

interface DiffRefs {
  baseSha: string
  headSha: string
  startSha: string
}

interface MergeRequest {
  /** `gitlab` when absent. */
  forge?: 'github' | 'gitlab'
  project: string | number
  iid: number
  url: string
  author?: string
  /** Who imported its threads: their comments read as theirs. */
  viewer?: string
  /** Required to post: a positioned comment needs all three. */
  diffRefs?: DiffRefs
}

/** A step prepare.mjs took for a request's review: read it, fetch its head, make its worktree. */
interface PreparationStep {
  step: 'read' | 'fetch' | 'worktree'
  detail: string
}

export interface Review {
  version: 1
  id: string
  createdAt: string
  project: string
  /** A request's review: the checkout its worktree (`project`) was made from. */
  checkout?: string
  /** A request's review: the steps that made its worktree, before its lenses. */
  preparation?: PreparationStep[]
  branch: string
  base: string
  headSha: string
  ownership: Ownership
  /** `complete` when absent: the producer wrote the review whole. */
  status?: Status
  /** The lenses `/tranchant review` ran. */
  lenses?: LensRecord[]
  /** The group of lenses it ran, when it ran one. */
  group?: string
  /** A battle review: its two groups, and the group each lens ran for. */
  battle?: BattleRecord
  /** The group's process it ran as written, by one runner (`pr-process`). */
  process?: {
    file: string
    summary?: 'process' | 'both'
    verification?: 'process' | 'both'
    /** Its stages, as the review planned them from its group's steps; absent when its group's process has no `stage` step. */
    steps?: PlannedStage[]
  }
  /** With `refused`. */
  refusal?: Refusal
  title: string
  mr?: MergeRequest
  jira?: { key: string; url: string }
  /** Markdown. */
  summary: string
  strengths?: string[]
  sources?: { codeReview?: number; reviewPr?: number; both?: number }
  /** Findings land unverified and a verifier confirms each: `/tranchant review` sets it. */
  verify?: boolean
  /** The page's Pause: no agent of the review's queue starts; `now` once Pause now ended those at work. */
  paused?: { at: string; now?: true }
  /** The page's Stop the review: no Resume, only Reset the review. */
  stopped?: { at: string }
  findings: Finding[]
}

export type State =
  | 'open'
  | 'queued'
  | 'working'
  | 'asking'
  | 'fixed'
  | 'posted'
  | 'moved'
  | 'dropped'
  | 'skipped'
  | 'failed'
  | 'stopped'

/** What the reviewer asks of a finding, as `POST /api/decisions` takes it. */
export type Action = 'fix' | 'post' | 'issue' | 'drop' | 'skip'

export interface DecisionInput {
  id: string
  action: Action
  /** `fix`: what the agent should know. */
  context?: string
  /** `post`: the comment as the reviewer rewrote it, or the reply on a thread. */
  comment?: string
  /** `post` on a thread: resolve it once replied. */
  resolve?: boolean
  /** `post` on a thread: the `at` of the agent's message whose proposed reply it started from. */
  proposal?: string
  /** `drop`: why. */
  reason?: string
  /** `issue`: the issue as the reviewer wrote it. */
  title?: string
  body?: string
}

export interface DecisionsResult {
  applied: string[]
  refused: { id: string; reason: string }[]
}

interface Run {
  id: string
  agent?: string
  model?: string
  startedAt: string
  endedAt?: string
  /** Absent while running. */
  outcome?: 'fixed' | 'asking' | 'failed' | 'stopped'
  summary?: string
  changed?: string[]
}

interface Event {
  at: string
  state: State
  by: 'reviewer' | 'agent' | 'server'
  run?: string
  agent?: string
}

interface Option {
  label: string
  description?: string
}

interface Question {
  text: string
  options?: Option[]
  multiple?: boolean
  at: string
}

/** A finding's entry in decisions.json; a finding without one is `open`. */
interface SentReply {
  text: string
  url: string
  at: string
  resolved?: boolean
  proposal?: string
}

export interface FindingRecord {
  state: State
  /** `change`: the `at` of the discussion's message that asked for this fix. */
  decision?: {
    action: Action
    context?: string
    proposal?: string
    change?: string
    at: string
  }
  comment?: string
  question?: Question
  answer?: { text: string; choices?: string[]; at: string }
  /** `dropped`: the reviewer's words; `failed`: the error. */
  reason?: string
  /** `resolved` once its thread was resolved after a reply; `unresolved`, why it could not be. */
  posted?: {
    discussionId: string
    url: string
    at: string
    resolved?: boolean
    unresolved?: string
  }
  /** A reply on its thread aside from the moves (`repliesAside`): on its way, or `failed` and why; the state stays. */
  reply?: {
    text: string
    resolve?: boolean
    proposal?: string
    at: string
    failed?: string
  }
  /** The replies posted on its thread from the page, oldest first. */
  replies?: SentReply[]
  /** `issue`: its title and body; `url` and `ref` (`#12`) once created. */
  issue?: { title: string; body: string; url?: string; ref?: string; at?: string }
  runs: Run[]
  events: Event[]
  cancellation?: { at: string; changed: string[]; steps: number; run?: string }
}

/** One line of a run file: a tool the agent's hooks recorded. */
export interface Step {
  at: number
  /** `start`, `read`, `edit`, `write`, `bash`, `search`, `note` or `tool`; a review agent's last is `end`. */
  kind: string
  label: string
  state: 'running' | 'done' | 'failed'
  detail?: string
  /** `start` only. */
  model?: string
}

/** An agent of `/tranchant review`: the summary agent (`sm-summary`), a lens's reviewer (`rv-…`) or a finding's verifier (`vf-…`). */
export interface ReviewAgent {
  name: string
  running: boolean
  /** `interrupted`: Pause now ended it; it runs again from the start on Resume. */
  outcome?: 'done' | 'failed' | 'interrupted'
  /** Running, though the hooks could not stop it (TaskStop): Reset is refused until its end. */
  stuck?: true
  /** Its last 50 steps. */
  steps: Step[]
}

/** What the agent proposes the reviewer carries over to a decision. */
interface Proposal {
  /** The fix's context. */
  fix?: string
  /** The comment to post. */
  comment?: string
  /** The reason to drop. */
  drop?: string
}

export interface Message {
  by: 'reviewer' | 'agent'
  /** Markdown, from the agent. */
  text: string
  at: string
  proposal?: Proposal
  /** The agent ended, was stopped or never started before it answered; or a change went no further. */
  failed?: true
  /** The reviewer's: it asks for a change to the code, or answers the question its agent asked. */
  change?: true
  /** The result of a change: the runs it took, if any started, and the state they left the finding in. */
  runs?: string[]
  outcome?: State
}

/** A finding's discussion with an agent, as `/api/review` sends it. */
export interface Discussion {
  messages: Message[]
  /** While the agent answers: its last step. */
  step?: Step
}

/** One model's counts in an agent's figure. */
interface ModelUsage {
  model: string
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

/** A figure as `/api/review` answers it: `tokens`, its four counts summed over its models. */
export interface Usage {
  models: ModelUsage[]
  tokens: number
  usd?: number
  hasUnknownPrice?: true
  /** A last reading, or a sum with a part not reported: a floor. */
  partial?: true
}

export type UsageKind =
  | 'summary'
  | 'reviewers'
  | 'process'
  | 'verifiers'
  | 'fixes'
  | 'discussions'
  | 'cleanings'

interface KindUsage {
  kind: UsageKind
  agents: number
  usage: Usage | null
}

/** A finding's verification, discussion or run: its agents summed; `usage` null when none reported. */
export interface UsagePart {
  usage: Usage | null
  running?: true
}

/** What a finding's agents spent. */
export interface FindingUsage {
  id: string
  /** Every fix's agent, the ones that ended with no run included. */
  fixes: Usage | null
  /** Null when it had none. */
  verifier: UsagePart | null
  discussion: UsagePart | null
  /** One per run of its record, by the run's id. */
  runs: (UsagePart & { id: string })[]
  /** Its fixes' agents on no run: ended or at work before their claim. */
  unclaimed: UsagePart | null
  usage: Usage | null
  running?: true
}

/** What the review's agents spent, summed by the server (`/api/review`'s `usage`). */
export interface ReviewUsage {
  /** Null when no agent reported a figure. */
  total: Usage | null
  kinds: KindUsage[]
  /** The most tokens first. */
  lenses: {
    lens: string
    reviewer: Usage | null
    verifiers: Usage | null
    tokens: number
  }[]
  /** By finding id, in id order. */
  findings: FindingUsage[]
  reset: {
    usage: Usage | null
    kinds: KindUsage[]
    lenses: { lens: string; reviewer: Usage | null; verifiers: Usage | null }[]
  } | null
  /** By run name: `rv-bugs`, `rv-bugs#2`, `vf-f-03`, `ds-f-03`, `sm-summary`, `fix:f-03:r1`, `fix:f-03`, `cl-…`. */
  notReported: string[]
  partial: string[]
  /** An agent it counts still works. */
  running: boolean
  /** A process review's spend by stage, agent and part; null for a review with no process, absent from older servers. */
  process?: ProcessSplit | null
  /** The files its agents read that cost the most, an estimate, the costliest first; absent from older servers. */
  files?: FileCost[]
}

/** A child of the process's runner in a stage's row: its tokens null when it reported none; its turns in the ledger. */
interface SplitChild {
  name: string
  description?: string
  part?: string
  tokens: number | null
  partial?: true
  running?: true
  turns?: number
}

/**
 * A stage's funnel: the candidates its agents raised, as the process's tables
 * name their origin (null when none does), the findings of theirs the
 * process added, those kept, and the stage's tokens per finding kept.
 */
interface StageFunnel {
  candidates: number | null
  added: number
  kept: number
  perKept: number | null
}

/** A stage of a process review, split: `name` null for its agents started under no stage; `runner` null when nothing split the runner's figure. */
export interface SplitStage {
  name: string | null
  shown?: string
  /** How it splits its work among its agents, as the process's import read it. */
  parts?: string
  runs?: number
  runner: number | null
  agents: number
  tokens: number
  running?: true
  children: SplitChild[]
  byPart: { part: string; agents: number; tokens: number }[]
  funnel: StageFunnel
}

/**
 * A process review's spend, in tokens: the runner's in each stage (split by
 * its figure at each stage's start and end, `marks`, by its turns, `ledger`,
 * or not, `none`), before any (`setup`), between or after them (`outside`)
 * and left unsplit; its agents', by stage and part. `difference`: the total
 * less every row, never hidden.
 */
export interface ProcessSplit {
  total: number
  runner: number | null
  running?: true
  /** A run of the runner reported no figure, or a partial one: the runner's rows are floors. */
  partial?: true
  splitBy: 'marks' | 'ledger' | 'none'
  setup: number | null
  outside: number | null
  unsplit: number
  stages: SplitStage[]
  runnerFindings: { candidates: number | null; added: number; kept: number }
  difference: number
  problems?: string[]
}

/** A file the review's agents read: its tokens an estimate, its size times the turns that sent it again. */
export interface FileCost {
  path: string
  reads: number
  /** Its largest read, in characters, and in tokens as the server estimates them. */
  size: number
  sizeTokens: number
  tokens: number
  agents: string[]
}

/**
 * What a review waiting to start should spend, from the project's past
 * reviews (`/api/review`'s `estimate`). The page sums the lenses its switches
 * turn on.
 */
export interface Estimate {
  /** Whether a past review of the project recorded its tokens. */
  recorded: boolean
  /** The summary agent's median; null with none. */
  summary: EstimatePart | null
  /** Each lens that reads a changed file and has a past run, on or off. */
  lenses: (EstimatePart & { name: string; perFile: number; runs: number })[]
}

/** A figure of the estimate, and the past reviews (folder names) it comes from. */
interface EstimatePart {
  tokens: number
  reviews: string[]
}

/** A stage of a group's process, as a review plans it: the name its runner gives, what the page shows. */
export interface PlannedStage {
  name: string
  shown?: string
  slot?: 'summary' | 'verification'
  /** How it splits its work among its agents. */
  parts?: string
}

/** A stage a process's runner said it started (`stage.mjs`), `endedAt` once it said it ended. */
interface ProcessStage {
  name: string
  state: 'running' | 'done'
  /** Its last start. */
  startedAt: number
  endedAt?: number
  /** How many times it started, when more than once. */
  runs?: number
  /** How many agents its last start said it starts. */
  expect?: number
}

/** An agent a process's runner started (`px-<n>`): what its Agent call said it does, its stage, its parent agent and when it started. */
export interface ProcessChild {
  name: string
  agent: string
  description?: string
  stage?: string
  /** Its part of its stage's work: its description's `[part]`. */
  part?: string
  parent?: string
  /** Absent from older servers, and when its run file does not say. */
  startedAt?: number
}

/** How the page colours a status word of a report. */
export type ReportTone = 'ok' | 'broken' | 'uncertain' | 'none'

/** A row of a report: one cell per column, its status word (one of the report's `statuses`) and its details, Markdown; the server checked both (`checkReport`). */
export interface ReportRow {
  cells: string[]
  status?: string
  details?: string
  /** The agent a candidate comes from: `px-<n>`, or `pr` for the runner. */
  origin?: string
}

/** A table a process published (`report.mjs`), its status words the process's own, each with its tone. */
export interface ProcessReport {
  /** Its file's name less `.json`, from its title. */
  slug: string
  title: string
  columns: string[]
  rows: ReportRow[]
  statuses?: Record<string, ReportTone>
}

export interface ProcessRun {
  stages: ProcessStage[]
  children: ProcessChild[]
  /** The tables it published, in the order their titles were first published; absent from older servers. */
  reports?: ProcessReport[]
  /** What could not be read, each `<stages | agents | reports>: <reason>` as Tranchant found it (the Reports page keeps those of `reports: `); what was read still shows. */
  problems?: string[]
}

/** What `GET /api/review` answers. */
export interface ReviewPayload {
  review: Review
  findings: Record<string, FindingRecord>
  /** By finding id: the last 50 steps of its run in progress. */
  runs: Record<string, Step[]>
  /** The review's agents, in the order they started; absent from older servers. */
  reviewers?: ReviewAgent[]
  /** The Lenses step of a `/tranchant review` review, once it started. */
  lenses?: LensesProgress
  /** By finding id; absent from older servers. */
  discussions?: Record<string, Discussion>
  /** Absent from older servers, and when it could not be read. */
  usage?: ReviewUsage
  /** While the review waits to start; absent from older servers, and when it could not be read. */
  estimate?: Estimate
  /** A battle's pairs the reviewer split (Not the same), each two finding ids. */
  splits?: [string, string][]
  /** A process review's: the stages its runner named, the agents it started and the reports it published; absent for any other review, and from older servers. */
  process?: ProcessRun
  head: { reviewed: string; current: string | null }
}

export type Records = Record<string, FindingRecord>

export const stateOf = (records: Records, id: string): State =>
  records[id]?.state ?? 'open'

export const BUCKET_LABELS: Record<Bucket, string> = {
  review: 'Needs your review',
  auto: 'Safe to auto-fix',
}

/** What a state means to the reviewer; the page shows GROUP_LABELS, never a state's name. */
type Group = 'toDo' | 'inProgress' | 'needsYou' | 'done' | 'setAside'

// Exhaustive so a new state cannot drop out of the header unnoticed at compile time.
const GROUP_OF: Record<State, Group> = {
  open: 'toDo',
  queued: 'inProgress',
  working: 'inProgress',
  asking: 'needsYou',
  failed: 'needsYou',
  fixed: 'done',
  posted: 'done',
  moved: 'done',
  dropped: 'setAside',
  skipped: 'setAside',
  stopped: 'setAside',
}

export const GROUP_LABELS: Record<Group, string> = {
  toDo: 'To do',
  inProgress: 'In progress',
  needsYou: 'Needs you',
  done: 'Done',
  setAside: 'Set aside',
}

export const stateLabel = (state: State) => GROUP_LABELS[GROUP_OF[state]]

// One class per group, so states that mean the same look the same.
export const GROUP_CLASSES: Record<Group, string> = {
  toDo: 'tr-chip tr-chip--to-do',
  inProgress: 'tr-chip tr-chip--in-progress',
  needsYou: 'tr-chip tr-chip--needs-you',
  done: 'tr-chip tr-chip--done',
  setAside: 'tr-chip tr-chip--set-aside',
}

// decisions.json is not checked state by state: an unknown one keeps the chip's shape.
export const groupClass = (group: Group) =>
  Object.hasOwn(GROUP_CLASSES, group) ? GROUP_CLASSES[group] : 'tr-chip'

export const stateClass = (state: State) => groupClass(GROUP_OF[state])

/** What the chip's group hides: which of its states the finding is in. */
export const STATE_DETAILS: Record<State, string> = {
  open: 'Nothing decided yet',
  queued: 'Waiting for its agent to start',
  working: 'An agent is fixing it',
  asking: 'The agent asks you a question',
  failed: 'The fix, the post or the issue did not land',
  fixed: 'Fixed on the working tree',
  posted: 'Posted on the merge request',
  moved: 'Moved to an issue, to settle later',
  dropped: 'You chose not to act on it',
  skipped: 'Skipped for now',
  stopped: 'You stopped its agent: it may have left changes',
}

export const tagOf = (finding: Pick<Finding, 'tag'>): Tag => finding.tag ?? 'concern'

/** The findings no verifier confirmed yet, in a review whose findings are verified. */
export const unverifiedIds = (review: Pick<Review, 'verify' | 'findings'>) =>
  new Set(
    review.verify
      ? review.findings.filter((one) => one.verified !== true).map((one) => one.id)
      : [],
  )

/** The filter's value for the findings no step of the process raised. */
export const NO_ORIGIN = ''

/**
 * The origins the findings name, in the order they first appear, each with
 * how many name it; last, `NO_ORIGIN` with how many name none (an empty
 * origin is none), when some do. Empty when no finding names an origin.
 */
export function originsOf(
  findings: readonly Pick<Finding, 'origin'>[],
): { origin: string; count: number }[] {
  const byOrigin = new Map<string, number>()
  for (const { origin } of findings)
    if (origin) byOrigin.set(origin, (byOrigin.get(origin) ?? 0) + 1)
  if (!byOrigin.size) return []
  const without = findings.filter((one) => !one.origin).length
  return [
    ...[...byOrigin].map(([origin, count]) => ({ origin, count })),
    ...(without ? [{ origin: NO_ORIGIN, count: without }] : []),
  ]
}

/** Who verified a finding, as its detail says it: the process's own step, or Tranchant's verifier; nothing while no one did. */
export function verifierOf(
  review: Pick<Review, 'verify'>,
  finding: Pick<Finding, 'verified' | 'verifiedBy'>,
): string | undefined {
  if (finding.verifiedBy) return `By the process: ${finding.verifiedBy}`
  return review.verify && finding.verified === true
    ? 'Confirmed by Tranchant’s verifier'
    : undefined
}

/** Whether findings may still land: the page then shows the review in progress. */
export const isReviewing = (review: Pick<Review, 'status'>) =>
  review.status === 'reviewing' || review.status === 'preparing'

/** `6m 40s`, `52s`. */
export function formatDuration(ms: number) {
  const seconds = Math.max(0, Math.round(ms / 1000))
  const minutes = Math.floor(seconds / 60)
  return minutes ? `${minutes}m ${String(seconds % 60).padStart(2, '0')}s` : `${seconds}s`
}

export const plural = (count: number, noun: string, many = `${noun}s`) =>
  `${count} ${count === 1 ? noun : many}`

/** What decides posting: the MR and the commit reviewed. */
export type PostScope = Pick<Review, 'ownership' | 'mr' | 'headSha'>

/**
 * Why a review with an MR cannot post, as the store words it; undefined when
 * it can, or has no MR to post on at all (no reason worth showing then).
 */
export function staleMrReason(review: PostScope): string | undefined {
  const head = review.mr?.diffRefs?.headSha
  if (!head || head.startsWith(review.headSha) || review.headSha.startsWith(head))
    return undefined
  return review.ownership === 'theirs'
    ? 'the MR moved past the commit reviewed: review it again'
    : "push your branch first: the MR's head is not the one reviewed"
}

/** Posting needs an MR, whoever's, and its diff at the commit reviewed. */
export const canPost = (review: PostScope) =>
  !!review.mr?.diffRefs && !staleMrReason(review)

/** Whether posting on `finding` replies on its PR/MR thread, written in the page. */
export const repliesOn = (finding: Pick<Finding, 'thread'> | undefined) =>
  finding?.thread !== undefined

/** The forge's name for the review's change. */
export const changeName = (review: Pick<Review, 'mr'>) =>
  review.mr?.forge === 'github' ? 'pull request' : 'merge request'

/** The forge's mark of the change's number: `#7` on GitHub, `!12` on GitLab. */
export const changeRef = (mr: NonNullable<Review['mr']>) =>
  `${mr.forge === 'github' ? '#' : '!'}${mr.iid}`

/** A reply on the finding's thread is on its way: no other until it lands or fails. */
export const replyPending = (record: FindingRecord | undefined) =>
  !!record?.reply && !record.reply.failed

/**
 * The reply a thread's editor opens with: as last written, else after a
 * fix what changed, else nothing: the reviewer writes it. A thread answered
 * already opens empty, for its next reply.
 */
export function draftReply(record: FindingRecord | undefined): string {
  if (record?.reply) return record.reply.text
  if (record?.state === 'posted') return ''
  if (record?.comment) return record.comment
  const fixed = record?.runs.findLast((run) => run.outcome === 'fixed')
  return record?.state === 'fixed' && fixed?.summary ? `Fixed: ${fixed.summary}` : ''
}

/** One comment as the thread view shows it: the forge's, or a reply sent from the page. */
export interface ThreadItem {
  author: string
  body: string
  at?: string
  url?: string
  /** Written by the one who imported the threads. */
  mine: boolean
  /** A reply from the page: `sending` on its way, `failed` with why, `sent` posted. */
  sent?: 'sending' | 'failed' | 'sent'
  failed?: string
  resolved?: boolean
}

/**
 * A thread's comments, then the replies sent from the page that its import
 * does not hold yet, then the one on its way or failed.
 */
export function threadItems(
  thread: Thread,
  record: FindingRecord | undefined,
  viewer: string | undefined,
): ThreadItem[] {
  const items: ThreadItem[] = thread.comments.map((one) => ({
    ...one,
    mine: !!viewer && one.author === viewer,
  }))
  const me = viewer ?? 'you'
  const known = (reply: SentReply) =>
    thread.comments.some(
      (one) =>
        one.url === reply.url ||
        (one.author === viewer && one.body.trim() === reply.text.trim()),
    )
  for (const reply of record?.replies ?? []) {
    if (known(reply)) continue
    items.push({
      author: me,
      body: reply.text,
      at: reply.at,
      url: reply.url,
      mine: true,
      sent: 'sent',
      ...(reply.resolved && { resolved: true }),
    })
  }
  const first =
    record?.decision?.action === 'post' && record.comment ? record.comment : undefined
  if (record?.reply) {
    items.push({
      author: me,
      body: record.reply.text,
      mine: true,
      ...(record.reply.failed
        ? { sent: 'failed' as const, failed: record.reply.failed }
        : { sent: 'sending' as const }),
    })
  } else if (first && record?.state === 'queued') {
    items.push({ author: me, body: first, mine: true, sent: 'sending' })
  } else if (first && record?.state === 'failed') {
    items.push({
      author: me,
      body: first,
      mine: true,
      sent: 'failed',
      failed: record.reason ?? 'no reason given',
    })
  }
  return items
}

/**
 * Whether a reply took the agent's proposed one, `answer` the message that
 * proposed it: on its way or sent from its editor (`proposal`, even edited),
 * or in the thread with its text. A failed one takes nothing.
 */
export function replyTaken(
  thread: Thread,
  record: FindingRecord | undefined,
  viewer: string | undefined,
  answer: { at: string; text: string },
): boolean {
  const from = (one: { proposal?: string } | undefined) => one?.proposal === answer.at
  if (record?.reply && !record.reply.failed && from(record.reply)) return true
  if (
    record?.state === 'queued' &&
    record.decision?.action === 'post' &&
    from(record.decision)
  )
    return true
  if (record?.replies?.some(from)) return true
  return threadItems(thread, record, viewer).some(
    (item) =>
      item.mine && item.sent !== 'failed' && item.body.trim() === answer.text.trim(),
  )
}

/** A reply from the page resolved the thread. */
export const threadResolved = (record: FindingRecord | undefined) =>
  !!record?.replies?.some((one) => one.resolved) || !!record?.posted?.resolved

/** A finding a batch or a shortcut may post as is: it has its text. */
export const hasComment = (finding: Pick<Finding, 'comment'> | undefined) =>
  !!finding?.comment?.trim()

type Draftable = Pick<Finding, 'comment' | 'problem' | 'fix'>

/** The text a post sends: as last rewritten, else the finding's, else drafted from its problem and fix. */
export const draftComment = (
  finding: Draftable,
  record?: Pick<FindingRecord, 'comment'>,
) => record?.comment ?? finding.comment ?? `${finding.problem}\n\n${finding.fix}`

/** A post as a batch sends it: the finding's own comment goes as is, anything else with its text. */
export function postInput(
  finding: Draftable & Pick<Finding, 'id'>,
  record?: Pick<FindingRecord, 'comment'>,
): DecisionInput {
  const text =
    record?.comment ?? (hasComment(finding) ? undefined : draftComment(finding))
  return text?.trim()
    ? { id: finding.id, action: 'post', comment: text.trim() }
    : { id: finding.id, action: 'post' }
}

/**
 * The findings to mark as having a comment: only on your own MR, where a
 * finding may have none; someone else's review has one on every finding.
 */
export const commentedIds = (review: PostScope & Pick<Review, 'findings'>) =>
  new Set(
    review.ownership === 'ours' && canPost(review)
      ? review.findings.filter(hasComment).map((finding) => finding.id)
      : [],
  )

/** What `GET /api/tracker` answers: where the project's issues go, or why nowhere. */
export type Tracker =
  | {
      kind: 'github' | 'gitlab'
      /** The project's page on its host. */
      web: string
      /** The project's folder within its repository, `/`-terminated, or ''. */
      prefix: string
    }
  | { kind: null; reason: string }

/**
 * The anchor's file on the tracker: at the commit reviewed when it is the
 * MR's head (so on the remote), else on the branch; undefined with no tracker.
 */
export function anchorUrl(
  finding: Pick<Finding, 'path' | 'line'>,
  review: PostScope & Pick<Review, 'branch'>,
  tracker: Tracker | undefined,
): string | undefined {
  if (!tracker?.kind) return undefined
  const ref = canPost(review) ? review.headSha : review.branch
  const file = `${tracker.prefix}${finding.path}`
    .split('/')
    .map(encodeURIComponent)
    .join('/')
  const blob = tracker.kind === 'gitlab' ? '-/blob' : 'blob'
  return `${tracker.web}/${blob}/${encodeURIComponent(ref).replaceAll('%2F', '/')}/${file}#L${finding.line}`
}

/** A fence longer than any run of backticks in `lines`, so none closes it. */
const fenceFor = (lines: readonly string[]) => {
  const longest = Math.max(
    0,
    ...lines.flatMap((line) => line.match(/`+/g) ?? []).map((run) => run.length),
  )
  return '`'.repeat(Math.max(3, longest + 1))
}

type Issuable = Pick<
  Finding,
  'id' | 'title' | 'path' | 'line' | 'problem' | 'why' | 'fix' | 'excerpt'
>

/** The issue the page prefills for a finding: its title, and its problem, why, fix, anchor and excerpt. */
export function draftIssue(
  finding: Issuable,
  review: PostScope & Pick<Review, 'branch'>,
  tracker: Tracker | undefined,
): { title: string; body: string } {
  const anchor = `${finding.path}:${finding.line}`
  const url = anchorUrl(finding, review, tracker)
  const fence = fenceFor(finding.excerpt.lines)
  const language = /\.([A-Za-z0-9]+)$/.exec(finding.path)?.[1] ?? ''
  const source = review.mr
    ? `[${review.mr.url}](${review.mr.url})`
    : `the branch \`${review.branch}\``
  const body = [
    finding.problem,
    `**Why.** ${finding.why}`,
    `**Fix.** ${finding.fix}`,
    url ? `[\`${anchor}\`](${url})` : `\`${anchor}\``,
    [`${fence}${language}`, ...finding.excerpt.lines, fence].join('\n'),
    `_Found reviewing ${source}; left for later._`,
  ].join('\n\n')
  return { title: finding.title, body }
}

/** An issue as a batch sends it: drafted, the reviewer editing none. */
export const issueInput = (
  finding: Issuable,
  review: PostScope & Pick<Review, 'branch'>,
  tracker: Tracker | undefined,
): DecisionInput => ({
  id: finding.id,
  action: 'issue',
  ...draftIssue(finding, review, tracker),
})

// A comment posted never rules out the change: posted is no end for a fix.
const FIX_FROM = new Set<State>([
  'open',
  'posted',
  'dropped',
  'skipped',
  'failed',
  'stopped',
])
const POST_FROM = new Set<State>(['open', 'dropped', 'skipped', 'failed'])
// Settled already, a thread still gets its replies: no move, a record of their own.
const REPLY_IN = new Set<State>(['fixed', 'posted'])
// A fix under way, `stopped` included: a reply on its thread leaves it be.
const FIX_UNDERWAY = new Set<State>(['queued', 'working', 'asking', 'stopped'])
const REPLY_FROM = new Set<State>([...POST_FROM, ...REPLY_IN])
const ISSUE_FROM = POST_FROM
// Nothing has landed in these states: a reviewer may still drop or skip.
const UNDECIDED: readonly State[] = ['open', 'queued', 'asking', 'failed', 'stopped']
const DROP_FROM = new Set<State>([...UNDECIDED, 'skipped'])
const SKIP_FROM = new Set<State>([...UNDECIDED, 'dropped'])

// As lib/discussion.mjs: nothing settled, and no agent on the finding; a
// PR/MR thread lives on once fixed or replied on.
const DISCUSS_IN = new Set<State>(['open', 'skipped', 'failed', 'stopped'])
const THREAD_DISCUSS_IN = new Set<State>([...DISCUSS_IN, ...REPLY_IN])

/** Whether the reviewer may write in the finding's discussion: else it reads as it stands. */
export const discussable = (state: State, finding?: Pick<Finding, 'thread'>) =>
  (finding?.thread ? THREAD_DISCUSS_IN : DISCUSS_IN).has(state)

/** The reviewer's last message waits for the agent's answer, or for the change it asked for. */
export const isWaiting = (discussion: Discussion | undefined) =>
  discussion?.messages.at(-1)?.by === 'reviewer'

// As lib/store.mjs's `underWay`: a fix, a post or an issue holds the finding.
const UNDER_WAY = new Set<State>(['queued', 'working', 'asking'])

/** The findings that refuse a reset (lib/store.mjs's `underWay`): held, or a question awaiting its answer. */
export const underWayIds = (
  review: Pick<Review, 'findings'>,
  records: Records,
  discussions: Record<string, Discussion> | undefined,
) =>
  review.findings
    .map((one) => one.id)
    .filter(
      (id) =>
        UNDER_WAY.has(stateOf(records, id)) ||
        (isWaiting(discussions?.[id]) && !waitsForChange(discussions?.[id])),
    )

/** The reviewer's last message waits for the change it asked for. */
export const waitsForChange = (discussion: Discussion | undefined) =>
  isWaiting(discussion) && !!discussion?.messages.at(-1)?.change

// As lib/format.mjs's `change`: a thread's discussion asks for a change, once replied on or again once fixed.
const CHANGE_FROM = new Set<State>([
  'open',
  'posted',
  'skipped',
  'failed',
  'stopped',
  'fixed',
])

/** Whether the reviewer may ask, in the finding's discussion, for a change to the code. */
export const changeable = (state: State, finding?: Pick<Finding, 'thread'>) =>
  !!finding?.thread && CHANGE_FROM.has(state)

/** Whether a post may leave `state`, the review aside. */
export const postsFrom = (state: State) => POST_FROM.has(state)

/**
 * As lib/format.mjs: whether a reply on the finding's thread is no move but
 * a record of its own, settled already or while its fix is under way.
 */
export const repliesAside = (record: FindingRecord | undefined) =>
  !!record &&
  (REPLY_IN.has(record.state) ||
    (record.decision?.action === 'fix' && FIX_UNDERWAY.has(record.state)))

/** A move the page offers: the store's, `answer` being sent by the asking form. */
export type Move = Action | 'stop' | 'answer'

type Rule = (
  state: State,
  review: PostScope,
  finding?: Pick<Finding, 'thread'>,
) => boolean

/**
 * The store's moves table: a `fixed`, `posted` or `moved` finding is final,
 * but for a reply on the thread a fixed one came from.
 */
const MOVES: Record<Move, Rule> = {
  fix: (state) => FIX_FROM.has(state),
  post: (state, review, finding) =>
    repliesOn(finding)
      ? !!review.mr && REPLY_FROM.has(state)
      : canPost(review) && POST_FROM.has(state),
  issue: (state) => ISSUE_FROM.has(state),
  drop: (state) => DROP_FROM.has(state),
  skip: (state) => SKIP_FROM.has(state),
  stop: (state) => state === 'queued' || state === 'working',
  answer: (state) => state === 'asking',
}

/** Whether the store accepts `move` on a finding in `state`; `finding` decides what a post is. */
export const allows = (
  move: Move,
  state: State,
  review: PostScope,
  finding?: Pick<Finding, 'thread'>,
): boolean => MOVES[move](state, review, finding)

interface TopicGroup {
  topic: string
  findings: Finding[]
}

/** A group of the list: a disposition's, or a bucket's for the findings with none. */
export type FindingGroup = {
  /** Unique among the groups. */
  key: string
  label: string
  topics: TopicGroup[]
} & ({ bucket: Bucket; disposition?: never } | { disposition: string; bucket?: never })

const topicRank = (topic: string) => {
  const index = (TOPICS as readonly string[]).indexOf(topic)
  return index === -1 ? TOPICS.length : index
}

const byAnchor = (a: Finding, b: Finding) =>
  a.path.localeCompare(b.path) || a.line - b.line || a.id.localeCompare(b.id)

const VERIFICATION_REPORT = 'verification'

/**
 * The words of a process's verification report, in the order it first uses
 * them: its rows' statuses, then their cells, which may hold any text.
 */
export function dispositionOrder(
  reports: readonly ProcessReport[] | undefined,
): string[] {
  const rows = reports?.find((report) => report.slug === VERIFICATION_REPORT)?.rows ?? []
  return [
    ...new Set([
      ...rows.flatMap((row) => row.status ?? []),
      ...rows.flatMap((row) => row.cells),
    ]),
  ]
}

/** The findings' dispositions: those `order` names in its order, then the others as they first appear. */
export function dispositionsOf(
  findings: readonly Pick<Finding, 'disposition'>[],
  order: readonly string[] = [],
): string[] {
  const seen = [...new Set(findings.flatMap((finding) => finding.disposition ?? []))]
  const rank = (disposition: string) => {
    const index = order.indexOf(disposition)
    return index === -1 ? order.length : index
  }
  return seen.toSorted((a, b) => rank(a) - rank(b))
}

const byTopic = (findings: readonly Finding[]): TopicGroup[] =>
  [...new Set(findings.map((finding) => finding.topic))]
    .toSorted((a, b) => topicRank(a) - topicRank(b) || a.localeCompare(b))
    .map((topic) => ({
      topic,
      findings: findings.filter((finding) => finding.topic === topic).toSorted(byAnchor),
    }))

/**
 * By disposition (as `dispositionsOf` orders them), then by bucket (review
 * first) for the findings with none; within each, by topic (the seven in
 * order, unknown last), then `path:line`.
 */
export function groupFindings(
  findings: readonly Finding[],
  order: readonly string[] = [],
): FindingGroup[] {
  const groups: FindingGroup[] = dispositionsOf(findings, order).map((disposition) => ({
    key: `disposition:${disposition}`,
    label: disposition,
    disposition,
    topics: byTopic(findings.filter((finding) => finding.disposition === disposition)),
  }))
  for (const bucket of ['review', 'auto'] as const) {
    const inBucket = findings.filter(
      (finding) => finding.disposition === undefined && finding.bucket === bucket,
    )
    if (!inBucket.length) continue
    groups.push({
      key: `bucket:${bucket}`,
      label: BUCKET_LABELS[bucket],
      bucket,
      topics: byTopic(inBucket),
    })
  }
  return groups
}

/** The findings in the order the list shows them. */
export const orderedFindings = (
  findings: readonly Finding[],
  order: readonly string[] = [],
): Finding[] =>
  groupFindings(findings, order).flatMap((group) =>
    group.topics.flatMap((topic) => topic.findings),
  )

/** An agent waits for an answer, or a fix did not land: the reviewer must act. */
export const needsYou = (state: State) => GROUP_OF[state] === 'needsYou'

/** The header's counts, by what each finding's state means to the reviewer. */
export function counts(review: Pick<Review, 'findings'>, records: Records) {
  const tally: Record<Group, number> = {
    toDo: 0,
    inProgress: 0,
    needsYou: 0,
    done: 0,
    setAside: 0,
  }
  for (const finding of review.findings) tally[GROUP_OF[stateOf(records, finding.id)]]++
  return tally
}

/**
 * Of `ids`, the findings `action` can move now; a batch applies only to
 * those. A thread's reply is written finding by finding: never in a batch.
 */
export const applicable = (
  ids: Iterable<string>,
  action: Action,
  records: Records,
  review: PostScope & Pick<Review, 'findings'>,
): string[] =>
  [...ids].filter((id) => {
    const finding = review.findings.find((one) => one.id === id)
    if (action === 'post' && repliesOn(finding)) return false
    return allows(action, stateOf(records, id), review, finding)
  })

/** Ids of the findings in `bucket`. */
export const idsInBucket = (review: Pick<Review, 'findings'>, bucket: Bucket) =>
  review.findings.filter((finding) => finding.bucket === bucket).map((f) => f.id)

/**
 * The first `open` finding after `id` in `ordered`, wrapping once; `id`
 * itself never: `records` may predate the decision on it.
 */
export function nextOpen(
  ordered: readonly Pick<Finding, 'id'>[],
  records: Records,
  id: string,
): string | undefined {
  const index = ordered.findIndex((finding) => finding.id === id)
  for (let step = 1; step <= ordered.length; step++) {
    const next = ordered[(index + step) % ordered.length]
    if (next && next.id !== id && stateOf(records, next.id) === 'open') return next.id
  }
  return undefined
}

/** Ids of the findings nothing was decided on. */
export const openIds = (review: Pick<Review, 'findings'>, records: Records) =>
  review.findings
    .filter((finding) => stateOf(records, finding.id) === 'open')
    .map((finding) => finding.id)

/** The model of a run, named as the reviewer knows it: its family, else the id. */
export const modelName = (model: string) =>
  /opus|sonnet|haiku|fable/i.exec(model)?.[0].toLowerCase() ?? model
