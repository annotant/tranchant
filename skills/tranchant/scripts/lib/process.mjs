// A process review: a group's process (lib/groups.mjs) run as its source
// wrote it, by one runner agent (`pr-process`) and the agents it starts
// (`px-<n>`, its children). Its stages (process/stages.json, stage.mjs), its
// reports (process/reports/<slug>.json, report.mjs), its shared brief
// (process/brief.md, brief.mjs), and its children as
// their run files tell them (reviewers/px-<n>.jsonl, written by the hooks),
// each one's answer in process/<agent id>.md (wait.mjs names them).
// Described in docs/review-file.md.
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { errorCode } from './errors.mjs'
import { withFileLock } from './filelock.mjs'
import {
  MAX_STEPS,
  MAX_STEP_TEXT,
  ORIGIN,
  isLine,
  oneLine,
  readUsage,
} from './format.mjs'
import { writeJson as writeWhole } from './userlens.mjs'

const TONES = /** @type {const} */ (['ok', 'broken', 'uncertain', 'none'])
/** @typedef {typeof TONES[number]} Tone */
/**
 * The runner's own figure, as the agent list read it, when it said run `run`
 * of a stage started (`startedAt`) and when it said it ended (`endedAt`),
 * and the runner's agent: its spend in that run is the difference.
 * @typedef {{ run: number, atStart: import('./format.mjs').Usage, startedAt: number, atEnd?: import('./format.mjs').Usage, endedAt?: number, agent?: string }} StageUsage
 */
/**
 * A stage the runner said it started, and ended: `startedAt` its last
 * start, `runs` how many times it started when more than once, `expect`
 * how many agents its last start said it starts, `usage` the runner's
 * figure at each run's start and end (the hooks write it, `markStage`).
 * @typedef {{ name: string, state: 'running' | 'done', startedAt: number, endedAt?: number, runs?: number, expect?: number, usage?: StageUsage[] }} Stage
 */
/**
 * A stage of a group's process, as the review plans it: its name, which
 * the runner gives `stage.mjs`, what the page shows of it, the slot it
 * fills, and how it splits its work among its agents.
 * @typedef {{ name: string, shown?: string, slot?: import('./groups.mjs').SlotName, parts?: string }} PlannedStage
 */
/**
 * A row of a report: one cell per column, its status word (one of the
 * report's `statuses`), its details, Markdown, and the agent it comes from
 * (`px-<n>`, or `pr` for the runner's own work), for a candidate.
 * @typedef {{ cells: string[], status?: string, details?: string, origin?: string }} ReportRow
 */
/**
 * A table the process publishes: its title, its columns, its rows, and the
 * tone of each status word it uses, the process's own words kept.
 * @typedef {{ title: string, columns: string[], rows: ReportRow[], statuses?: Record<string, Tone> }} Report
 */
/**
 * A report as `readReports` answers it: `slug` its file's name less
 * `.json`, `publishedAt` 0 when its file says none.
 * @typedef {Report & { slug: string, publishedAt: number }} PublishedReport
 */
/**
 * A child of the runner, as its run file tells it: its agent, what its
 * Agent call said it does, the stage running when it started (none: the
 * process names no stage), its part of that stage's work (its description's
 * `[part]`), its parent agent, whether it still runs, and when it started,
 * when its run file says.
 * @typedef {{ name: string, agent: string, description?: string, stage?: string, part?: string, parent?: string, running: boolean, startedAt?: number }} Child
 */

/** A process's file this code refuses, and why. */
export class ProcessRefusal extends Error {}

/** @param {string} what @returns {never} */
const fail = (what) => {
  throw new ProcessRefusal(what)
}

