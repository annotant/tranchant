import { expect, test } from 'vitest'
import type { ProcessRun, ReviewAgent, Step } from '../src/domain'
import {
  childLabels,
  gistOf,
  lensOf,
  OTHER,
  phaseOf,
  processProgressOf,
  progressOf,
} from '../src/progress'

const step = (fields: Partial<Step>): Step => ({
  at: 1,
  kind: 'read',
  label: 'src/a.ts',
  state: 'done',
  ...fields,
})
/** Findings by id, titled after it. */
const found = (...ids: string[]) => ids.map((id) => ({ id, title: `Title of ${id}` }))

const end = (state: 'done' | 'failed') =>
  step({ kind: 'end', label: state === 'done' ? 'Ended' : 'Stopped', state })

const running = (name: string, steps: Step[] = []): ReviewAgent => ({
  name,
  running: true,
  steps,
})
const ended = (name: string, steps: Step[] = [end('done')]): ReviewAgent => ({
  name,
  running: false,
  outcome: 'done',
  steps,
})
const stopped = (name: string, steps: Step[]): ReviewAgent => ({
  name,
  running: false,
  outcome: 'failed',
  steps,
})

test('a finding id bears the longest lens it starts with', () => {
  expect(lensOf('correctness-2', ['correctness', 'types'])).toBe('correctness')
  expect(lensOf('a-b-1', ['a', 'a-b'])).toBe('a-b')
  expect(lensOf('f-01', ['bugs'])).toBeUndefined()
  // A lens's name alone is no finding of it.
  expect(lensOf('types', ['types'])).toBeUndefined()
})

test('lenses count their findings once done, verifiers group by lens', () => {
  const progress = progressOf(
    [
      ended('rv-correctness'),
      ended('rv-types'),
      running('rv-tests', [step({ label: 'src/a.test.ts', state: 'running' })]),
      ended('vf-correctness-1'),
      running('vf-correctness-2', [
        step({ kind: 'search', label: 'usePeople(', state: 'running' }),
      ]),
      ended('vf-correctness-3'),
      running('vf-f-01'),
    ],
    found('correctness-1', 'correctness-2', 'correctness-3', 'f-01'),
  )
  expect(progress.lenses).toEqual([
    { lens: 'correctness', state: 'done', findings: 3 },
    { lens: 'types', state: 'done', findings: 0 },
    { lens: 'tests', state: 'running', findings: 0 },
  ])
  expect(progress.verifying).toEqual([
    { lens: 'correctness', state: 'running', done: 2, total: 3 },
    { lens: OTHER, state: 'running', done: 0, total: 1 },
  ])
  expect(progress.now).toEqual([
    { name: 'rv-tests', who: 'tests', step: 'Reading src/a.test.ts' },
    {
      name: 'vf-correctness-2',
      who: 'verifying correctness-2',
      step: 'Searching usePeople(',
    },
    { name: 'vf-f-01', who: 'verifying f-01', step: 'Starting' },
  ])
  expect([progress.done, progress.total]).toEqual([4, 7])
  expect(progress.stopped).toEqual([])
})

test('an ended agent shows its outcome, never its last step', () => {
  const progress = progressOf(
    [
      ended('rv-bugs', [step({ kind: 'tool', label: 'SubagentHandback' }), end('done')]),
      ended('rv-types', [step({ kind: 'tool', label: 'SubagentHandback' }), end('done')]),
      stopped('rv-conventions', [
        step({ label: 'AGENTS.md', state: 'failed' }),
        end('failed'),
      ]),
      stopped('rv-tests', [step({}), end('failed')]),
      ended('vf-bugs-1'),
    ],
    found('bugs-1', 'bugs-2'),
  )
  expect(progress.reports.map((one) => [one.lens, one.state, one.verdict])).toEqual([
    ['bugs', 'done', '2 findings'],
    ['types', 'done', 'no finding'],
    ['conventions', 'failed', 'stopped: Reading AGENTS.md failed'],
    ['tests', 'failed', 'stopped'],
  ])
  expect(progress.lenses.map((one) => one.state)).toEqual([
    'done',
    'done',
    'failed',
    'failed',
  ])
  expect(progress.stopped).toEqual(['conventions', 'tests'])
  expect(progress.now).toEqual([])
})

