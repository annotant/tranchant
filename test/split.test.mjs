// A review's tokens split by stage, agent, part and file: the runner's figure
// on each stage's run (hook.mjs stage), the ledger of turns (hook.mjs ledger),
// each tool result's size and path, a candidate's and a finding's origin, a
// stage's parts, and the sums /api/review answers from them.
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { before, test } from 'node:test'
import { checkSteps } from '../skills/tranchant/scripts/lib/groups.mjs'
import { readLedger } from '../skills/tranchant/scripts/lib/ledger.mjs'
import {
  checkReport,
  planStages,
  readChildren,
  readStages,
} from '../skills/tranchant/scripts/lib/process.mjs'
import {
  fileCosts,
  marksProblem,
  runnerByLedger,
  runnerByMarks,
} from '../skills/tranchant/scripts/lib/split.mjs'
import { createStore } from '../skills/tranchant/scripts/lib/store.mjs'
import { reviewUsage } from '../skills/tranchant/scripts/lib/usage.mjs'
import { SCRIPTS, fixture, importReview, run, tempDir } from './helpers.mjs'

/** @type {string} */
let stateDir

before(async (t) => {
  stateDir = await tempDir(t)
})

let reviews = 0

/** A review the hooks run, no finding landed yet. @param {import('node:test').TestContext} t */
async function live(t) {
  const { dir } = await importReview(t, 'ours', stateDir, {
    id: `split-${++reviews}`,
    status: 'reviewing',
    findings: [],
  })
  const file = path.join(dir, 'review.json')
  await writeFile(
    file,
    JSON.stringify({ ...JSON.parse(await readFile(file, 'utf8')), lenses: [] }),
  )
  return dir
}

/** @param {string} name @param {string[]} args @param {string} [input] */
const script = (name, args, input = '') =>
  run(process.execPath, [path.join(SCRIPTS, name), ...args], {
    input,
    env: { TRANCHANT_STATE_DIR: stateDir },
  })

/** A figure of `tokens` input tokens on one model. @param {number} tokens */
const figure = (tokens) => ({
  models: [
    { model: 'claude-opus-5-5', input: tokens, output: 0, cacheRead: 0, cacheWrite: 0 },
  ],
})

/**
 * A review agent's run file, as the hooks write it.
 * @param {string} dir
 * @param {string} name
 * @param {Record<string, unknown>[]} steps
 */
async function runFile(dir, name, steps) {
  await mkdir(path.join(dir, 'reviewers'), { recursive: true })
  await writeFile(
    path.join(dir, 'reviewers', `${name}.jsonl`),
    steps.map((step) => `${JSON.stringify(step)}\n`).join(''),
  )
}

/**
 * A child of the runner that ended, its stage, its description and its figure.
 * @param {string} dir
 * @param {string} name
 * @param {{ stage?: string, description: string, tokens: number, part?: string }} child
 */
const child = (dir, name, { stage, description, tokens, part }) =>
  runFile(dir, name, [
    {
      at: 1,
      kind: 'start',
      label: `general-purpose: ${description}`,
      state: 'done',
      agent: `agent-${name}`,
      parent: 'runner-1',
      type: 'general-purpose',
      ...(stage && { stage }),
      ...(part && { part }),
    },
    {
      at: 2,
      kind: 'end',
      label: 'Ended',
      state: 'done',
      agent: `agent-${name}`,
      usage: figure(tokens),
    },
  ])

const hook = (/** @type {string[]} */ args, input = '') => script('hook.mjs', args, input)