/** @param {unknown} value @returns {value is Tone} */
const isTone = (value) => TONES.some((tone) => tone === value)
/** Every stage a plan holds, and as many the runner names its own way. */
const MAX_STAGES = 2 * MAX_STEPS
/** As long as a step's name: the runner names its stages as the plan does. */
const MAX_STAGE = MAX_STEP_TEXT
const MAX_EXPECT = 999
const MAX_REPORTS = 32
const MAX_TITLE = 80
const MAX_COLUMNS = 8
const MAX_COLUMN = 40
const MAX_ROWS = 200
const MAX_CELL = 300
const MAX_DETAILS = 4000
const MAX_WORD = 30
const MAX_ANSWER = 64 * 1024
const MAX_BRIEF = 64 * 1024
const MAX_DESCRIPTION = 120
/** A child's run file: `px-` and its number. */
export const CHILD_NAME = /^px-\d{1,4}$/
const MAX_PART = 40
/** The runner's run file's name. */
export const RUNNER_NAME = 'pr-process'
const AGENT_ID = /^[\w-]{1,80}$/

/** @param {unknown} value */
const isExpect = (value) =>
  Number.isInteger(value) && Number(value) >= 0 && Number(value) <= MAX_EXPECT

/**
 * The stages a review plans from its group's process's steps: its `stage`
 * steps, in order, a name the runner gives once (the first kept); none when
 * the process has no `stage` step.
 * @param {import('./groups.mjs').Step[] | undefined} steps
 * @returns {PlannedStage[] | undefined}
 */
export function planStages(steps) {
  const stages = (steps ?? [])
    .filter(
      (step, i, all) =>
        step.kind === 'stage' &&
        all.findIndex((one) => one.kind === 'stage' && one.name === step.name) === i,
    )
    .map(({ name, shown, slot, parts }) => ({
      name,
      ...(shown !== undefined && { shown }),
      ...(slot !== undefined && { slot }),
      ...(parts !== undefined && { parts }),
    }))
  return stages.length ? stages : undefined
}

/** @param {string} dir */
const processDir = (dir) => path.join(dir, 'process')
/** @param {string} dir */
const stagesFile = (dir) => path.join(processDir(dir), 'stages.json')
/** @param {string} dir */
const reportsDir = (dir) => path.join(processDir(dir), 'reports')

/** Where a child's answer lies: process/<agent id>.md. @param {string} dir @param {string} agent */
export function answerPath(dir, agent) {
  if (!AGENT_ID.test(agent)) fail(`${agent} is not an agent id`)
  return path.join(processDir(dir), `${agent}.md`)
}

/** @param {string} dir */
const briefPath = (dir) => path.join(processDir(dir), 'brief.md')

/**
 * Writes the brief the process shares with its agents, Markdown, trimmed,
 * over any earlier one: they read it from its file instead of each prompt
 * carrying a copy.
 * @param {string} dir
 * @param {string} text
 * @returns {Promise<string>} its file
 * @throws {ProcessRefusal} when it is empty or past MAX_BRIEF characters
 */
export async function writeBrief(dir, text) {
  const brief = text.trim()
  if (!brief) fail('no brief given: its Markdown on stdin')
  if (brief.length > MAX_BRIEF) fail(`a brief takes ${MAX_BRIEF} characters at most`)
  const file = briefPath(dir)
  // Not recursive: a review folder Reset or a removal took away stays gone.
  await mkdir(processDir(dir)).catch((error) => {
    if (errorCode(error) === 'ENOENT') fail('the review folder is gone')
    if (errorCode(error) !== 'EEXIST') throw error
  })
  // An agent reading it meanwhile gets the earlier brief or this one whole.
  const temp = `${file}.${process.pid}.tmp`
  try {
    await writeFile(temp, `${brief}\n`)
    await rename(temp, file)
  } catch (error) {
    await rm(temp, { force: true })
    throw error
  }
  return file
}

/**
 * The stages of the review's process, in the order they started; none
 * while the process names none.
 * @param {string} dir
 * @returns {Promise<Stage[]>}
 */
export async function readStages(dir) {
  let text
  try {
    text = await readFile(stagesFile(dir), 'utf8')
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return []
    return fail(
      `process/stages.json cannot be read (${String(errorCode(error) ?? error)})`,
    )
  }
  let raw
  try {
    raw = JSON.parse(text)
  } catch {
    return fail('process/stages.json is not JSON: mend or remove it')
  }
  const stages = Array.isArray(raw?.stages) ? raw.stages : undefined
  // Read as none, the next stage written would erase the others.
  if (
    !stages?.every(
      (/** @type {any} */ one) =>
        one &&
        isLine(one.name, MAX_STAGE) &&
        (one.state === 'running' || one.state === 'done') &&
        Number.isFinite(one.startedAt) &&
        (one.runs === undefined || (Number.isInteger(one.runs) && one.runs >= 2)) &&
        (one.expect === undefined || isExpect(one.expect)),
    )
  )
    return fail('process/stages.json is not a list of stages: mend or remove it')
  return stages.map((/** @type {any} */ one) => {
    const { usage: given, ...stage } = one
    const usage = usageMarks(given, one.runs ?? 1)
    return usage ? { ...stage, usage } : stage
  })
}