test('one finding is worded in the singular', () => {
  const progress = progressOf([ended('rv-bugs')], found('bugs-1'))
  expect(progress.reports[0]!.verdict).toBe('1 finding')
})

test('a stopped verifier marks its group failed once none of it runs', () => {
  const progress = progressOf(
    [ended('rv-bugs'), ended('vf-bugs-1'), stopped('vf-bugs-2', [end('failed')])],
    found('bugs-1', 'bugs-2'),
  )
  expect(progress.verifying).toEqual([
    { lens: 'bugs', state: 'failed', done: 2, total: 2 },
  ])
})

test('a stopped verifier keeps its group failed whatever the order, until one runs', () => {
  const ids = found('bugs-1', 'bugs-2')
  const stop = stopped('vf-bugs-1', [end('failed')])
  expect(
    progressOf([ended('rv-bugs'), stop, ended('vf-bugs-2')], ids).verifying[0]!.state,
  ).toBe('failed')
  expect(
    progressOf([ended('rv-bugs'), stop, running('vf-bugs-2')], ids).verifying[0]!.state,
  ).toBe('running')
})

test('a lens reports its last words, from the project, with what it looked at', () => {
  const root = '/work/app'
  const note = (label: string) => step({ kind: 'note', label })
  const progress = progressOf(
    [
      ended('rv-bugs', [
        step({ kind: 'start', label: 'Reviewing: bugs' }),
        step({ label: `${root}/src/a.ts` }),
        step({ label: `${root}/src/a.ts` }),
        step({ kind: 'bash', label: 'Show the diff' }),
        step({ kind: 'search', label: 'tenantId' }),
        note('Thinking.'),
        note(
          `I added 1 finding.\n- **bugs-1:** \`${root}/src/a.ts\` throws on undefined.`,
        ),
        end('done'),
      ]),
      ended('vf-bugs-1', [note('AMENDED: the mark moved.'), end('done')]),
      running('vf-bugs-2'),
    ],
    [...found('bugs-1', 'bugs-2'), { id: 'bugs-3', title: 'Third', verified: true }],
    `${root}/`,
  )
  const [report] = progress.reports
  expect(report).toEqual({
    lens: 'bugs',
    state: 'done',
    verdict: '3 findings',
    report: 'I added 1 finding.\n- **bugs-1:** `src/a.ts` throws on undefined.',
    gist: 'bugs-1: src/a.ts throws on undefined.',
    looked: '1 file · 1 command · 1 search',
    steps: expect.any(Array),
    findings: [
      {
        id: 'bugs-1',
        title: 'Title of bugs-1',
        check: 'amended',
        verifier: 'AMENDED: the mark moved.',
      },
      { id: 'bugs-2', title: 'Title of bugs-2', check: 'verifying' },
      { id: 'bugs-3', title: 'Third', check: 'verified' },
    ],
  })
  expect(report!.steps.map((one) => one.text)).toEqual([
    'Read src/a.ts',
    'Read src/a.ts',
    'Ran Show the diff',
    'Searched tenantId',
  ])
})

test('a lens that said nothing has no report, and its gist is empty', () => {
  const [report] = progressOf([running('rv-types')], []).reports
  expect(report!.report).toBeUndefined()
  expect([report!.gist, report!.looked, report!.verdict]).toEqual(['', '', 'Starting'])
})

test('a gist skips the sentence that only repeats the verdict', () => {
  expect(gistOf('No finding. I read `App.tsx`.')).toBe('I read App.tsx.')
  expect(gistOf('No finding.')).toBe('')
  expect(gistOf('I added 2 findings. - **a-1:** two plurals.')).toBe('a-1: two plurals.')
  expect(gistOf('VERIFIED The finding holds.')).toBe('')
  expect(gistOf('Everything renders as text. No finding.')).toBe(
    'Everything renders as text.',
  )
})