test("the hooks keep the runner's figure on each run of a stage, once, and a stage run again keeps its runs", async (t) => {
  const dir = await live(t)
  const stage = (/** @type {string[]} */ args) =>
    script('stage.mjs', ['--review', dir, ...args])
  const mark = (/** @type {string} */ at, /** @type {number} */ tokens) =>
    hook(
      [
        'stage',
        '--reviewer',
        'pr-process',
        '--review',
        dir,
        '--project',
        dir,
        '--stage',
        'Plan',
        '--at',
        at,
        '--agent',
        'runner-1',
      ],
      JSON.stringify(figure(tokens)),
    )
  assert.equal((await stage(['start', 'Plan'])).stdout, 'STAGE_STARTED Plan\n')
  // An end before its run ended is refused, and says why.
  const early = await mark('end', 50)
  assert.equal(early.code, 1)
  assert.match(early.stderr, /stage: not marked/)
  assert.equal((await mark('start', 100)).code, 0)
  // One mark per run: a second start is refused, the first kept.
  assert.equal((await mark('start', 150)).code, 1)
  await stage(['end', 'Plan'])
  assert.equal((await mark('end', 400)).code, 0)
  assert.equal((await mark('end', 450)).code, 1)
  let [plan] = await readStages(dir)
  assert.equal(plan?.usage?.[0]?.run, 1)
  assert.equal(plan?.usage?.[0]?.agent, 'runner-1')
  assert.ok(Number.isFinite(plan?.usage?.[0]?.startedAt))
  assert.ok(Number.isFinite(plan?.usage?.[0]?.endedAt))
  assert.deepEqual(
    plan?.usage?.map((one) => [
      one.atStart.models[0]?.input,
      one.atEnd?.models[0]?.input,
    ]),
    [[100, 400]],
  )
  // A loop's `end Plan && start Plan`, marked once both answered: the end closes run 2.
  await stage(['start', 'Plan'])
  assert.equal((await mark('start', 500)).code, 0)
  await stage(['end', 'Plan'])
  await stage(['start', 'Plan'])
  assert.equal((await mark('end', 800)).code, 0)
  assert.equal((await mark('start', 900)).code, 0)
  ;[plan] = await readStages(dir)
  assert.equal(plan?.runs, 3)
  assert.deepEqual(
    plan?.usage?.map((one) => [
      one.run,
      one.atStart.models[0]?.input,
      one.atEnd?.models[0]?.input,
    ]),
    [
      [1, 100, 400],
      [2, 500, 800],
      [3, 900, undefined],
    ],
  )
  // Only the runner's, with a figure and a known moment.
  const refused = await hook(
    [
      'stage',
      '--reviewer',
      'px-1',
      '--review',
      dir,
      '--project',
      dir,
      '--stage',
      'Plan',
      '--at',
      'end',
    ],
    JSON.stringify(figure(1)),
  )
  assert.equal(refused.code, 2)
})

test('a mark that is not a figure is left out, never the stage', async (t) => {
  const dir = await live(t)
  await mkdir(path.join(dir, 'process'), { recursive: true })
  await writeFile(
    path.join(dir, 'process', 'stages.json'),
    JSON.stringify({
      stages: [
        {
          name: 'Plan',
          state: 'done',
          startedAt: 1,
          endedAt: 2,
          usage: [
            { run: 1, atStart: 'x', startedAt: 1 },
            { run: 1, atStart: figure(5), startedAt: 1 },
            { run: 2, atStart: figure(6), startedAt: 1 },
            { run: 1, atStart: figure(7) },
          ],
        },
      ],
    }),
  )
  const [plan] = await readStages(dir)
  assert.equal(plan?.name, 'Plan')
  // Run 2 of a stage that ran once, and a mark with no time, are no marks.
  assert.deepEqual(
    plan?.usage?.map((one) => [one.run, one.atStart.models[0]?.input]),
    [[1, 5]],
  )
})

/**
 * A stage done, with the runner's figure on each of its runs.
 * @param {string} name
 * @param {import('../skills/tranchant/scripts/lib/process.mjs').StageUsage[]} usage
 * @returns {import('../skills/tranchant/scripts/lib/process.mjs').Stage}
 */
const ran = (name, usage) => ({ name, state: 'done', startedAt: 1, usage })

/**
 * A stage's run `runNumber` marked at `from` tokens at time `start`, and at `to` at time `end`.
 * @param {number} runNumber @param {number} from @param {number} start @param {number} [to] @param {number} [end]
 * @returns {import('../skills/tranchant/scripts/lib/process.mjs').StageUsage}
 */