/**
 * A stage's `usage`, one mark per run of its `runs`, its unsound marks left
 * out, never the stage: the split then finds a run unmarked, and says so.
 * @param {unknown} raw
 * @param {number} runs
 * @returns {StageUsage[] | undefined}
 */
function usageMarks(raw, runs) {
  if (!Array.isArray(raw)) return undefined
  /** @type {Map<number, StageUsage>} */
  const byRun = new Map()
  for (const one of raw) {
    const atStart = readUsage(one?.atStart)
    const run = one?.run
    if (
      !atStart ||
      !Number.isInteger(run) ||
      run < 1 ||
      run > runs ||
      byRun.has(run) ||
      !Number.isFinite(one.startedAt)
    )
      continue
    const atEnd = readUsage(one.atEnd)
    byRun.set(run, {
      run,
      atStart,
      startedAt: one.startedAt,
      ...(atEnd && Number.isFinite(one.endedAt) && { atEnd, endedAt: one.endedAt }),
      ...(typeof one.agent === 'string' &&
        AGENT_ID.test(one.agent) && { agent: one.agent }),
    })
  }
  const marks = [...byRun.values()].toSorted((a, b) => a.run - b.run)
  return marks.length ? marks : undefined
}

/**
 * Stage `name` starts, or ends. One started again, whatever its state, runs
 * again in its place, `runs` counting it. `expect`, on a start alone: how
 * many agents this run starts. Refused when it ends unstarted or twice, past
 * 80 stages, with a name that is not one line of 160 characters at most, or
 * a bad `expect`.
 * @param {string} dir
 * @param {'start' | 'end'} how
 * @param {string} name
 * @param {number} [expect]
 * @returns {Promise<Stage>}
 */
export function moveStage(dir, how, name, expect) {
  if (!isLine(name, MAX_STAGE))
    fail(`a stage's name is one line of ${MAX_STAGE} characters at most`)
  if (expect !== undefined && (how !== 'start' || !isExpect(expect)))
    fail(`--expect goes with start: a whole number of agents, 0 to ${MAX_EXPECT}`)
  return withFileLock(stagesFile(dir), async () => {
    const stages = await readStages(dir)
    const known = stages.find((one) => one.name === name)
    const at = Date.now()
    if (how === 'start') {
      if (!known && stages.length >= MAX_STAGES) fail(`${MAX_STAGES} stages at most`)
      /** @type {Stage} */
      const stage = {
        name,
        state: 'running',
        startedAt: at,
        ...(known && { runs: (known.runs ?? 1) + 1 }),
        ...(expect !== undefined && { expect }),
        ...(known?.usage && { usage: known.usage }),
      }
      await writeWhole(stagesFile(dir), {
        stages: known
          ? stages.map((one) => (one.name === name ? stage : one))
          : [...stages, stage],
      })
      return stage
    }
    if (!known) return fail(`no stage ${name} started`)
    if (known.state === 'done') fail(`stage ${name} ended already`)
    /** @type {Stage} */
    const stage = { ...known, state: 'done', endedAt: at }
    await writeWhole(stagesFile(dir), {
      stages: stages.map((one) => (one.name === name ? stage : one)),
    })
    return stage
  })
}

/**
 * The runner's figure as it said the current run of stage `name` started or
 * ended, which the hooks read from the agent list, with the runner's agent:
 * a start opens that run's mark, an end closes it, each once. Answers why
 * nothing was marked: a stage unknown, or a mark its run has already.
 * @param {string} dir
 * @param {string} name
 * @param {'start' | 'end'} how
 * @param {import('./format.mjs').Usage} usage
 * @param {string} [agent]
 * @returns {Promise<string | undefined>}
 */