test('the summary agent is no lens: it counts as an agent, summarizing the change', () => {
  const progress = progressOf([running('sm-summary'), running('rv-bugs')], [])
  expect(progress.lenses.map((one) => one.lens)).toEqual(['bugs'])
  expect(progress.now).toEqual([
    { name: 'sm-summary', who: 'summarizing the change', step: 'Starting' },
    { name: 'rv-bugs', who: 'bugs', step: 'Starting' },
  ])
  expect([progress.done, progress.total]).toEqual([0, 2])
})

test('a review stopped, paused, pausing, running or done, from its pause, its stop and its agents', () => {
  const at = '2026-11-20T10:00:00Z'
  const busy = [{ running: true }]
  const idle = [{ running: false }]
  expect(phaseOf({ status: 'reviewing', stopped: { at } }, busy)).toBe('stopped')
  expect(phaseOf({ status: 'complete', stopped: { at } }, idle)).toBe('stopped')
  expect(phaseOf({ status: 'reviewing', paused: { at } }, busy)).toBe('pausing')
  expect(phaseOf({ status: 'reviewing', paused: { at } }, idle)).toBe('paused')
  expect(phaseOf({ status: 'reviewing' }, busy)).toBe('running')
  expect(phaseOf({ status: 'complete' }, idle)).toBe('done')
})

test('the lenses not started show queued; an interrupted one is neither done nor stopped', () => {
  const interrupted: ReviewAgent = {
    name: 'rv-tests',
    running: false,
    outcome: 'interrupted',
    steps: [step({ kind: 'end', label: 'Interrupted', state: 'failed' })],
  }
  const progress = progressOf([ended('rv-bugs'), interrupted], [], '', [
    'bugs',
    'tests',
    'docs',
  ])
  expect(progress.lenses).toEqual([
    { lens: 'bugs', state: 'done', findings: 0 },
    { lens: 'tests', state: 'interrupted', findings: 0 },
    { lens: 'docs', state: 'queued', findings: 0 },
  ])
  expect(progress.done).toBe(1)
  expect(progress.total).toBe(3)
  expect(progress.stopped).toEqual([])
  expect(progress.reports[1]?.verdict).toBe('interrupted · runs again on Resume')
})

/** A process run: its stages, and the agents its runner started, by name, stage and what they do. */
const run = (
  stages: ProcessRun['stages'],
  children: [
    name: string,
    stage: string | undefined,
    description?: string,
    startedAt?: number,
  ][],
): ProcessRun => ({
  stages,
  children: children.map(([name, stage, description, startedAt]) => ({
    name,
    agent: `agent-${name}`,
    parent: 'runner',
    ...(stage !== undefined && { stage }),
    ...(description !== undefined && { description }),
    ...(startedAt !== undefined && { startedAt }),
  })),
})

test("a process's stages fill with their agents that ended, striped when they started none", () => {
  const progress = processProgressOf(
    run(
      [
        { name: 'Plan', state: 'done', startedAt: 0, endedAt: 70_000 },
        { name: 'Wave', state: 'running', startedAt: 70_000 },
      ],
      [
        ['px-1', 'Wave', 'scenario 1'],
        ['px-2', 'Wave', 'scenario 2'],
        ['px-3', 'Wave'],
      ],
    ),
    [ended('px-1'), running('px-2'), stopped('px-3', [end('failed')])],
  )
  expect(progress.current).toBe('Wave')
  expect(progress.stages).toEqual([
    { name: 'Plan', state: 'done', sub: '1m 10s', agents: [] },
    {
      name: 'Wave',
      state: 'running',
      part: 2 / 3,
      sub: '2 of 3 agents ended',
      agents: [
        { name: 'px-1', label: 'scenario 1', state: 'done' },
        { name: 'px-2', label: 'scenario 2', state: 'running' },
        { name: 'px-3', label: 'px-3', state: 'failed' },
      ],
    },
  ])
  expect(progress.unstaged).toEqual([])
  const alone = processProgressOf(
    run([{ name: 'Inputs', state: 'running', startedAt: 0 }], []),
    [],
  )
  expect(alone.stages[0]).toEqual({
    name: 'Inputs',
    state: 'running',
    sub: 'running',
    agents: [],
  })
})

