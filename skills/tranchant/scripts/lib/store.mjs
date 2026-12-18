import {
  appendFile,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { errorCode } from './errors.mjs'
import { withFileLock } from './filelock.mjs'
import {
  AGENT_ENDED_REASON,
  DECISIONS_VERSION,
  FormatError,
  MOVES,
  canMove,
  contentOf,
  currentRun,
  nextRunId,
  oneLine,
  parseDecisions,
  postBlocker,
  forgeOf,
  problemsText,
  replyPending,
  repliesAside,
  repliesOn,
  stateWords,
  isSettled,
  statusOf,
  validateEnvelope,
  validateFinding,
} from './format.mjs'

/** @typedef {import('./format.mjs').Actor} Actor */
/** @typedef {import('./format.mjs').Decisions} Decisions */
/** @typedef {import('./format.mjs').Entry} Entry */
/** @typedef {import('./format.mjs').Finding} Finding */
/** @typedef {import('./format.mjs').Move} Move */
/** @typedef {import('./format.mjs').Option} Option */
/** @typedef {import('./format.mjs').Review} Review */
/** @typedef {import('./format.mjs').Run} Run */
/** @typedef {import('./format.mjs').State} State */
/** @typedef {import('./format.mjs').Step} Step */

/** The most options a question may offer the reviewer. */
export const MAX_OPTIONS = 6
/** The most steps of a run in progress the review lists. */
const PROGRESS_SHOWN = 50
const MAX_SUMMARY = 2000
/** What summarize.mjs takes: a Change Map and a few sentences, a few strengths. */
const MAX_REVIEW_SUMMARY = 12_000
const MAX_STRENGTHS = 10
const MAX_STRENGTH = 500
const MAX_TEXT = 4000
/** The replies a finding's thread keeps: the page shows them until a refresh reads them. */
const MAX_REPLIES = 50
/** An issue's title and body: GitLab caps a title at 255 characters, GitHub a body at 65,536. */
export const MAX_ISSUE_TITLE = 255
export const MAX_ISSUE_BODY = 60_000
/** A model id is short (`claude-opus-5-5`): the hooks' value, kept bounded. */
const MAX_MODEL = 100
export const WRITE_KINDS = new Set(['edit', 'write', 'multiedit'])
// What the agent says and thinks accompanies its steps; it is not one.
const NARRATION_KINDS = new Set(['note', 'thinking', 'message'])

/** A refusal a script reports and exits on, with nothing written. */
export class StoreRefusal extends Error {}

/** @param {State} state */
const isWorking = (state) => state === 'working'

/**
 * Refuses `what` (Pause, Resume, Stop) unless the review's agents run: a
 * `/tranchant review` (its `lenses` recorded), `reviewing`, not stopped.
 * @param {Omit<Review, 'findings'>} envelope
 * @param {string} what
 */
function refuseUnlessRunning(envelope, what) {
  if (!envelope.lenses)
    throw new StoreRefusal(`${what} refused: only a /tranchant review runs agents`)
  if (envelope.stopped) throw new StoreRefusal(`${what} refused: the review is stopped`)
  if (statusOf(envelope) !== 'reviewing')
    throw new StoreRefusal(`${what} refused: the review is ${statusOf(envelope)}`)
}

/**
 * What holds the findings `busy` names, in one line for a refusal.
 * @param {{ id: string, what: 'fix' | 'answer' }[]} busy
 */
export function busyText(busy) {
  const ids = (/** @type {'fix' | 'answer'} */ what) =>
    busy.filter((one) => one.what === what).map((one) => one.id)
  const [held, asked] = [ids('fix'), ids('answer')]
  return [
    held.length && `${held.join(', ')} still under way (a fix, a post or an issue)`,
    asked.length && `${asked.join(', ')} waiting for an answer`,
  ]
    .filter(Boolean)
    .join('; ')
}

/** The step file of finding `id`'s run in progress. */
export const progressPath = (/** @type {string} */ dir, /** @type {string} */ id) =>
  path.join(dir, 'runs', `${id}.jsonl`)
/** Every step of the runs of finding `id` that ended. */
export const historyPath = (/** @type {string} */ dir, /** @type {string} */ id) =>
  path.join(dir, 'runs', `${id}.history.jsonl`)
/** The file of finding `id`: one per finding, under `findings/`. */
export const findingPath = (/** @type {string} */ dir, /** @type {string} */ id) =>
  path.join(dir, 'findings', `${id}.json`)

/** The files of `findings/` that hold a finding: `<id>.json`, nothing else. */
const FINDING_FILE = /^([\w-]{1,64})\.json$/
/** The run file of a review agent: `reviewers/<name>.jsonl`. */
const AGENT_FILE = /^([\w-]{1,80})\.jsonl$/

/** The run file of review agent `name`. */
export const reviewAgentPath = (/** @type {string} */ dir, /** @type {string} */ name) =>
  path.join(dir, 'reviewers', `${name}.jsonl`)

/** Oldest first; two added the same millisecond by id. @type {(a: Finding, b: Finding) => number} */
const byArrival = (a, b) =>
  (a.addedAt ?? '').localeCompare(b.addedAt ?? '') || a.id.localeCompare(b.id)

/**
 * The steps of a run file, oldest first. A tool writes one line when it
 * starts and one when it ends or fails, both with its tool_use_id: they merge
 * into one step, where it started. Sorted by time.
 * @param {string} file
 * @param {number} [limit] The last ones.
 * @returns {Promise<Step[]>}
 */
async function readSteps(file, limit) {
  let lines
  try {
    lines = (await readFile(file, 'utf8')).trim().split('\n')
  } catch {
    return []
  }
  /** @type {Step[]} */
  const steps = []
  const byTool = new Map()
  for (const line of lines) {
    let step
    try {
      step = JSON.parse(line)
    } catch {
      continue
    }
    const started = step.id ? byTool.get(step.id) : undefined
    if (started) {
      Object.assign(started, step, { at: started.at })
    } else {
      steps.push(step)
      if (step.id) byTool.set(step.id, step)
    }
  }
  // By time: the hooks module writes what the agent says while hook.mjs
  // writes its tools, and either may land first.
  steps.sort((a, b) => (a.at ?? 0) - (b.at ?? 0))
  return limit ? steps.slice(-limit) : steps
}

/**
 * The finding's steps, oldest first: those of its run in progress, or with
 * `history`, of every run that ended.
 * @param {string} dir The review folder.
 * @param {string} id
 * @param {number} [limit] The last ones.
 * @param {{ history?: boolean }} [options]
 * @returns {Promise<Step[]>}
 */
export const readProgress = (dir, id, limit, { history = false } = {}) =>
  readSteps(history ? historyPath(dir, id) : progressPath(dir, id), limit)

/**
 * One review agent, the summary agent (`sm-summary`), a lens's reviewer
 * (`rv-<lens>`), a finding's verifier (`vf-<id>`) or its discussing agent (`ds-<id>`), as its run file tells it: running until the `end` after its last `start`.
 * `interrupted`: Pause now ended it, and it runs again from the start on Resume.
 * `stuck`: running, though the hooks' TaskStop did not end it: a reset is refused until its end (never for a discussing agent, `ds-<id>`, which belongs to its finding).
 * A note older than the `since` option is not: the agent ended with the session that ran it.
 * @typedef {{ name: string, running: boolean, stuck?: true, outcome?: 'done' | 'failed' | 'interrupted', steps: Step[] }} ReviewAgent
 */

/** The label of the `end` step of an agent Pause now ended: the hooks write it, readReviewAgents reads it. */
const INTERRUPTED = 'Interrupted'

/** The label of the note the hooks write on an agent TaskStop did not end. */
const NOT_STOPPED = 'Could not be stopped: runs until its turn ends'

/**
 * The review agents of the review, in the order they started.
 * @param {string} dir The review folder.
 * @param {number} [limit] The last steps of each.
 * @param {{ since?: number }} [options] `since`: when the Claude Code session that runs the server first served a review, in ms.
 * @returns {Promise<ReviewAgent[]>}
 */
export async function readReviewAgents(dir, limit = PROGRESS_SHOWN, { since = 0 } = {}) {
  const names = await readdir(path.join(dir, 'reviewers')).catch(() => [])
  /** @type {(ReviewAgent & { since: number })[]} */
  const agents = []
  for (const file of names) {
    const name = AGENT_FILE.exec(file)?.[1]
    if (!name) continue
    const all = await readSteps(reviewAgentPath(dir, name))
    // An agent interrupted then started again: its last start opens the run that counts.
    const last = all.findLastIndex((step) => step.kind === 'start')
    const run = all.slice(Math.max(last, 0))
    const end = run.findLast((step) => step.kind === 'end')
    const stuck =
      !end &&
      run.some(
        (step) => step.kind === 'note' && step.label === NOT_STOPPED && step.at >= since,
      )
    agents.push({
      name,
      since: all[0]?.at ?? 0,
      running: !end,
      ...(stuck && { stuck: /** @type {const} */ (true) }),
      ...(end && {
        outcome:
          end.state !== 'failed'
            ? 'done'
            : end.label === INTERRUPTED
              ? 'interrupted'
              : 'failed',
      }),
      steps: all.slice(-limit),
    })
  }
  return agents
    .toSorted((a, b) => a.since - b.since || a.name.localeCompare(b.name))
    .map(({ since: _since, ...agent }) => agent)
}

/**
 * The files the steps wrote: a failed write changed nothing; one cut short
 * by a stop may have.
 * @param {Step[]} steps
 */
const changedFiles = (steps) => [
  ...new Set(
    steps
      .filter((step) => WRITE_KINDS.has(step.kind) && step.state !== 'failed')
      .map((step) => step.label),
  ),
]

/**
 * Moves `entry` by `move`, or refuses a move the table of format.mjs
 * forbids: logs the event. Every state change goes through it.
 * @param {string} id
 * @param {Entry} entry
 * @param {Move} move
 * @param {{ by: Actor, run?: string, agent?: string }} how
 * @returns {string} When it moved.
 */
function apply(id, entry, move, { by, run, agent }) {
  if (!canMove(move, entry.state)) {
    throw new StoreRefusal(`${move} refused: finding ${id} is ${stateWords(entry.state)}`)
  }
  const at = new Date().toISOString()
  const { to } = MOVES[move]
  entry.events.push({
    at,
    state: to,
    by,
    ...(run ? { run } : {}),
    ...(agent ? { agent } : {}),
  })
  entry.state = to
  return at
}

/**
 * The store of one review's decisions: `decisions.json` and the run files
 * next to it. Every move of a finding goes through it; a refused one writes
 * nothing.
 * @param {string} dir The review folder, as open.mjs printed it.
 */
export function createStore(dir) {
  const reviewFile = path.join(dir, 'review.json')
  const decisionsFile = path.join(dir, 'decisions.json')
  const runsDir = path.join(dir, 'runs')
  const findingsDir = path.join(dir, 'findings')
  /** The finding files found unsound, each said once on stderr. @type {Set<string>} */
  const warned = new Set()

  /**
   * The findings of `findings` a fix, a post or an issue holds, or whose
   * discussion waits for its answer. A discussion that is not JSON waits for
   * nothing: no agent can read it either; one it cannot read throws, its reason said.
   * @param {{ id: string }[]} findings
   * @param {{ findings: Record<string, { state: string }> }} decisions
   */
  async function busyIn(findings, decisions) {
    /** @type {{ id: string, what: 'fix' | 'answer' }[]} */
    const busy = []
    for (const { id } of findings) {
      const state = decisions.findings[id]?.state
      if (state === 'queued' || state === 'working' || state === 'asking')
        busy.push({ id, what: 'fix' })
      else if (await waitsForAnswer(id)) busy.push({ id, what: 'answer' })
    }
    return busy
  }

  /** @param {string} id */
  async function waitsForAnswer(id) {
    let text
    try {
      text = await readFile(path.join(dir, 'discussions', `${id}.json`), 'utf8')
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return false
      throw error
    }
    try {
      const last = JSON.parse(text)?.messages?.at(-1)
      // A change asked for waits for its fix, not for an answer (lib/discussion.mjs's waitsForAnswer).
      return last?.by === 'reviewer' && !last.change
    } catch {
      return false
    }
  }

  /**
   * The review's envelope, as review.json holds it: its findings, if any
   * are still inline, left as they are.
   * @returns {Promise<Review>}
   */
  async function readEnvelope() {
    let text
    try {
      text = await readFile(reviewFile, 'utf8')
    } catch (error) {
      if (errorCode(error) === 'ENOENT')
        throw new StoreRefusal(`no review.json in ${dir}`)
      throw error
    }
    let envelope
    try {
      envelope = JSON.parse(text)
    } catch {
      throw new StoreRefusal(`${reviewFile} is not JSON`)
    }
    const problems = validateEnvelope(envelope)
    if (problems.length) throw new StoreRefusal(problemsText(problems))
    return envelope
  }

  /**
   * `value` when it is a sound finding, named `id` when its file names one;
   * else undefined, said once on stderr: one unsound file never takes the
   * page down.
   * @param {any} value
   * @param {boolean} theirs
   * @param {string} where
   * @param {string} [id]
   * @param {string} [forge] The review's PR/MR's.
   * @returns {Finding | undefined}
   */
  function soundFinding(value, theirs, where, id, forge) {
    const problems = validateFinding(value, { theirs, where, forge })
    const sound = problems.length === 0 ? value : undefined
    if (sound && (id === undefined || sound.id === id)) return sound
    const why = sound
      ? `${where}: its id is ${sound.id}, not ${id}`
      : problemsText(problems)
    if (!warned.has(why)) {
      warned.add(why)
      console.error(`tranchant: ${why}; the finding is left out`)
    }
    return undefined
  }

  /**
   * The findings of `findings/`, oldest first; those still inline in
   * review.json when the folder holds none (imported before it existed).
   * @param {Review} envelope
   * @returns {Promise<Finding[]>}
   */
  async function readFindings(envelope) {
    const theirs = envelope.ownership === 'theirs'
    const names = await readdir(findingsDir).catch(() => [])
    /** @type {Finding[]} */
    const found = []
    for (const name of names) {
      const id = FINDING_FILE.exec(name)?.[1]
      if (!id) continue
      const file = path.join(findingsDir, name)
      let value
      try {
        value = JSON.parse(await readFile(file, 'utf8'))
      } catch (error) {
        const why = `findings/${name}: ${error instanceof Error ? error.message : String(error)}`
        if (!warned.has(why)) {
          warned.add(why)
          console.error(`tranchant: ${why}; the finding is left out`)
        }
        continue
      }
      const finding = soundFinding(
        value,
        theirs,
        `findings/${name}`,
        id,
        forgeOf(envelope),
      )
      if (finding) found.push(finding)
    }
    if (found.length || !Array.isArray(envelope.findings))
      return found.toSorted(byArrival)
    return envelope.findings.flatMap((finding, i) => {
      const sound = soundFinding(
        finding,
        theirs,
        `review.json findings[${i}]`,
        undefined,
        forgeOf(envelope),
      )
      return sound ? [sound] : []
    })
  }

  /**
   * The review as it stands: its envelope, and its findings in the order they
   * were added. Read anew each time: a review grows while its producer runs.
   * @returns {Promise<Review>}
   */
  async function readReview() {
    const envelope = await readEnvelope()
    return { ...envelope, findings: await readFindings(envelope) }
  }

  // Written to a temp file first, like the decisions: the server reads the folder on every change.
  /** @param {Finding} finding */
  async function writeFinding(finding) {
    await mkdir(findingsDir, { recursive: true })
    const target = findingPath(dir, finding.id)
    const temp = path.join(findingsDir, `.${finding.id}.${process.pid}.tmp`)
    await writeFile(temp, `${JSON.stringify(finding, null, 2)}\n`)
    await rename(temp, target)
  }

  /** @param {Omit<Review, 'findings'> & { findings?: Finding[] }} envelope */
  async function writeEnvelope(envelope) {
    const temp = `${reviewFile}.${process.pid}.tmp`
    await writeFile(temp, `${JSON.stringify(envelope, null, 2)}\n`)
    await rename(temp, reviewFile)
  }

  /**
   * The decisions; none yet is an empty file. One in another format is
   * refused, and left untouched.
   * @returns {Promise<Decisions>}
   */
  async function readDecisions() {
    let text
    try {
      text = await readFile(decisionsFile, 'utf8')
    } catch (error) {
      if (errorCode(error) === 'ENOENT')
        return { version: DECISIONS_VERSION, findings: {} }
      throw error
    }
    try {
      return parseDecisions(text, decisionsFile)
    } catch (error) {
      if (error instanceof FormatError) throw new StoreRefusal(error.message)
      throw error
    }
  }

  // Written to a temp file first: the server and the agents' scripts read it concurrently.
  /** @param {Decisions} decisions */
  async function writeDecisions(decisions) {
    await mkdir(dir, { recursive: true })
    const temp = `${decisionsFile}.${process.pid}.tmp`
    await writeFile(temp, `${JSON.stringify(decisions, null, 2)}\n`)
    await rename(temp, decisionsFile)
  }

  /** @type {Promise<unknown>} */
  let queue = Promise.resolve()

  /**
   * Runs `task` after the previous one, so reads and writes never interleave.
   * @template T
   * @param {() => Promise<T>} task
   * @returns {Promise<T>}
   */
  const serialise = (task) => {
    const next = queue.then(task, task)
    queue = next.catch(() => undefined)
    return next
  }

  /**
   * A read-modify-write: in order within this process, and under the file
   * lock against the others.
   * @template T
   * @param {() => Promise<T>} task
   * @returns {Promise<T>}
   */
  const exclusive = (task) => serialise(() => withFileLock(decisionsFile, task))

  /**
   * Runs `change` on finding `id`'s entry, under the lock, and writes the
   * result. Throwing a StoreRefusal from it writes nothing.
   * @template T
   * @param {string} id
   * @param {(entry: Entry, finding: Finding, review: Review) => Promise<T> | T} change
   * @returns {Promise<T>}
   */
  const changeOne = (id, change) =>
    exclusive(async () => {
      const known = await readReview()
      const finding = known.findings.find((one) => one.id === id)
      if (!finding) throw new StoreRefusal(`no finding ${id} in the review`)
      const decisions = await readDecisions()
      const entry = (decisions.findings[id] ??= { state: 'open', runs: [], events: [] })
      const result = await change(entry, finding, known)
      await writeDecisions(decisions)
      return result
    })

  /**
   * Moves the run's steps to the finding's history, each tagged with `run`
   * when the hooks did not tag it, and drops the run file.
   * @param {string} id
   * @param {string} [run]
   */
  async function endRun(id, run) {
    const lines = (await readFile(progressPath(dir, id), 'utf8').catch(() => ''))
      .split('\n')
      .filter(Boolean)
      .flatMap((line) => {
        try {
          const step = JSON.parse(line)
          return [`${JSON.stringify(run && !step.run ? { ...step, run } : step)}\n`]
        } catch {
          return []
        }
      })
    if (lines.length) {
      await mkdir(runsDir, { recursive: true })
      await appendFile(historyPath(dir, id), lines.join(''))
    }
    await rm(progressPath(dir, id), { force: true })
  }

  /**
   * Ends the run in progress of `entry` with `outcome`, and files its steps.
   * @param {string} id
   * @param {Entry} entry
   * @param {Run | undefined} run
   * @param {Run['outcome']} outcome
   * @param {string} at
   * @param {Partial<Run>} [more]
   */
  async function finishRun(id, entry, run, outcome, at, more = {}) {
    if (run) Object.assign(run, { endedAt: at, outcome }, more)
    await endRun(id, run?.id)
  }

  /**
   * @param {string} id
   * @param {string} at When the reviewer stopped it: the `stopped` event's time.
   * @param {string} [run]
   * @returns {Promise<import('./format.mjs').Cancellation>}
   */
  async function cancellationOf(id, at, run) {
    const steps = await readProgress(dir, id)
    return {
      at,
      changed: changedFiles(steps),
      steps: steps.filter((step) => !NARRATION_KINDS.has(step.kind)).length,
      ...(run ? { run } : {}),
    }
  }

  /**
   * Refuses `what` on finding `id` once the person moved it from `open`.
   * @param {string} id
   * @param {string} what
   */
  async function refuseDecided(id, what) {
    const state = (await readDecisions()).findings[id]?.state ?? 'open'
    if (state !== 'open') {
      throw new StoreRefusal(`${what} refused: finding ${id} is ${stateWords(state)}`)
    }
  }

  /**
   * Writes an envelope the next read accepts: one it would refuse would
   * leave the page, and every script, unable to read the review.
   * @param {any} envelope
   */
  async function writeChecked(envelope) {
    const problems = validateEnvelope(envelope)
    if (problems.length) throw new StoreRefusal(problemsText(problems))
    await writeEnvelope(envelope)
  }

  return {
    readReview,
    readDecisions,
    writeFinding,

    /** The review and its decisions, as the page reads them. */
    async readAll() {
      return { review: await readReview(), decisions: await readDecisions() }
    },

    /**
     * A producer adds a finding to the review: `findings/<id>.json`, stamped
     * with the time it landed. The same finding again changes nothing;
     * another one under the same id is refused, as is any finding once the
     * review is complete. Under review.json's lock: producers run in parallel.
     * @param {any} finding
     * @returns {Promise<{ id: string, added: boolean }>} `added`: false when it was there already.
     */
    addFinding(finding) {
      return withFileLock(reviewFile, async () => {
        const review = await readReview()
        const problems = validateFinding(finding, {
          theirs: review.ownership === 'theirs',
          forge: forgeOf(review),
        })
        if (problems.length) throw new StoreRefusal(problemsText(problems))
        const known = review.findings.find((one) => one.id === finding.id)
        if (known) {
          if (contentOf(known) !== contentOf(finding)) {
            throw new StoreRefusal(`finding ${finding.id} exists with other content`)
          }
          return { id: finding.id, added: false }
        }
        if (statusOf(review) === 'complete') {
          throw new StoreRefusal('the review is complete: nothing can be added')
        }
        if (statusOf(review) === 'refused') {
          throw new StoreRefusal('the review was refused: nothing can be added')
        }
        if (review.stopped) {
          throw new StoreRefusal('the review was stopped: nothing can be added')
        }
        // Back from a reset, before Start: only an agent of the run before it would add.
        if (statusOf(review) === 'preparing') {
          throw new StoreRefusal('the review waits to start: nothing can be added')
        }
        // Only a verifier verifies: a finding lands unverified, whatever it says.
        const { verified: _verified, verifiedBy: _verifiedBy, ...landed } = finding
        await writeFinding({ ...landed, addedAt: new Date().toISOString() })
        return { id: finding.id, added: true }
      })
    },

    /**
     * The producer imports its review again (`open.mjs --refresh`): the
     * envelope is replaced, its `createdAt` kept; each finding new or changed
     * is written, keeping its `addedAt`, unless an agent holds it (`queued`,
     * `working`, `asking`): the reviewer decided on what they read; one the
     * new import lacks stays, as do the decisions. Refused unless it is the
     * same PR/MR of the same project.
     * @param {Review} review
     * @returns {Promise<{ added: number, updated: number, kept: number }>}
     */
    refresh(review) {
      return withFileLock(reviewFile, async () => {
        const known = await readReview()
        if (
          known.project !== review.project ||
          !known.mr ||
          known.mr.url !== review.mr?.url
        )
          throw new StoreRefusal(
            `id ${review.id} exists for another change: refresh only the same PR/MR`,
          )
        const { findings, ...envelope } = review
        const decided = (await readDecisions()).findings
        await writeEnvelope({ ...envelope, createdAt: known.createdAt })
        let added = 0
        let updated = 0
        let kept = 0
        const base = Date.now()
        for (const [i, finding] of findings.entries()) {
          const there = known.findings.find((one) => one.id === finding.id)
          if (there && contentOf(there) === contentOf(finding)) continue
          const state = decided[finding.id]?.state
          if (
            there &&
            (state === 'queued' || state === 'working' || state === 'asking')
          ) {
            kept++
            continue
          }
          if (there) updated++
          else added++
          await writeFinding({
            ...finding,
            addedAt: there?.addedAt ?? new Date(base + i).toISOString(),
          })
        }
        return { added, updated, kept }
      })
    },

    /**
     * The review's summary and strengths, replacing the previous ones, while
     * the review is `reviewing`: the page shows them as soon as they land.
     * @param {any} given `{ summary, strengths }`
     * @returns {Promise<void>}
     */
    summarize(given) {
      const summary = typeof given?.summary === 'string' ? given.summary.trim() : ''
      if (!summary) throw new StoreRefusal('summary: a Markdown text is required')
      if (summary.length > MAX_REVIEW_SUMMARY)
        throw new StoreRefusal(`summary: ${MAX_REVIEW_SUMMARY} characters at most`)
      const strengths = given.strengths ?? []
      if (
        !Array.isArray(strengths) ||
        strengths.some((one) => typeof one !== 'string' || !one.trim())
      )
        throw new StoreRefusal('strengths: an array of texts is required')
      if (strengths.length > MAX_STRENGTHS)
        throw new StoreRefusal(`strengths: ${MAX_STRENGTHS} at most`)
      if (strengths.some((one) => one.trim().length > MAX_STRENGTH))
        throw new StoreRefusal(`strengths: ${MAX_STRENGTH} characters each at most`)
      return withFileLock(reviewFile, async () => {
        const envelope = await readEnvelope()
        if (isSettled(envelope)) {
          throw new StoreRefusal(`the review is ${statusOf(envelope)}: its summary stays`)
        }
        if (envelope.stopped || statusOf(envelope) === 'preparing')
          throw new StoreRefusal(
            `the review is ${envelope.stopped ? 'stopped' : 'preparing'}: its summary stays`,
          )
        await writeEnvelope({
          ...envelope,
          summary,
          strengths: strengths.map((one) => one.trim()),
        })
      })
    },

    /**
     * The producer is done: `status` becomes `complete`, and the page's
     * in-progress indicator goes. Refused once it is.
     * @returns {Promise<void>}
     */
    complete() {
      return withFileLock(reviewFile, async () => {
        const envelope = await readEnvelope()
        if (statusOf(envelope) === 'complete') {
          throw new StoreRefusal('the review is complete already')
        }
        if (statusOf(envelope) === 'refused') {
          throw new StoreRefusal('the review was refused: it never ran')
        }
        if (statusOf(envelope) === 'preparing') {
          throw new StoreRefusal('the review is still building its lenses')
        }
        // A pause that landed as the last agent ended pauses nothing any more.
        const { paused: _paused, ...rest } = envelope
        await writeEnvelope({ ...rest, status: 'complete' })
      })
    },

    /**
     * The Lenses step built every lens: the review runs, `reviewing`, and
     * records the lenses it runs, and the group they are, when one is, or
     * the battle, and the group's process it runs as written. Refused unless
     * it is `preparing`.
     * @param {import('./format.mjs').LensRecord[]} lenses
     * @param {string} [group]
     * @param {import('./format.mjs').BattleRecord} [battle]
     * @param {import('./format.mjs').ProcessRecord} [process]
     * @returns {Promise<void>}
     */
    prepared(lenses, group, battle, process) {
      return withFileLock(reviewFile, async () => {
        const envelope = await readEnvelope()
        if (statusOf(envelope) !== 'preparing')
          throw new StoreRefusal(`the review is ${statusOf(envelope)}, not preparing`)
        const { group: _was, battle: _battle, process: _process, ...rest } = envelope
        await writeChecked({
          ...rest,
          status: 'reviewing',
          lenses,
          ...(group && { group }),
          ...(battle && { battle }),
          ...(process && { process }),
        })
      })
    },

    /**
     * A lens could not be built: the review is `refused`, with why, and no
     * reviewer starts. Refused unless it is `preparing`.
     * @param {import('./format.mjs').Refusal} refusal
     * @returns {Promise<void>}
     */
    refuse(refusal) {
      return withFileLock(reviewFile, async () => {
        const envelope = await readEnvelope()
        if (statusOf(envelope) !== 'preparing')
          throw new StoreRefusal(`the review is ${statusOf(envelope)}, not preparing`)
        await writeChecked({ ...envelope, status: 'refused', refusal })
      })
    },

    /**
     * The page's Pause: no agent of the review's queue starts; with `now`, Pause now:
     * the hooks end those at work. Refused unless it runs, `reviewing` and not
     * stopped. A pause keeps its time; Pause now while it pauses adds `now`.
     * @param {boolean} [now]
     * @returns {Promise<import('./format.mjs').Paused>}
     */
    pause(now = false) {
      return withFileLock(reviewFile, async () => {
        const envelope = await readEnvelope()
        refuseUnlessRunning(envelope, 'pause')
        const paused = {
          at: envelope.paused?.at ?? new Date().toISOString(),
          ...((now || envelope.paused?.now) && { now: /** @type {const} */ (true) }),
        }
        await writeChecked({ ...envelope, paused })
        return paused
      })
    },

    /**
     * The page's Resume: the queue starts where it stopped. Refused unless
     * the review is paused.
     * @returns {Promise<void>}
     */
    resume() {
      return withFileLock(reviewFile, async () => {
        const envelope = await readEnvelope()
        refuseUnlessRunning(envelope, 'resume')
        if (!envelope.paused)
          throw new StoreRefusal('resume refused: the review is not paused')
        const { paused: _paused, ...rest } = envelope
        await writeChecked(rest)
      })
    },

    /**
     * The page's Stop the review, paused or not: `stopped`, no Resume; the
     * hooks end its agents, then complete it. Refused unless it runs.
     * @returns {Promise<{ at: string }>}
     */
    halt() {
      return withFileLock(reviewFile, async () => {
        const envelope = await readEnvelope()
        refuseUnlessRunning(envelope, 'stop')
        const { paused: _paused, ...rest } = envelope
        const stopped = { at: new Date().toISOString() }
        await writeChecked({ ...rest, stopped })
        return stopped
      })
    },

    /**
     * What a reset of the review would cut short: each finding a fix, a post
     * or an issue holds (`queued`, `working`, `asking`), or whose discussion
     * waits for its answer, by id, with what holds it.
     * @returns {Promise<{ id: string, what: 'fix' | 'answer' }[]>}
     */
    async underWay() {
      return busyIn((await readReview()).findings, await readDecisions())
    },

    /**
     * Reset a stopped review: back to `preparing`, its summary, its findings,
     * their decisions, runs and discussions, and its review agents' run files
     * all gone. Refused unless stopped, and while a finding is under way
     * (`underWay`): never cut short, the user resets again once it ends.
     * @returns {Promise<{ removed: string[] }>}
     */
    reset() {
      return withFileLock(reviewFile, async () => {
        const known = await readReview()
        if (!known.stopped)
          throw new StoreRefusal('reset refused: the review is not stopped')
        return exclusive(async () => {
          const decisions = await readDecisions()
          const busy = await busyIn(known.findings, decisions)
          if (busy.length) throw new StoreRefusal(`reset refused: ${busyText(busy)}`)
          const removed = known.findings.map((one) => one.id)
          for (const id of removed) {
            await rm(findingPath(dir, id), { force: true })
            await rm(progressPath(dir, id), { force: true })
            await rm(historyPath(dir, id), { force: true })
          }
          await rm(path.join(dir, 'discussions'), { recursive: true, force: true })
          // A battle's pairs split name findings that are gone.
          await rm(path.join(dir, 'battle.json'), { force: true })
          // A process's stages run once: its next run starts them again.
          await rm(path.join(dir, 'process'), { recursive: true, force: true })
          // The removed agents' turns go with them: usage.json's `reset` keeps their sum.
          await rm(path.join(dir, 'ledger.jsonl'), { force: true })
          await writeDecisions({ ...decisions, findings: {} })
          const agents = path.join(dir, 'reviewers')
          for (const name of await readdir(agents).catch(() => []))
            if (AGENT_FILE.test(name)) await rm(path.join(agents, name), { force: true })
          const envelope = await readEnvelope()
          const {
            stopped: _stopped,
            paused: _paused,
            refusal: _refusal,
            ...rest
          } = envelope
          await writeChecked({
            ...rest,
            status: 'preparing',
            summary: '',
            strengths: [],
            ...(Array.isArray(envelope.findings) && { findings: [] }),
          })
          return { removed }
        })
      })
    },

    /**
     * A verifier confirms finding `id` (`verified: true`), or replaces it with
     * `amended`, the same id, confirmed. Amending is refused once the person
     * decided on it. `by`: a process's step that verified it, recorded as
     * `verifiedBy`; none, Tranchant's verifier.
     * @param {string} id
     * @param {any} [amended]
     * @param {string} [by]
     * @returns {Promise<void>}
     */
    verify(id, amended, by) {
      return withFileLock(reviewFile, async () => {
        const review = await readReview()
        // A verifier of the run before a reset never confirms one of the next run's.
        if (statusOf(review) === 'preparing')
          throw new StoreRefusal('the review waits to start: nothing is verified')
        const known = review.findings.find((one) => one.id === id)
        if (!known) throw new StoreRefusal(`no finding ${id} in the review`)
        const { verifiedBy: _was, ...before } = known
        const who = by === undefined ? {} : { verifiedBy: by }
        if (amended === undefined) {
          await writeFinding({ ...before, verified: true, ...who })
          return
        }
        if (amended?.id !== id) {
          throw new StoreRefusal(`the amended finding's id is not ${id}`)
        }
        const problems = validateFinding(amended, {
          theirs: review.ownership === 'theirs',
          forge: forgeOf(review),
        })
        if (problems.length) throw new StoreRefusal(problemsText(problems))
        // Under the decisions' lock: no decision lands between the check and the write.
        await exclusive(async () => {
          await refuseDecided(id, 'amend')
          // The lens that found it stays: a verifier corrects a finding, it finds none.
          const {
            lens: _lens,
            origin: _origin,
            originAgent: _originAgent,
            disposition: _disposition,
            verifiedBy: _verifiedBy,
            ...content
          } = amended
          await writeFinding({
            ...content,
            ...(known.lens !== undefined && { lens: known.lens }),
            ...(known.origin !== undefined && { origin: known.origin }),
            ...(known.originAgent !== undefined && { originAgent: known.originAgent }),
            ...(known.disposition !== undefined && { disposition: known.disposition }),
            addedAt: known.addedAt,
            verified: true,
            ...who,
          })
        })
      })
    },

    /**
     * A verifier removes finding `id`: wrong, or a duplicate of one that landed
     * before it. Refused once the person decided on it, or while it is inline
     * in review.json.
     * @param {string} id
     * @returns {Promise<void>}
     */
    remove(id) {
      return withFileLock(reviewFile, async () => {
        const review = await readReview()
        if (!review.findings.some((one) => one.id === id)) {
          throw new StoreRefusal(`no finding ${id} in the review`)
        }
        if (!existsSync(findingPath(dir, id))) {
          throw new StoreRefusal(`finding ${id} is inline in review.json: it stays`)
        }
        await exclusive(async () => {
          await refuseDecided(id, 'remove')
          await rm(findingPath(dir, id), { force: true })
        })
      })
    },

    /**
     * The last `limit` steps of each run in progress, by finding id.
     * @param {number} [limit]
     * @returns {Promise<Record<string, Step[]>>}
     */
    async runs(limit = PROGRESS_SHOWN) {
      const decisions = await readDecisions()
      /** @type {Record<string, Step[]>} */
      const runs = {}
      for (const [id, entry] of Object.entries(decisions.findings)) {
        if (!isWorking(entry.state)) continue
        const steps = await readProgress(dir, id, limit)
        if (steps.length) runs[id] = steps
      }
      return runs
    },

    /**
     * The reviewer's decision on a finding: a fix (with the `context` the
     * agent follows), a post (with the `comment` as they edited it), an issue
     * (with its `title` and `body`), a drop (with their `reason`) or a skip. A
     * post needs the MR's `diffRefs` at the commit reviewed, whatever the
     * ownership; on a finding from a PR/MR thread, it is a reply on the
     * thread instead, written by the reviewer (`comment`), `resolve` it once
     * posted, and replied on aside once `fixed` or `posted`, or while its
     * fix is under way (`repliesAside`); `proposal`, the
     * `at` of the agent's message whose proposed reply the editor opened with. A question is
     * answered with `answer`, not decided again.
     * @param {string} id
     * @param {{ action: 'fix' | 'post' | 'issue' | 'drop' | 'skip', context?: string, comment?: string, resolve?: boolean, proposal?: string, reason?: string, title?: string, body?: string }} decision
     * @returns {Promise<Entry>}
     */
    decide(id, { action, context, comment, resolve, proposal, reason, title, body }) {
      return changeOne(id, (entry, finding, known) => {
        const reply = action === 'post' && repliesOn(finding)
        if (reply && !known.mr) {
          throw new StoreRefusal('post refused: the review has no PR/MR to reply on')
        } else if (reply && !comment?.trim()) {
          throw new StoreRefusal(`post refused: the reply on ${id}'s thread is empty`)
        } else if (action === 'post' && !reply) {
          const blocker = postBlocker(known)
          if (blocker) throw new StoreRefusal(`post refused: ${blocker}`)
          if (!comment?.trim() && !finding.comment) {
            throw new StoreRefusal(`post refused: finding ${id} has no comment`)
          }
        }
        if (action === 'issue' && (!title?.trim() || !body?.trim())) {
          throw new StoreRefusal(`issue refused: finding ${id} needs a title and a body`)
        }
        // One reply at a time, whatever the finding went through since it was sent.
        if (reply && replyPending(entry))
          throw new StoreRefusal(`post refused: a reply on ${id}'s thread is on its way`)
        if (reply && repliesAside(entry)) {
          // Settled already, or its fix under way: the reply is a record of its own, the state and the run stay.
          entry.reply = {
            text: (comment?.trim() ?? '').slice(0, MAX_TEXT),
            ...(resolve === true ? { resolve: true } : {}),
            ...(proposal ? { proposal } : {}),
            at: new Date().toISOString(),
          }
          return entry
        }
        const at = apply(id, entry, action, { by: 'reviewer' })
        // A reply that failed aside is replaced by this one: the thread shows the post's own fate.
        if (reply) delete entry.reply
        entry.decision = {
          action,
          ...(action === 'fix' && context?.trim()
            ? { context: context.trim().slice(0, MAX_TEXT) }
            : {}),
          ...(reply && resolve === true ? { resolve: true } : {}),
          ...(reply && proposal ? { proposal } : {}),
          at,
        }
        delete entry.reason
        if (action === 'post') {
          if (comment?.trim()) entry.comment = comment.trim().slice(0, MAX_TEXT)
          else delete entry.comment
        }
        if (action === 'issue') {
          entry.issue = {
            title: oneLine(title?.trim() ?? '').slice(0, MAX_ISSUE_TITLE),
            body: (body?.trim() ?? '').slice(0, MAX_ISSUE_BODY),
          }
        } else delete entry.issue
        if (action === 'drop' && reason?.trim())
          entry.reason = reason.trim().slice(0, MAX_TEXT)
        return entry
      })
    },

    /**
     * The reviewer's answer to the agent's question: the options they chose,
     * from the ones it offered, and their own words. The finding queues again
     * for a new run, which reads the answer.
     * @param {string} id
     * @param {{ text?: string, choices?: string[] }} answer
     * @returns {Promise<Entry>}
     */
    answer(id, { text = '', choices = [] }) {
      return changeOne(id, (entry) => {
        if (entry.state !== 'asking') {
          throw new StoreRefusal(
            `answer refused: finding ${id} is ${stateWords(entry.state)}`,
          )
        }
        const offered = entry.question?.options?.map((option) => option.label) ?? []
        const valid = offered.filter((label) => choices.includes(label))
        const chosen = entry.question?.multiple ? valid : valid.slice(0, 1)
        const words = text.trim().slice(0, MAX_TEXT)
        if (!words && !chosen.length)
          throw new StoreRefusal('answer refused: it is empty')
        const at = apply(id, entry, 'answer', { by: 'reviewer' })
        entry.answer = { text: words, ...(chosen.length ? { choices: chosen } : {}), at }
        delete entry.reason
        return entry
      })
    },

    /**
     * The reviewer asks, in the discussion of a finding from a PR/MR thread,
     * for a change to the code: a fix whose agent reads that discussion, its
     * request the `context`. Again once `fixed`, for a follow-up change.
     * @param {string} id
     * @param {{ text: string, message: string }} request `message`: the `at` of the reviewer's message that asks.
     * @returns {Promise<Entry>}
     */
    change(id, { text, message }) {
      return changeOne(id, (entry, finding) => {
        if (!repliesOn(finding))
          throw new StoreRefusal(`change refused: finding ${id} has no PR/MR thread`)
        const request = text.trim().slice(0, MAX_TEXT)
        if (!request) throw new StoreRefusal('change refused: the request is empty')
        // A stop's leftovers were finished by the run that fixed it: the next agent must not revert them.
        if (entry.state === 'fixed') delete entry.cancellation
        const at = apply(id, entry, 'change', { by: 'reviewer' })
        entry.decision = { action: 'fix', context: request, change: message, at }
        delete entry.reason
        // A question an earlier run asked is not this change's.
        delete entry.question
        delete entry.answer
        return entry
      })
    },

    /**
     * The reviewer stops the finding: its agent ends, and `cancellation`
     * lists what the run left changed.
     * @param {string} id
     * @returns {Promise<Entry>}
     */
    stop(id) {
      return changeOne(id, async (entry) => {
        const run = currentRun(entry)
        const at = apply(id, entry, 'stop', { by: 'reviewer', run: run?.id })
        entry.cancellation = await cancellationOf(id, at, run?.id)
        await finishRun(id, entry, run, 'stopped', at)
        return entry
      })
    },

    /**
     * An agent starts working on the finding: a new run, which records the
     * agent's id and the model it runs on when the hooks gave them. Claimed
     * again by the same agent while working, it stays in the run it is in.
     * @param {string} id
     * @param {{ agent?: string, model?: string }} [options]
     * @returns {Promise<{ entry: Entry, finding: Finding, run: Run }>}
     */
    claim(id, { agent, model } = {}) {
      return changeOne(id, (entry, finding) => {
        const working = currentRun(entry)
        const action = entry.decision?.action
        if (entry.state === 'queued' && (action === 'post' || action === 'issue')) {
          throw new StoreRefusal(
            `claim refused: finding ${id} is queued for ${action === 'post' ? 'a post' : 'an issue'}`,
          )
        }
        if (working && (!agent || !working.agent || working.agent === agent)) {
          return { entry, finding, run: working }
        }
        const at = apply(id, entry, 'claim', {
          by: 'agent',
          run: nextRunId(entry),
          agent,
        })
        /** @type {Run} */
        const run = {
          id: nextRunId(entry),
          ...(agent ? { agent } : {}),
          ...(model ? { model: model.slice(0, MAX_MODEL) } : {}),
          startedAt: at,
        }
        entry.runs.push(run)
        return { entry, finding, run }
      })
    },

    /**
     * The agent finished: the working tree holds the fix. The run records the
     * agent's summary and the files its steps wrote.
     * @param {string} id
     * @param {string} summary
     * @returns {Promise<Entry>}
     */
    done(id, summary) {
      return changeOne(id, async (entry) => {
        const run = currentRun(entry)
        const at = apply(id, entry, 'done', {
          by: 'agent',
          run: run?.id,
          agent: run?.agent,
        })
        const changed = changedFiles(await readProgress(dir, id))
        await finishRun(id, entry, run, 'fixed', at, {
          summary: summary.trim().slice(0, MAX_SUMMARY),
          changed,
        })
        return entry
      })
    },

    /**
     * The agent asks the reviewer something and stops; their answer starts a
     * new run. A question may offer `options`, the reviewer picking one, or
     * several when `multiple`; they can always answer in their own words.
     * @param {string} id
     * @param {{ text: string, options?: Option[], multiple?: boolean }} question
     * @returns {Promise<Entry>}
     */
    ask(id, { text, options, multiple = false }) {
      return changeOne(id, async (entry) => {
        const run = currentRun(entry)
        const at = apply(id, entry, 'ask', {
          by: 'agent',
          run: run?.id,
          agent: run?.agent,
        })
        entry.question = {
          text: text.trim().slice(0, MAX_TEXT),
          ...(options?.length ? { options: options.slice(0, MAX_OPTIONS) } : {}),
          ...(options?.length && multiple ? { multiple: true } : {}),
          at,
        }
        delete entry.answer
        await finishRun(id, entry, run, 'asking', at)
        return entry
      })
    },

    /**
     * The comment is on the MR, or the reply on its thread: `resolved` once
     * the thread was resolved too, `unresolved` why it could not be. With
     * `reply`, the reply on its way aside from the moves landed: the state
     * and the fix stay.
     * @param {string} id
     * @param {{ discussionId: string, url: string, resolved?: boolean, unresolved?: string }} where
     * @param {{ reply?: boolean }} [options]
     * @returns {Promise<Entry>}
     */
    posted(id, { discussionId, url, resolved, unresolved }, { reply = false } = {}) {
      return changeOne(id, (entry, finding) => {
        if (reply && !replyPending(entry))
          throw new StoreRefusal(
            `posted refused: no reply on ${id}'s thread is on its way`,
          )
        const text = reply ? entry.reply?.text : entry.comment
        const proposal = reply ? entry.reply?.proposal : entry.decision?.proposal
        const at = reply
          ? new Date().toISOString()
          : apply(id, entry, 'posted', { by: 'server' })
        if (reply) delete entry.reply
        // The thread shows it at once; a refresh brings it from the forge too.
        if (finding.thread && text) {
          entry.replies = [
            ...(entry.replies ?? []),
            {
              text,
              url,
              at,
              ...(resolved ? { resolved: true } : {}),
              ...(proposal ? { proposal } : {}),
            },
          ].slice(-MAX_REPLIES)
        }
        entry.posted = {
          discussionId,
          url,
          at,
          ...(resolved ? { resolved: true } : {}),
          ...(unresolved ? { unresolved: unresolved.slice(0, MAX_TEXT) } : {}),
        }
        delete entry.reason
        return entry
      })
    },

    /**
     * The issue is created: the finding is settled there.
     * @param {string} id
     * @param {{ url: string, ref?: string }} where
     * @returns {Promise<Entry>}
     */
    moved(id, { url, ref }) {
      return changeOne(id, (entry) => {
        const issue = entry.issue
        if (!issue) throw new StoreRefusal(`moved refused: finding ${id} has no issue`)
        const at = apply(id, entry, 'moved', { by: 'server' })
        entry.issue = { ...issue, url, ...(ref ? { ref } : {}), at }
        delete entry.reason
        return entry
      })
    },

    /**
     * The fix, the post or the issue failed: `reason` says why, and the run,
     * if any, ends. With `reply`, the reply on its way on the finding's thread
     * failed instead, on its own: the state and the fix stay.
     * @param {string} id
     * @param {string} reason
     * @param {{ by?: Actor, reply?: boolean }} [options]
     * @returns {Promise<Entry>}
     */
    fail(id, reason, { by = 'server', reply = false } = {}) {
      return changeOne(id, async (entry) => {
        if (reply) {
          if (!replyPending(entry) || !entry.reply)
            throw new StoreRefusal(
              `fail refused: no reply on ${id}'s thread is on its way`,
            )
          entry.reply.failed = reason.trim().slice(0, MAX_TEXT)
          return entry
        }
        const run = currentRun(entry)
        const at = apply(id, entry, 'fail', { by, run: run?.id, agent: run?.agent })
        entry.reason = reason.trim().slice(0, MAX_TEXT)
        await finishRun(id, entry, run, 'failed', at)
        return entry
      })
    },

    /**
     * The claim's Bash call names its agent (`agent_id`): stamped on the run
     * the claim opened, when it names none, so its figure finds it.
     * @param {string} id
     * @param {string} agent
     * @returns {Promise<boolean>} Whether a run was stamped.
     */
    stamp(id, agent) {
      return exclusive(async () => {
        const decisions = await readDecisions()
        const entry = decisions.findings[id]
        const run = entry && currentRun(entry)
        if (!run || run.agent) return false
        run.agent = agent
        await writeDecisions(decisions)
        return true
      })
    },

    /**
     * What agent `agent` spent, on the last run it claimed, ended or not
     * (done.mjs and ask.mjs end the run before the turn ends).
     * @param {string} id
     * @param {string} agent
     * @param {import('./format.mjs').Usage} usage
     * @returns {Promise<boolean>} Whether a run took it: none, it is unclaimed.
     */
    recordUsage(id, agent, usage) {
      return exclusive(async () => {
        const decisions = await readDecisions()
        const run = decisions.findings[id]?.runs.findLast((one) => one.agent === agent)
        if (!run) return false
        run.usage = usage
        await writeDecisions(decisions)
        return true
      })
    },

    /**
     * The finding's agent ended its turn with the finding still `working`,
     * neither done nor asked about: it fails, so the reviewer can send it
     * again. Only the run `agent` claimed, or one that names no agent.
     * @param {string} id
     * @param {string} agent
     * @returns {Promise<Entry | undefined>} The entry, when it failed.
     */
    abandon(id, agent) {
      return changeOne(id, async (entry) => {
        const run = currentRun(entry)
        if (!run || (run.agent && agent && run.agent !== agent)) return undefined
        const at = apply(id, entry, 'fail', {
          by: 'agent',
          run: run.id,
          agent: run.agent,
        })
        entry.reason = AGENT_ENDED_REASON
        await finishRun(id, entry, run, 'failed', at)
        return entry
      })
    },
  }
}