export function markStage(dir, name, how, usage, agent) {
  return withFileLock(stagesFile(dir), async () => {
    const stages = await readStages(dir)
    const known = stages.find((one) => one.name === name)
    if (!known) return `no stage ${name} in process/stages.json`
    const runs = known.runs ?? 1
    const marks = known.usage ?? []
    const at = Date.now()
    const who = agent && AGENT_ID.test(agent) ? { agent } : {}
    // Marked once stage.mjs answered: `end A && start A` is read with A already on its next run.
    const ended = runs - (known.state === 'done' ? 0 : 1)
    /** @type {StageUsage[]} */
    let next
    if (how === 'start') {
      if (marks.some((one) => one.run === runs))
        return `run ${runs} of ${name} has its start already`
      next = [...marks, { run: runs, atStart: usage, startedAt: at, ...who }]
    } else {
      if (ended < 1) return `${name} still runs`
      const mark = marks.find((one) => one.run === ended)
      if (!mark) return `run ${ended} of ${name} has no start`
      if (mark.atEnd) return `run ${ended} of ${name} has its end already`
      next = marks.map((one) =>
        one === mark ? { ...one, atEnd: usage, endedAt: at } : one,
      )
    }
    await writeWhole(stagesFile(dir), {
      stages: stages.map((one) => (one === known ? { ...one, usage: next } : one)),
    })
    return undefined
  })
}

/** A report's file name, from its title: the same title replaces it. @param {string} title */
export function reportSlug(title) {
  const slug = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return slug || fail("a report's title needs a letter or a digit")
}

/**
 * A report checked, or refused naming the field.
 * @param {any} raw
 * @returns {Report}
 */
export function checkReport(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    fail('a report is a JSON object')
  if (!isLine(raw.title, MAX_TITLE))
    fail(`title: one line of ${MAX_TITLE} characters at most`)
  if (
    !Array.isArray(raw.columns) ||
    !raw.columns.length ||
    raw.columns.length > MAX_COLUMNS ||
    !raw.columns.every((/** @type {unknown} */ one) => isLine(one, MAX_COLUMN))
  )
    fail(`columns: 1 to ${MAX_COLUMNS} names, one line of ${MAX_COLUMN} characters each`)
  /** @type {Record<string, Tone> | undefined} */
  let statuses
  if (raw.statuses !== undefined) {
    if (!raw.statuses || typeof raw.statuses !== 'object' || Array.isArray(raw.statuses))
      fail('statuses: { "<word>": ok, broken, uncertain or none }')
    statuses = {}
    for (const [word, tone] of Object.entries(raw.statuses)) {
      if (!isLine(word, MAX_WORD))
        fail(`statuses: "${word}" is not one line of ${MAX_WORD} characters at most`)
      if (!isTone(tone)) fail(`statuses.${word}: ${TONES.join(', ')}`)
      statuses[word] = tone
    }
  }
  if (!Array.isArray(raw.rows) || raw.rows.length > MAX_ROWS)
    fail(`rows: ${MAX_ROWS} at most`)
  const width = raw.columns.length
  const rows = raw.rows.map((/** @type {any} */ row, /** @type {number} */ i) => {
    if (!row || typeof row !== 'object' || Array.isArray(row))
      fail(`rows[${i}]: an object`)
    if (
      !Array.isArray(row.cells) ||
      row.cells.length !== width ||
      !row.cells.every(
        (/** @type {unknown} */ cell) =>
          typeof cell === 'string' && cell.length <= MAX_CELL && !/[\r\n]/.test(cell),
      )
    )
      fail(`rows[${i}].cells: ${width} cells, one line of ${MAX_CELL} characters each`)
    if (row.status !== undefined && !(statuses && Object.hasOwn(statuses, row.status)))
      fail(`rows[${i}].status: one of the report's statuses`)
    if (
      row.details !== undefined &&
      (typeof row.details !== 'string' || row.details.length > MAX_DETAILS)
    )
      fail(`rows[${i}].details: Markdown, ${MAX_DETAILS} characters at most`)
    if (
      row.origin !== undefined &&
      !(typeof row.origin === 'string' && ORIGIN.test(row.origin))
    )
      fail(`rows[${i}].origin: the agent it comes from, px-<n>, or pr for your own work`)
    return {
      cells: row.cells,
      ...(row.status !== undefined && { status: row.status }),
      ...(row.details?.trim() && { details: row.details }),
      ...(row.origin !== undefined && { origin: row.origin }),
    }
  })
  return {
    title: raw.title,
    columns: raw.columns,
    rows,
    ...(statuses && { statuses }),
  }
}