test("a process's planned stages show from the start, numbered by the plan, and fill by name", () => {
  const plan = [
    { name: 'Resolve', shown: '1. Resolve the target' },
    { name: 'Wave', shown: 'Review wave' },
    { name: 'Seams' },
    { name: 'Merge' },
  ]
  const before = processProgressOf(run([], []), [], 'running', plan)
  expect(before.current).toBeUndefined()
  expect(before.stages).toEqual([
    {
      name: 'Resolve the target',
      number: 1,
      state: 'pending',
      sub: 'not started',
      agents: [],
    },
    { name: 'Review wave', number: 2, state: 'pending', sub: 'not started', agents: [] },
    { name: 'Seams', number: 3, state: 'pending', sub: 'not started', agents: [] },
    { name: 'Merge', number: 4, state: 'pending', sub: 'not started', agents: [] },
  ])
  const midway = processProgressOf(
    run(
      [
        { name: 'Resolve', state: 'done', startedAt: 0, endedAt: 1000 },
        { name: '4. Plan the scenarios', state: 'done', startedAt: 1000, endedAt: 2000 },
        { name: 'Wave', state: 'running', startedAt: 2000, expect: 12 },
      ],
      [
        ['px-1', 'Wave', 'scenario 1'],
        ['px-2', 'Wave', 'scenario 2'],
        ['px-3', 'Wave', 'scenario 3'],
        ['px-4', 'Wave', 'scenario 4'],
      ],
    ),
    [ended('px-1'), ended('px-2'), ended('px-3'), running('px-4')],
    'running',
    plan,
  )
  expect(midway.current).toBe('Review wave')
  expect(
    midway.stages.map((one) => [one.number, one.name, one.state, one.extra, one.sub]),
  ).toEqual([
    [1, 'Resolve the target', 'done', undefined, '1s'],
    // Not in the plan: shown after the last planned stage started before it.
    [undefined, '4. Plan the scenarios', 'done', true, '1s'],
    [2, 'Review wave', 'running', undefined, '3 of 12 agents ended'],
    [3, 'Seams', 'pending', undefined, 'not started'],
    [4, 'Merge', 'pending', undefined, 'not started'],
  ])
  expect(midway.stages[2]?.part).toBe(3 / 12)
  const over = processProgressOf(
    run(
      [
        { name: 'Resolve', state: 'done', startedAt: 0, endedAt: 1000 },
        { name: 'Wave', state: 'done', startedAt: 5000, endedAt: 6000, runs: 2 },
        { name: 'Merge', state: 'done', startedAt: 6000, endedAt: 7000 },
      ],
      [],
    ),
    [],
    'done',
    plan,
  )
  expect(over.stages.map((one) => [one.name, one.state, one.runs, one.sub])).toEqual([
    ['Resolve the target', 'done', undefined, '1s'],
    ['Review wave', 'done', 2, '1s'],
    ['Seams', 'skipped', undefined, 'skipped'],
    ['Merge', 'done', undefined, '1s'],
  ])
  const notReached = processProgressOf(run([], []), [], 'stopped', plan)
  expect(notReached.stages.map((one) => [one.state, one.sub])[0]).toEqual([
    'pending',
    'not reached',
  ])
})