const marked = (runNumber, from, start, to, end) => ({
  run: runNumber,
  atStart: figure(from),
  startedAt: start,
  ...(to !== undefined && { atEnd: figure(to), endedAt: end ?? start }),
})

test("the runner's figure splits by its marks, the stretches summing to it", () => {
  const stages =
    /** @type {import('../skills/tranchant/scripts/lib/process.mjs').Stage[]} */ ([
      {
        name: 'Plan',
        state: 'done',
        startedAt: 1,
        usage: [marked(1, 100, 1, 300, 2)],
      },
      {
        name: 'Review',
        state: 'done',
        startedAt: 2,
        runs: 2,
        usage: [marked(1, 350, 3, 500, 4), marked(2, 600, 5, 700, 6)],
      },
    ])
  const split = runnerByMarks(stages, 1000)
  assert.ok(split)
  assert.equal(split.setup, 100)
  assert.equal(split.byStage.get('Plan'), 200)
  assert.equal(split.byStage.get('Review'), 250)
  assert.equal(split.outside, 50 + 100 + 300)
  const sum =
    split.setup + split.outside + [...split.byStage.values()].reduce((a, b) => a + b, 0)
  assert.equal(sum, 1000)
  // A stage started inside another takes the stretch while it runs.
  const nested = runnerByMarks(
    [ran('Outer', [marked(1, 0, 1, 100, 4)]), ran('Inner', [marked(1, 40, 2, 60, 3)])],
    100,
  )
  assert.equal(nested?.byStage.get('Inner'), 20)
  assert.equal(nested?.byStage.get('Outer'), 80)
  // A mark past the runner's figure (a count started over) never makes it more.
  const over = runnerByMarks([ran('A', [marked(1, 10, 1, 500, 2)])], 100)
  assert.equal(over?.byStage.get('A'), 90)
  assert.equal(runnerByMarks([], 10), undefined)
  // A run started and ended within one millisecond is over before what follows.
  const instant = runnerByMarks([ran('A', [marked(1, 50, 5, 50, 5)])], 100)
  assert.deepEqual(
    [instant?.setup, instant?.byStage.get('A'), instant?.outside],
    [50, 0, 50],
  )
})