/** The time a report's file says its title was first published; none when it says none. @param {any} raw */
function publishedAtIn(raw) {
  /** @type {unknown} */
  const at = raw?.publishedAt
  return typeof at === 'number' && Number.isFinite(at) ? at : undefined
}

/** Why the report in file `name` is left out. @param {string} name @param {unknown} error */
function reportProblem(name, error) {
  if (error instanceof ProcessRefusal) return `${name} is not a report (${error.message})`
  if (error instanceof SyntaxError) return `${name} is not JSON`
  return `${name} cannot be read (${String(errorCode(error) ?? error)})`
}

/**
 * When the report in `file` was first published; none when there is none
 * yet, or when it is not JSON. One that cannot be read is refused: read as
 * none, the report would lose its place.
 * @param {string} file
 */
async function publishedAtOf(file) {
  try {
    return publishedAtIn(JSON.parse(await readFile(file, 'utf8')))
  } catch (error) {
    if (errorCode(error) === 'ENOENT' || error instanceof SyntaxError) return undefined
    return fail(reportProblem(path.basename(file), error))
  }
}

/**
 * A report the caller checked (`checkReport`), written whole, the last one
 * under a title winning, its `publishedAt` the first one's: refused past 32
 * reports. Answers its slug.
 * @param {string} dir
 * @param {Report} report
 */
export async function writeReport(dir, report) {
  const slug = reportSlug(report.title)
  const file = path.join(reportsDir(dir), `${slug}.json`)
  return withFileLock(path.join(reportsDir(dir), 'reports'), async () => {
    const taken = (await readdir(reportsDir(dir)).catch(() => [])).filter((one) =>
      one.endsWith('.json'),
    )
    if (!taken.includes(`${slug}.json`) && taken.length >= MAX_REPORTS)
      fail(`${MAX_REPORTS} reports at most`)
    const publishedAt = (await publishedAtOf(file)) ?? Date.now()
    // checkReport kept the report's own fields alone: a publishedAt the process sent is gone.
    await writeWhole(file, { ...report, publishedAt })
    return slug
  })
}

/**
 * The reports the process published, in the order their titles were first
 * published, one whose file says no `publishedAt` first, by name. One that
 * cannot be read or is not a report is left out and named in `problems`,
 * and so are the files past 32, by name. Refused when the folder cannot be
 * listed.
 * @param {string} dir
 * @returns {Promise<{ reports: PublishedReport[], problems: string[] }>}
 */
export async function readReports(dir) {
  /** @type {string[]} */
  let names
  try {
    names = (await readdir(reportsDir(dir)))
      .filter((one) => one.endsWith('.json'))
      .toSorted()
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return { reports: [], problems: [] }
    return fail(`process/reports cannot be read (${String(errorCode(error) ?? error)})`)
  }
  /** @type {PublishedReport[]} */
  const reports = []
  /** @type {string[]} */
  const problems = []
  for (const name of names.slice(0, MAX_REPORTS)) {
    try {
      const raw = JSON.parse(await readFile(path.join(reportsDir(dir), name), 'utf8'))
      reports.push({
        ...checkReport(raw),
        slug: name.slice(0, -'.json'.length),
        publishedAt: publishedAtIn(raw) ?? 0,
      })
    } catch (error) {
      // Listed, then gone: Reset removed process/ meanwhile.
      if (errorCode(error) === 'ENOENT') continue
      problems.push(reportProblem(name, error))
    }
  }
  const past = names.slice(MAX_REPORTS)
  if (past.length)
    problems.push(
      `${past.slice(0, 3).join(', ')}${past.length > 3 ? ` and ${past.length - 3} more` : ''} not shown, past the ${MAX_REPORTS} reports read`,
    )
  return {
    reports: reports.toSorted(
      (a, b) => a.publishedAt - b.publishedAt || a.slug.localeCompare(b.slug),
    ),
    problems,
  }
}