test('a stage the runner starts again runs, a stage it cut left open', () => {
  const progress = processProgressOf(
    run(
      [
        { name: 'Plan', state: 'running', startedAt: 9000, runs: 2 },
        { name: 'Wave', state: 'running', startedAt: 1000 },
      ],
      [],
    ),
    [running('pr-process')],
    'running',
    [{ name: 'Plan' }, { name: 'Wave' }],
  )
  expect(progress.current).toBe('Plan')
  expect(progress.stages.map((one) => [one.name, one.state, one.runs])).toEqual([
    ['Plan', 'running', 2],
    ['Wave', 'open', undefined],
  ])
})

test("a stage run again fills with its last run's agents, out of what that run expects, and lists them all", () => {
  const progress = processProgressOf(
    run(
      [{ name: 'Wave', state: 'running', startedAt: 5000, runs: 2, expect: 3 }],
      [
        ['px-1', 'Wave', 'first 1', 1000],
        ['px-2', 'Wave', 'first 2', 1000],
        ['px-3', 'Wave', 'second 1', 6000],
        ['px-4', 'Wave', 'unknown start'],
      ],
    ),
    [ended('px-1'), ended('px-2'), ended('px-3'), running('px-4')],
  )
  expect(progress.stages[0]).toMatchObject({
    name: 'Wave',
    state: 'running',
    runs: 2,
    part: 1 / 3,
    sub: '1 of 3 agents ended',
  })
  expect(progress.stages[0]?.agents.map((one) => one.name)).toEqual([
    'px-1',
    'px-2',
    'px-3',
    'px-4',
  ])
})

test('with no plan, the stages show as started, unnumbered; with one, those it does not name before it come first', () => {
  const started: ProcessRun['stages'] = [
    { name: 'Warm-up', state: 'done', startedAt: 0, endedAt: 1000 },
    { name: 'A', state: 'running', startedAt: 1000, expect: 2 },
  ]
  const children: Parameters<typeof run>[1] = [
    ['px-1', 'Warm-up', 'prep'],
    ['px-2', 'A', 'a 1'],
    ['px-3', 'A', 'a 2'],
    ['px-4', 'A', 'a 3'],
  ]
  const agents = [ended('px-1'), ended('px-2'), running('px-3'), running('px-4')]
  const alone = processProgressOf(run(started, children), agents)
  expect(alone.stages.map((one) => [one.name, one.number, one.extra, one.state])).toEqual(
    [
      ['Warm-up', undefined, undefined, 'done'],
      ['A', undefined, undefined, 'running'],
    ],
  )
  // Past what it said it starts: counted out of those it started.
  expect(alone.stages[1]?.sub).toBe('1 of 3 agents ended')
  const planned = processProgressOf(run(started, children), agents, 'paused', [
    { name: 'A' },
    { name: 'B' },
  ])
  expect(
    planned.stages.map((one) => [one.name, one.number, one.extra, one.state, one.sub]),
  ).toEqual([
    ['Warm-up', undefined, true, 'done', '1 agent · 1s'],
    ['A', 1, undefined, 'open', '1 of 3 agents ended · paused'],
    ['B', 2, undefined, 'pending', 'not started'],
  ])
  expect(planned.stages[0]?.agents.map((one) => one.label)).toEqual(['prep'])
  expect(planned.current).toBeUndefined()
})

test('a process that names no stage still shows its agents, under no stage', () => {
  const progress = processProgressOf(
    run(
      [],
      [
        ['px-1', undefined, 'code-reviewer'],
        ['px-2', 'Gone', 'silent-failure-hunter'],
      ],
    ),
    [running('px-1'), ended('px-2')],
  )
  expect(progress.stages).toEqual([])
  expect(progress.current).toBeUndefined()
  expect(progress.unstaged.map((one) => [one.label, one.state])).toEqual([
    ['code-reviewer', 'running'],
    ['silent-failure-hunter', 'done'],
  ])
})