test("the runner's marks are trusted only whole", () => {
  const sound = [ran('A', [marked(1, 10, 1, 20, 2)])]
  assert.equal(marksProblem(sound, 100, 1), undefined)
  assert.equal(marksProblem([ran('A', [])], 100, 1), undefined, 'no mark, no problem')
  assert.match(marksProblem(sound, 100, 2) ?? '', /ran 2 times/)
  assert.match(
    marksProblem(
      [
        ran('A', [{ ...marked(1, 10, 1, 20, 2), agent: 'a1' }]),
        ran('B', [{ ...marked(1, 30, 3, 40, 4), agent: 'a2' }]),
      ],
      100,
      1,
    ) ?? '',
    /more than one runner/,
  )
  assert.match(
    marksProblem([{ ...ran('A', [marked(1, 10, 1, 20, 2)]), runs: 2 }], 100, 1) ?? '',
    /run 2 of A has no mark at its start/,
  )
  assert.match(
    marksProblem([ran('A', [marked(1, 10, 1)])], 100, 1) ?? '',
    /run 1 of A has no mark at its end/,
  )
  // A stage that still runs needs no end yet.
  assert.equal(
    marksProblem([{ ...ran('A', [marked(1, 10, 1)]), state: 'running' }], 100, 1),
    undefined,
  )
  assert.match(marksProblem(sound, 15, 1) ?? '', /past the runner's figure/)
  // While the runner works, its figure lags the list the marks were read from.
  assert.equal(marksProblem(sound, 15, 1, true), undefined)
})

test("with no mark, the runner's turns in the ledger split it, what they miss unsplit", () => {
  const turns = [
    { at: 1, agent: 'pr-process', turn: 0, usage: figure(10) },
    { at: 2, agent: 'pr-process', turn: 1, stage: 'Plan', usage: figure(30) },
    { at: 3, agent: 'pr-process', turn: 2, usage: figure(5) },
  ]
  const split = runnerByLedger(turns, 60)
  assert.deepEqual(
    {
      setup: split?.setup,
      plan: split?.byStage.get('Plan'),
      outside: split?.outside,
      unsplit: split?.unsplit,
    },
    { setup: 10, plan: 30, outside: 5, unsplit: 15 },
  )
})

/** A table of one candidate row, from `origin`. @param {unknown} origin */
const report = (origin) =>
  checkReport({
    title: 'Verdicts',
    columns: ['Candidate'],
    rows: [{ cells: ['a'], origin }],
  })

test('a report row names the agent a candidate comes from, px-<n> or pr', () => {
  assert.equal(report('px-3').rows[0]?.origin, 'px-3')
  assert.equal(report('pr').rows[0]?.origin, 'pr')
  assert.throws(() => report('rv-bugs'), /rows\[0\]\.origin/)
})

test('a stage says how it splits its work; a step that is no stage says none', () => {
  const steps = checkSteps(
    [
      {
        name: 'Review each scenario',
        kind: 'stage',
        parts: 'one per row of the table Scenario plan',
      },
    ],
    'steps',
  )
  assert.equal(steps[0]?.parts, 'one per row of the table Scenario plan')
  assert.deepEqual(planStages(steps), [
    { name: 'Review each scenario', parts: 'one per row of the table Scenario plan' },
  ])
  assert.throws(
    () => checkSteps([{ name: 'Read the diff', kind: 'setup', parts: 'one' }], 'steps'),
    /parts: a stage splits its work/,
  )
})

test("a child's part comes from its start step alone, as the hooks read it", async (t) => {
  const dir = await live(t)
  await child(dir, 'px-1', {
    stage: 'Scenarios',
    description: 'Review the retry',
    tokens: 1,
    part: 'S1',
  })
  await child(dir, 'px-2', {
    stage: 'Scenarios',
    description: '[S2] Review the cache',
    tokens: 1,
  })
  await child(dir, 'px-3', {
    stage: 'Scenarios',
    description: 'Review the rest',
    tokens: 1,
  })
  const parts = (await readChildren(dir)).map((one) => [one.name, one.part])
  assert.deepEqual(parts, [
    ['px-1', 'S1'],
    ['px-2', undefined],
    ['px-3', undefined],
  ])
})

test('add.mjs --origin keeps the agent a finding comes from, worded from its run file', async (t) => {
  const dir = await live(t)
  await child(dir, 'px-4', {
    stage: 'Scenarios',
    description: '[S1] Review the retry',
    tokens: 1,
  })
  const [finding] = (await fixture('ours')).findings
  const add = (/** @type {string} */ id, /** @type {string} */ origin, extra = {}) =>
    script(
      'add.mjs',
      ['--review', dir, '--lens', 'process', '--origin', origin],
      JSON.stringify({ ...finding, id, ...extra }),
    )
  assert.equal((await add('process-1', 'px-4')).stdout, 'ADDED process-1\n')
  assert.equal((await add('process-2', 'pr')).stdout, 'ADDED process-2\n')
  assert.equal(
    (await add('process-3', 'px-4', { origin: 'Scenarios · the retry reviewer' })).stdout,
    'ADDED process-3\n',
  )
  assert.match((await add('process-4', 'px-99')).stdout, /^ADD_REFUSED origin px-99/)
  assert.match((await add('process-5', 'rv-bugs')).stdout, /^ADD_REFUSED --origin/)
  // The agent is checked even when the finding words its own origin.
  assert.match(
    (await add('process-6', 'px-98', { origin: 'Scenarios · someone' })).stdout,
    /^ADD_REFUSED origin px-98/,
  )
  const unprocessed = await script(
    'add.mjs',
    ['--review', dir, '--lens', 'bugs', '--origin', 'pr'],
    JSON.stringify({ ...finding, id: 'process-7' }),
  )
  assert.match(unprocessed.stdout, /^ADD_REFUSED --origin goes with --lens process/)
  // In one call, each finding names its own agent; an unknown one refuses it alone.
  const batch = await script(
    'add.mjs',
    ['--review', dir, '--lens', 'process'],
    JSON.stringify([
      { ...finding, id: 'process-8', originAgent: 'px-4' },
      { ...finding, id: 'process-9', originAgent: 'px-97' },
    ]),
  )
  assert.equal(batch.code, 2)
  assert.equal(
    batch.stdout,
    "ADDED process-8\nADD_REFUSED process-9: origin px-97: no agent of this review's process has that name\n",
  )
  const { findings } = (await createStore(dir).readAll()).review
  const of = (/** @type {string} */ id) => findings.find((one) => one.id === id)
  assert.equal(of('process-1')?.originAgent, 'px-4')
  assert.equal(of('process-1')?.origin, 'Scenarios · [S1] Review the retry')
  assert.equal(of('process-2')?.origin, 'the runner')
  assert.equal(of('process-3')?.origin, 'Scenarios · the retry reviewer')
  assert.equal(of('process-8')?.originAgent, 'px-4')
  assert.equal(of('process-8')?.origin, 'Scenarios · [S1] Review the retry')
})

test("a review agent's tool step says its result's size, and a read its file", async (t) => {
  const dir = await live(t)
  const post = (/** @type {Record<string, unknown>} */ event) =>
    hook(
      ['post', '--reviewer', 'rv-bugs', '--review', dir, '--project', '/repo'],
      JSON.stringify({ hook_event_name: 'PostToolUse', agent_id: 'a-1', ...event }),
    )
  await post({
    tool_name: 'Read',
    tool_input: { file_path: '/repo/src/retry.ts' },
    tool_response: {
      type: 'text',
      file: { filePath: '/repo/src/retry.ts', content: 'x'.repeat(1200) },
    },
  })
  await post({
    tool_name: 'Bash',
    tool_input: { command: 'git diff' },
    tool_response: { stdout: 'y'.repeat(30), stderr: 'zz' },
  })
  // A runner's child: the hooks module measured its result.
  await post({
    tool_name: 'Grep',
    tool_input: { pattern: 'retry' },
    tool_result_size: 77,
  })
  const steps = (await readFile(path.join(dir, 'reviewers', 'rv-bugs.jsonl'), 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  assert.deepEqual(
    steps.map((one) => [one.kind, one.size, one.path]),
    [
      ['read', 1200, 'src/retry.ts'],
      ['bash', 32, undefined],
      ['search', 77, undefined],
    ],
  )
})

test("hook.mjs ledger appends an agent's turns, each checked, under its name", async (t) => {
  const dir = await live(t)
  const turns = [
    {
      at: 1,
      turn: 0,
      usage: figure(10),
      reads: [{ tool: 'Read', path: 'a.ts', size: 40 }],
    },
    { at: 2, turn: 1, stage: 'Plan', part: 'S1', usage: figure(20) },
    { at: 3, turn: 2, usage: { models: 'none' } },
    { at: 4, turn: 3, agent: 'px-9', usage: figure(5) },
  ]
  await runFile(dir, 'px-1', [{ at: 0, kind: 'start' }])
  const wrote = await hook(
    ['ledger', '--reviewer', 'px-1', '--review', dir, '--project', dir],
    turns.map((one) => JSON.stringify(one)).join('\n'),
  )
  // The sound ones are written; the one left out is said.
  assert.equal(wrote.code, 1)
  assert.match(wrote.stderr, /ledger: 1 of 4 turns not written/)
  const { entries: ledger, skipped } = await readLedger(dir)
  assert.equal(skipped, 0)
  assert.deepEqual(
    ledger.map((one) => [one.agent, one.turn, one.stage, one.part, one.reads?.length]),
    [
      ['px-1', 0, undefined, undefined, 1],
      ['px-1', 1, 'Plan', 'S1', undefined],
      // Filed under the agent the hooks name, whatever the line says.
      ['px-1', 3, undefined, undefined, undefined],
    ],
  )
})

test("a file's cost is its size in tokens times the turns that send it again", () => {
  const runs = [
    {
      name: 'rv-bugs',
      steps: [
        { at: 1, kind: 'start' },
        { at: 2, kind: 'read', path: 'src/a.ts', size: 400 },
        { at: 3, kind: 'bash', size: 80 },
        { at: 4, kind: 'read', path: 'src/b.ts', size: 40 },
        { at: 5, kind: 'end' },
      ],
    },
    { name: 'px-1', steps: [{ at: 10, kind: 'read', path: 'src/a.ts', size: 800 }] },
  ]
  const ledger = [
    { at: 11, agent: 'px-1', turn: 0, usage: figure(1) },
    { at: 12, agent: 'px-1', turn: 1, usage: figure(1) },
    { at: 9, agent: 'px-1', turn: 2, usage: figure(1) },
  ]
  const files = fileCosts(runs, ledger)
  // src/a.ts: 100 tokens × 3 tool steps from it in rv-bugs, then 200 × 2 turns after it in px-1.
  assert.deepEqual(
    files.map((one) => [
      one.path,
      one.reads,
      one.size,
      one.sizeTokens,
      one.tokens,
      one.agents,
    ]),
    [
      ['src/a.ts', 2, 800, 200, 300 + 400, ['px-1', 'rv-bugs']],
      ['src/b.ts', 1, 40, 10, 10, ['rv-bugs']],
    ],
  )
})

test("a file's cost counts each tool once, and only the turns of the run that read it", () => {
  const runs = [
    {
      name: 'rv-bugs',
      steps: [
        { at: 1, kind: 'start' },
        { at: 2, kind: 'read', path: 'src/a.ts', size: 400, state: 'running' },
        { at: 3, kind: 'read', path: 'src/a.ts', size: 400, state: 'done' },
        { at: 4, kind: 'bash', state: 'running' },
        { at: 5, kind: 'bash', size: 80, state: 'done' },
        { at: 6, kind: 'end' },
        // Run again: what it does now owes nothing to the first run's read.
        { at: 10, kind: 'start' },
        { at: 11, kind: 'bash', state: 'running' },
        { at: 12, kind: 'bash', size: 8, state: 'done' },
        { at: 13, kind: 'end' },
      ],
    },
  ]
  const [file] = fileCosts(runs, [])
  // 100 tokens × the read itself and the one bash after it, in its run.
  assert.deepEqual([file?.path, file?.reads, file?.tokens], ['src/a.ts', 1, 200])
  const ledger = [
    { at: 4, agent: 'rv-bugs', turn: 0, usage: figure(1) },
    { at: 5, agent: 'rv-bugs', turn: 1, usage: figure(1) },
    { at: 11, agent: 'rv-bugs', turn: 2, usage: figure(1) },
  ]
  assert.equal(fileCosts(runs, ledger)[0]?.tokens, 200)
})

test('/api/review splits a process review by stage, agent and part, the rows summing to its total', async (t) => {
  const dir = await live(t)
  await mkdir(path.join(dir, 'process', 'reports'), { recursive: true })
  await writeFile(
    path.join(dir, 'process', 'stages.json'),
    JSON.stringify({
      stages: [
        {
          name: 'Scenarios',
          state: 'done',
          startedAt: 1,
          endedAt: 2,
          usage: [marked(1, 100, 1, 300, 2)],
        },
        {
          name: 'Verify',
          state: 'done',
          startedAt: 3,
          endedAt: 4,
          usage: [marked(1, 350, 3, 450, 4)],
        },
      ],
    }),
  )
  await runFile(dir, 'pr-process', [
    { at: 1, kind: 'start', label: 'Started', state: 'done', agent: 'runner-1' },
    {
      at: 9,
      kind: 'end',
      label: 'Ended',
      state: 'done',
      agent: 'runner-1',
      usage: figure(500),
    },
  ])
  await child(dir, 'px-1', {
    stage: 'Scenarios',
    description: '[S1] Retry',
    tokens: 1000,
    part: 'S1',
  })
  await child(dir, 'px-2', {
    stage: 'Scenarios',
    description: '[S2] Cache',
    tokens: 2000,
    part: 'S2',
  })
  await child(dir, 'px-3', { stage: 'Verify', description: 'Verify all', tokens: 700 })
  await child(dir, 'px-4', { description: 'Stray', tokens: 50 })
  await writeFile(
    path.join(dir, 'process', 'reports', 'verdicts.json'),
    JSON.stringify({
      title: 'Verdicts',
      columns: ['Candidate'],
      rows: [
        { cells: ['a'], origin: 'px-1' },
        { cells: ['b'], origin: 'px-1' },
        { cells: ['c'], origin: 'px-2' },
        { cells: ['d'], origin: 'pr' },
        { cells: ['e'], origin: 'px-99' },
      ],
      publishedAt: 1,
    }),
  )
  const findings = [
    { id: 'process-1', originAgent: 'px-1', verified: true },
    { id: 'process-2', originAgent: 'px-2', verified: true },
    { id: 'process-3', originAgent: 'px-2' },
    { id: 'process-4', originAgent: 'pr', verified: true },
  ]
  const usage = await reviewUsage(dir, {
    review: {
      findings,
      project: dir,
      verify: true,
      process: {
        steps: [{ name: 'Scenarios', parts: 'one per scenario' }, { name: 'Verify' }],
      },
    },
    decisions: { 'process-2': { state: 'dropped', runs: [], events: [] } },
    since: Infinity,
  })
  const split = usage.process
  assert.ok(split)
  assert.equal(split.splitBy, 'marks')
  assert.equal(split.total, 500 + 1000 + 2000 + 700 + 50)
  assert.equal(split.difference, 0)
  assert.equal(split.setup, 100)
  assert.equal(split.outside, 50 + 50)
  const row = (/** @type {string | null} */ name) =>
    split.stages.find((one) => one.name === name)
  assert.deepEqual(
    split.stages.map((one) => [one.name, one.runner, one.agents, one.tokens]),
    [
      ['Scenarios', 200, 3000, 3200],
      ['Verify', 100, 700, 800],
      [null, null, 50, 50],
    ],
  )
  // An origin no agent's stage holds counts in the row of no stage.
  assert.equal(row(null)?.funnel.candidates, 1)
  assert.equal(row('Scenarios')?.parts, 'one per scenario')
  assert.deepEqual(row('Scenarios')?.byPart, [
    { part: 'S2', agents: 1, tokens: 2000 },
    { part: 'S1', agents: 1, tokens: 1000 },
  ])
  // Candidates by their agent's stage; kept: confirmed, not dropped.
  assert.deepEqual(row('Scenarios')?.funnel, {
    candidates: 3,
    added: 3,
    kept: 1,
    perKept: 3200,
  })
  assert.deepEqual(split.runnerFindings, { candidates: 1, added: 1, kept: 1 })
  assert.equal(
    (usage.total?.tokens ?? 0) >= split.total,
    true,
    'the process is a part of the review',
  )
})

test('a process that names no part, and whose runner left no mark, is still split by stage and agent', async (t) => {
  const dir = await live(t)
  await mkdir(path.join(dir, 'process'), { recursive: true })
  await writeFile(
    path.join(dir, 'process', 'stages.json'),
    JSON.stringify({
      stages: [{ name: 'Scenarios', state: 'done', startedAt: 1, endedAt: 2 }],
    }),
  )
  await runFile(dir, 'pr-process', [
    { at: 1, kind: 'start', label: 'Started', state: 'done', agent: 'runner-1' },
    {
      at: 9,
      kind: 'end',
      label: 'Ended',
      state: 'done',
      agent: 'runner-1',
      usage: figure(300),
    },
  ])
  await child(dir, 'px-1', { stage: 'Scenarios', description: 'Retry', tokens: 1000 })
  const usage = await reviewUsage(dir, {
    review: { findings: [], project: dir },
    decisions: {},
    since: Infinity,
  })
  const split = usage.process
  assert.equal(split?.splitBy, 'none')
  assert.equal(split?.unsplit, 300)
  assert.deepEqual(
    split?.stages.map((one) => [one.name, one.runner, one.agents, one.byPart.length]),
    [['Scenarios', null, 1000, 0]],
  )
  assert.equal(split?.difference, 0)
  assert.equal(split?.stages[0]?.funnel.candidates, null)
  assert.equal(split?.problems, undefined)
  // A review with no process has no split.
  const plain = await live(t)
  const none = await reviewUsage(plain, {
    review: { findings: [], project: plain },
    decisions: {},
    since: Infinity,
  })
  assert.equal(none.process, null)
  assert.deepEqual(none.files, [])
})

test('Reset removes the ledger with the agents it counts', async (t) => {
  const dir = await live(t)
  await runFile(dir, 'rv-bugs', [{ at: 0, kind: 'start' }])
  await hook(
    ['ledger', '--reviewer', 'rv-bugs', '--review', dir, '--project', dir],
    JSON.stringify({ at: 1, turn: 0, usage: figure(1) }),
  )
  assert.equal((await readLedger(dir)).entries.length, 1)
  const store = createStore(dir)
  await store.halt()
  await store.reset()
  assert.deepEqual((await readLedger(dir)).entries, [])
  // A runner that ends after the reset writes no turn of the agents it removed.
  const late = await hook(
    ['ledger', '--reviewer', 'rv-bugs', '--review', dir, '--project', dir],
    JSON.stringify({ at: 2, turn: 1, usage: figure(1) }),
  )
  assert.equal(late.code, 1)
  assert.deepEqual((await readLedger(dir)).entries, [])
  // A cleaning's agent has no run file in the review, which waits to start for it.
  const cleaner = await hook(
    ['ledger', '--reviewer', 'cl-1a2b3c4d', '--review', dir, '--project', dir],
    JSON.stringify({ at: 3, turn: 0, usage: figure(1) }),
  )
  assert.equal(cleaner.code, 0, cleaner.stderr)
  assert.deepEqual(
    (await readLedger(dir)).entries.map((one) => one.agent),
    ['cl-1a2b3c4d'],
  )
})

test("marks that cannot be trusted give way to the runner's turns, and say so", async (t) => {
  const dir = await live(t)
  await mkdir(path.join(dir, 'process'), { recursive: true })
  await writeFile(
    path.join(dir, 'process', 'stages.json'),
    JSON.stringify({
      stages: [
        // Ended, but its end was never marked.
        {
          name: 'Scenarios',
          state: 'done',
          startedAt: 1,
          endedAt: 2,
          usage: [marked(1, 10, 1)],
        },
      ],
    }),
  )
  await runFile(dir, 'pr-process', [
    { at: 1, kind: 'start', label: 'Started', state: 'done', agent: 'runner-1' },
    {
      at: 9,
      kind: 'end',
      label: 'Ended',
      state: 'done',
      agent: 'runner-1',
      usage: figure(100),
    },
  ])
  await writeFile(
    path.join(dir, 'ledger.jsonl'),
    [
      { at: 1, agent: 'pr-process', turn: 0, usage: figure(10) },
      { at: 2, agent: 'pr-process', turn: 1, stage: 'Scenarios', usage: figure(60) },
      'not json',
    ]
      .map((one) => (typeof one === 'string' ? one : JSON.stringify(one)))
      .join('\n'),
  )
  const usage = await reviewUsage(dir, {
    review: { findings: [], project: dir },
    decisions: {},
    since: Infinity,
  })
  const split = usage.process
  assert.equal(split?.splitBy, 'ledger')
  assert.equal(split?.setup, 10)
  assert.equal(split?.stages.find((one) => one.name === 'Scenarios')?.runner, 60)
  assert.equal(split?.unsplit, 30)
  assert.equal(split?.difference, 0)
  assert.ok(split?.problems?.some((one) => one.startsWith('marks: run 1 of Scenarios')))
  assert.ok(split?.problems?.some((one) => one.startsWith('ledger: ')))
})