/**
 * A child's answer, the report it handed back, capped: the runner reads it once
 * the child ended.
 * @param {string} dir
 * @param {string} agent
 * @param {string} text
 */
export async function writeAnswer(dir, agent, text) {
  const file = answerPath(dir, agent)
  await mkdir(path.dirname(file), { recursive: true })
  const capped =
    text.length > MAX_ANSWER
      ? `${text.slice(0, MAX_ANSWER)}\n\n[Cut by Tranchant at ${MAX_ANSWER} characters.]\n`
      : text
  await writeFile(file, capped)
  return file
}

/**
 * What a child's Agent call said it does: its start step's label, `<type>: <description>`, without its type.
 * @param {any} start
 */
function descriptionOf(start) {
  if (typeof start.label !== 'string' || start.label.length > MAX_DESCRIPTION)
    return undefined
  const label = oneLine(start.label)
  const typed = typeof start.type === 'string' ? `${start.type}: ` : undefined
  const text = typed && label.startsWith(typed) ? label.slice(typed.length) : label
  return text.trim() || undefined
}

/**
 * The runner's children, in the order they started, from their run files:
 * the first `start` step names the agent, its stage and its parent.
 * @param {string} dir
 * @returns {Promise<Child[]>}
 */
export async function readChildren(dir) {
  const names = (
    await readdir(path.join(dir, 'reviewers')).catch((error) => {
      if (errorCode(error) === 'ENOENT') return []
      throw error
    })
  )
    .map((file) => /^(px-\d{1,4})\.jsonl$/.exec(file)?.[1])
    .filter((name) => name !== undefined)
  /** @type {Child[]} */
  const children = []
  for (const name of names) {
    let text = ''
    try {
      text = await readFile(path.join(dir, 'reviewers', `${name}.jsonl`), 'utf8')
    } catch {
      continue
    }
    /** @type {any[]} */
    const steps = text.split('\n').flatMap((line) => {
      try {
        return line.trim() ? [JSON.parse(line)] : []
      } catch {
        return []
      }
    })
    const start = steps.find((step) => step?.kind === 'start')
    if (!start || typeof start.agent !== 'string' || !AGENT_ID.test(start.agent)) continue
    const description = descriptionOf(start)
    const part = isLine(start.part, MAX_PART) && start.part.trim()
    children.push({
      name,
      agent: start.agent,
      ...(description && { description }),
      ...(isLine(start.stage, MAX_STAGE) && { stage: start.stage }),
      ...(part && { part }),
      ...(typeof start.parent === 'string' &&
        AGENT_ID.test(start.parent) && { parent: start.parent }),
      running: !steps.some((step) => step?.kind === 'end'),
      ...(Number(start.at) > 0 && { startedAt: Number(start.at) }),
    })
  }
  return children.toSorted(
    (a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0) || a.name.localeCompare(b.name),
  )
}

/**
 * A process review as the page shows it: its stages, its children, each
 * with its stage, its parent and when it started, and its reports. Any that cannot be read
 * reads as none, its reason in `problems`; the children are read first, so
 * every stage one of them names is among the stages read after.
 * @param {string} dir
 */
export async function readProcess(dir) {
  /** @type {string[]} */
  const problems = []
  /** @param {string} what @returns {(error: unknown) => never[]} */
  const none = (what) => (error) => {
    problems.push(`${what}: ${error instanceof Error ? error.message : String(error)}`)
    return []
  }
  const children = await readChildren(dir).catch(none('agents'))
  const stages = await readStages(dir).catch(none('stages'))
  const published = await readReports(dir).catch((error) => ({
    reports: none('reports')(error),
    problems: [],
  }))
  if (published.problems.length)
    problems.push(`reports: ${published.problems.join(', ')}`)
  return {
    stages,
    children: children.map(({ running: _running, ...child }) => child),
    reports: published.reports.map(({ publishedAt: _publishedAt, ...report }) => report),
    ...(problems.length > 0 && { problems }),
  }
}