test("the runner and its agents are named in the Now row, and its findings are the process's", () => {
  const labels = childLabels(
    run(
      [],
      [
        ['px-1', undefined, 'scenario 1'],
        ['px-2', undefined],
      ],
    ),
  )
  const progress = progressOf(
    [
      running('pr-process', [step({ label: 'src/plan.md', state: 'running' })]),
      running('px-1', [step({ label: 'src/a.ts', state: 'running' })]),
      running('px-2'),
      running('vf-process-1'),
      ended('sm-summary'),
    ],
    found('process-1'),
    '',
    [],
    labels,
  )
  expect(progress.now.map((one) => one.who)).toEqual([
    'process',
    'scenario 1',
    'px-2',
    'verifying process-1',
  ])
  expect(progress.verifying.map((one) => one.lens)).toEqual(['process'])
  expect(progress.summarizer).toBe('done')
  expect(progress.total).toBe(5)
})

test('Pause now leaves the stage it cut running: only the last started runs, the other reads as cut', () => {
  const stages: ProcessRun['stages'] = [
    { name: 'Plan', state: 'done', startedAt: 0, endedAt: 1000 },
    { name: 'Wave', state: 'running', startedAt: 1000 },
    { name: 'Plan again', state: 'running', startedAt: 5000 },
  ]
  const children: Parameters<typeof run>[1] = [
    ['px-1', 'Wave', 'scenario 1'],
    ['px-2', 'Wave', 'scenario 2'],
    ['px-3', 'Wave', 'scenario 3'],
  ]
  const agents = [
    ended('px-1'),
    { ...stopped('px-2', [end('failed')]), outcome: 'interrupted' as const },
  ]
  const live = processProgressOf(run(stages, children), [
    running('pr-process'),
    ...agents,
  ])
  expect(live.current).toBe('Plan again')
  expect(live.runnerStarted).toBe(true)
  expect(live.stages.map((one) => [one.name, one.state, one.sub, one.part])).toEqual([
    ['Plan', 'done', '1s', undefined],
    // An interrupted agent has not ended; one not read yet has just started.
    ['Wave', 'open', '1 of 3 agents ended · interrupted', undefined],
    ['Plan again', 'running', 'running', undefined],
  ])
  expect(live.stages[1]?.agents.map((one) => one.state)).toEqual([
    'done',
    'interrupted',
    'running',
  ])
  const paused = processProgressOf(run(stages, []), [], 'paused')
  expect(paused.current).toBeUndefined()
  expect(paused.runnerStarted).toBe(false)
  expect(paused.stages.map((one) => [one.state, one.sub])).toEqual([
    ['done', '1s'],
    ['open', 'paused'],
    ['open', 'paused'],
  ])
  expect(processProgressOf(run(stages, []), [], 'stopped').stages.at(-1)?.sub).toBe(
    'stopped before it ended',
  )
  expect(processProgressOf(run(stages, []), [], 'done').stages.at(-1)?.sub).toBe(
    'never ended',
  )
})

test('a stage cut by Pause now stays cut once the stage after it ended', () => {
  const progress = processProgressOf(
    run(
      [
        { name: 'Wave', state: 'running', startedAt: 0 },
        { name: 'Plan again', state: 'done', startedAt: 10, endedAt: 1010 },
      ],
      [],
    ),
    [running('pr-process')],
  )
  expect(progress.current).toBeUndefined()
  expect(progress.stages.map((one) => [one.name, one.state, one.sub])).toEqual([
    ['Wave', 'open', 'interrupted'],
    ['Plan again', 'done', '1s'],
  ])
})

test('a done stage counts its agents, and says no time it was not told', () => {
  const progress = processProgressOf(
    run(
      [{ name: 'Wave', state: 'done', startedAt: 0 }],
      [
        ['px-1', 'Wave'],
        ['px-2', 'Wave'],
      ],
    ),
    [ended('px-1'), ended('px-2')],
  )
  expect(progress.stages[0]?.sub).toBe('2 agents')
  expect(progress.stages[0]?.agents.map((one) => one.label)).toEqual(['px-1', 'px-2'])
})
