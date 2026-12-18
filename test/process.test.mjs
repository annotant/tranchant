// A group's process run as written: the runner's scripts (stage.mjs,
// report.mjs, wait.mjs), what hook.mjs lets the runner (`pr-process`) and
// its children (`px-<n>`) run, a child's answer, and a finding's origin and
// the step that verified it.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { before, test } from 'node:test'
import {
  planStages,
  readChildren,
  readProcess,
  readReports,
} from '../skills/tranchant/scripts/lib/process.mjs'
import { createStore, findingPath } from '../skills/tranchant/scripts/lib/store.mjs'
import { SCRIPTS, fixture, importReview, run, tempDir } from './helpers.mjs'

/** @type {string} */
let stateDir

before(async (t) => {
  stateDir = await tempDir(t)
})

let reviews = 0

/**
 * A review the hooks run, no finding landed yet.
 * @param {import('node:test').TestContext} t
 */
async function live(t) {
  const { dir } = await importReview(t, 'ours', stateDir, {
    id: `process-${++reviews}`,
    status: 'reviewing',
    findings: [],
  })
  // A /tranchant review records its lenses: what Stop and Reset need.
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

/**
 * A child's run file, as the hooks write it: its start, and its end once it ended.
 * @param {string} dir
 * @param {string} name
 * @param {{ agent: string, stage?: string, ended?: boolean }} child
 */
async function child(dir, name, { agent, stage, ended = false }) {
  const steps = [
    {
      at: Date.now(),
      kind: 'start',
      label: 'general-purpose: retry',
      state: 'done',
      agent,
      parent: 'runner-1',
      ...(stage && { stage }),
    },
    ...(ended
      ? [{ at: Date.now(), kind: 'end', label: 'Ended', state: 'done', agent }]
      : []),
  ]
  await mkdir(path.join(dir, 'reviewers'), { recursive: true })
  await writeFile(
    path.join(dir, 'reviewers', `${name}.jsonl`),
    steps.map((step) => `${JSON.stringify(step)}\n`).join(''),
  )
}

test('stage.mjs starts and ends each stage, one started again running again, while the review runs', async (t) => {
  const dir = await live(t)
  const stage = (/** @type {string[]} */ ...args) =>
    script('stage.mjs', ['--review', dir, ...args])
  const read = async () =>
    JSON.parse(await readFile(path.join(dir, 'process', 'stages.json'), 'utf8')).stages
  assert.equal((await stage('start', 'Scenarios')).stdout, 'STAGE_STARTED Scenarios\n')
  assert.match(
    (await stage('end', 'Seams')).stdout,
    /^STAGE_REFUSED no stage Seams started/,
  )
  // A name of several words, as the process says it.
  assert.equal(
    (await stage('start', 'Whole', 'diff')).stdout,
    'STAGE_STARTED Whole diff\n',
  )
  assert.equal((await stage('end', 'Scenarios')).stdout, 'STAGE_ENDED Scenarios\n')
  assert.match(
    (await stage('end', 'Scenarios')).stdout,
    /^STAGE_REFUSED stage Scenarios ended already/,
  )
  assert.deepEqual(
    (await read()).map((/** @type {any} */ one) => [
      one.name,
      one.state,
      typeof one.endedAt,
      one.runs,
    ]),
    [
      ['Scenarios', 'done', 'number', undefined],
      ['Whole diff', 'running', 'undefined', undefined],
    ],
  )
  // Started again: it runs again, in its place, its runs counted, what it expects its last start's.
  assert.equal(
    (await stage('start', 'Scenarios', '--expect', '12')).stdout,
    'STAGE_STARTED Scenarios\n',
  )
  assert.equal((await stage('start', 'Scenarios')).stdout, 'STAGE_STARTED Scenarios\n')
  assert.deepEqual(
    (await read()).map((/** @type {any} */ one) => [
      one.name,
      one.state,
      typeof one.endedAt,
      one.runs,
      one.expect,
    ]),
    [
      ['Scenarios', 'running', 'undefined', 3, undefined],
      ['Whole diff', 'running', 'undefined', undefined, undefined],
    ],
  )
  assert.equal(
    (await stage('start', 'Wave', '--expect', '3')).stdout,
    'STAGE_STARTED Wave\n',
  )
  assert.equal((await read()).at(-1).expect, 3)
  for (const bad of [
    ['start', 'Wave', '--expect=-1'],
    ['start', 'Wave', '--expect', '1000'],
    ['start', 'Wave', '--expect', 'two'],
    ['end', 'Wave', '--expect', '3'],
  ]) {
    const refused = await stage(...bad)
    assert.equal(refused.code, 2, bad.join(' '))
    assert.match(refused.stdout, /^STAGE_REFUSED --expect/)
  }
  const long = 'x'.repeat(161)
  assert.match((await stage('start', long)).stdout, /^STAGE_REFUSED .*160 characters/)
  assert.equal(
    (await stage('start', 'y'.repeat(160))).stdout,
    `STAGE_STARTED ${'y'.repeat(160)}\n`,
  )
  await createStore(dir).complete()
  const late = await stage('start', 'Late')
  assert.equal(late.code, 2)
  assert.match(late.stdout, /^STAGE_REFUSED the review is complete, not reviewing/)
})

test('report.mjs publishes a table in the process words, the same title replacing it', async (t) => {
  const dir = await live(t)
  const report = (/** @type {unknown} */ table) =>
    script('report.mjs', ['--review', dir], JSON.stringify(table))
  const table = {
    title: 'Scenarios',
    columns: ['Scenario', 'Status'],
    statuses: { 'Must resolve': 'broken', Clear: 'ok' },
    rows: [
      {
        cells: ['Retry after a timeout', 'Must resolve'],
        status: 'Must resolve',
        details: '**why**',
      },
      { cells: ['Two tabs', 'Clear'], status: 'Clear' },
    ],
  }
  assert.equal((await report(table)).stdout, 'REPORTED scenarios\n')
  assert.equal(
    (await report({ ...table, rows: table.rows.slice(1) })).stdout,
    'REPORTED scenarios\n',
  )
  const written = JSON.parse(
    await readFile(path.join(dir, 'process', 'reports', 'scenarios.json'), 'utf8'),
  )
  assert.deepEqual(written.rows, [{ cells: ['Two tabs', 'Clear'], status: 'Clear' }])
  for (const [unsound, reason] of /** @type {const} */ ([
    [
      { ...table, statuses: { Clear: 'green' } },
      /statuses\.Clear: ok, broken, uncertain, none/,
    ],
    [{ ...table, rows: [{ cells: ['one'] }] }, /rows\[0\]\.cells: 2 cells/],
    [
      { ...table, rows: [{ cells: ['a', 'b'], status: 'Nit' }] },
      /rows\[0\]\.status: one of the report's statuses/,
    ],
    [{ ...table, title: 'Two\nlines' }, /^REPORT_REFUSED title: one line/],
  ])) {
    const ran = await report(unsound)
    assert.equal(ran.code, 2)
    assert.match(ran.stdout, reason)
  }
})

test('a report published again keeps its first publishedAt, which the process cannot set', async (t) => {
  const dir = await live(t)
  const file = path.join(dir, 'process', 'reports', 'plan.json')
  const report = (/** @type {unknown} */ table) =>
    script('report.mjs', ['--review', dir], JSON.stringify(table))
  const plan = { title: 'Plan', columns: ['Scenario'], rows: [{ cells: ['one'] }] }
  const since = Date.now()
  await report({ ...plan, publishedAt: 1 })
  const first = JSON.parse(await readFile(file, 'utf8'))
  assert.ok(first.publishedAt >= since && first.publishedAt <= Date.now())
  await writeFile(file, JSON.stringify({ ...first, publishedAt: 42 }))
  await report({ ...plan, rows: [{ cells: ['two'] }] })
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), {
    ...plan,
    rows: [{ cells: ['two'] }],
    publishedAt: 42,
  })
  // One that says none, an older Tranchant's, takes the time of this publication.
  await writeFile(file, JSON.stringify(plan))
  await report(plan)
  assert.ok(JSON.parse(await readFile(file, 'utf8')).publishedAt >= since)
  // One that cannot be read is refused: read as none, the report would lose its place.
  await rm(file)
  await mkdir(file)
  const refused = await report(plan)
  assert.equal(refused.code, 2)
  assert.match(refused.stdout, /^REPORT_REFUSED plan\.json cannot be read \(EISDIR\)/)
})

test('the reports read back in the order their titles were first published, an unsound one named', async (t) => {
  const dir = await live(t)
  const reports = path.join(dir, 'process', 'reports')
  await mkdir(reports, { recursive: true })
  const plan = { title: 'Plan', columns: ['Scenario'], rows: [{ cells: ['one'] }] }
  const assumptions = { title: 'Assumptions', columns: ['Id'], rows: [] }
  const write = (/** @type {string} */ name, /** @type {unknown} */ value) =>
    writeFile(path.join(reports, `${name}.json`), JSON.stringify(value))
  await write('plan', { ...plan, publishedAt: 1 })
  await write('assumptions', { ...assumptions, publishedAt: 2 })
  // No time, or one that is none: first, by name.
  await write('older', { ...plan, title: 'Older' })
  await write('odd', { ...plan, title: 'Odd', publishedAt: 'soon' })
  await writeFile(path.join(reports, 'broken.json'), '{')
  await write('other', { title: 'Other' })
  await mkdir(path.join(reports, 'folder.json'))
  const read = await readReports(dir)
  assert.deepEqual(read.reports, [
    { ...plan, title: 'Odd', slug: 'odd', publishedAt: 0 },
    { ...plan, title: 'Older', slug: 'older', publishedAt: 0 },
    { ...plan, slug: 'plan', publishedAt: 1 },
    { ...assumptions, slug: 'assumptions', publishedAt: 2 },
  ])
  assert.deepEqual(read.problems, [
    'broken.json is not JSON',
    'folder.json cannot be read (EISDIR)',
    'other.json is not a report (columns: 1 to 8 names, one line of 40 characters each)',
  ])
  assert.deepEqual(await readReports(await live(t)), { reports: [], problems: [] })
})

test('the reports past 32 are named, and a folder that cannot be listed is said, not taken for none', async (t) => {
  const dir = await live(t)
  const reports = path.join(dir, 'process', 'reports')
  await mkdir(reports, { recursive: true })
  for (let n = 10; n < 44; n++)
    await writeFile(
      path.join(reports, `r${n}.json`),
      JSON.stringify({ title: `R${n}`, columns: ['Step'], rows: [] }),
    )
  const read = await readReports(dir)
  assert.equal(read.reports.length, 32)
  assert.deepEqual(read.problems, [
    'r42.json, r43.json not shown, past the 32 reports read',
  ])
  const other = await live(t)
  await mkdir(path.join(other, 'process'), { recursive: true })
  await writeFile(path.join(other, 'process', 'reports'), '')
  await assert.rejects(readReports(other), /process\/reports cannot be read \(ENOTDIR\)/)
  const unlisted = await readProcess(other)
  assert.deepEqual(unlisted.reports, [])
  assert.deepEqual(unlisted.problems, [
    'reports: process/reports cannot be read (ENOTDIR)',
  ])
})

test("wait.mjs returns once a stage's children ended, with their answers", async (t) => {
  const dir = await live(t)
  assert.match(
    (await script('wait.mjs', ['--review', dir, 'Scenarios'])).stdout,
    /^WAIT_REFUSED no stage Scenarios started/,
  )
  await script('stage.mjs', ['--review', dir, 'start', 'Scenarios'])
  await child(dir, 'px-1', { agent: 'agent-a', stage: 'Scenarios', ended: true })
  await child(dir, 'px-2', { agent: 'agent-b', stage: 'Scenarios' })
  await child(dir, 'px-3', { agent: 'agent-c', ended: true })
  const still = await script('wait.mjs', [
    '--review',
    dir,
    'Scenarios',
    '--timeout-ms',
    '0',
  ])
  assert.equal(still.stdout, 'STILL_RUNNING 1 px-2\n')
  // Its answer kept by the hooks, then its end.
  const answer = await run(
    process.execPath,
    [
      path.join(SCRIPTS, 'hook.mjs'),
      'answer',
      '--reviewer',
      'px-2',
      '--review',
      dir,
      '--project',
      '-',
      '--agent',
      'agent-b',
    ],
    { input: 'No defect in the retry.', env: { TRANCHANT_STATE_DIR: stateDir } },
  )
  assert.equal(answer.code, 0, answer.stderr)
  await child(dir, 'px-2', { agent: 'agent-b', stage: 'Scenarios', ended: true })
  const settled = await script('wait.mjs', [
    '--review',
    dir,
    'Scenarios',
    '--timeout-ms',
    '5000',
  ])
  const answerFile = path.join(dir, 'process', 'agent-b.md')
  assert.equal(settled.stdout, `ANSWER px-1 -\nANSWER px-2 ${answerFile}\nSETTLED 2\n`)
  assert.equal(await readFile(answerFile, 'utf8'), 'No defect in the retry.')
  // No stage: every child.
  assert.match(
    (await script('wait.mjs', ['--review', dir, '--timeout-ms', '5000'])).stdout,
    /SETTLED 3\n$/,
  )
})

test("wait.mjs on a stage run again waits for its last run's agents alone", async (t) => {
  const dir = await live(t)
  const wait = () => script('wait.mjs', ['--review', dir, 'Review', '--timeout-ms', '0'])
  await script('stage.mjs', ['--review', dir, 'start', 'Review'])
  await child(dir, 'px-1', { agent: 'agent-a', stage: 'Review', ended: true })
  await script('stage.mjs', ['--review', dir, 'end', 'Review'])
  await new Promise((resolve) => setTimeout(resolve, 5))
  await script('stage.mjs', ['--review', dir, 'start', 'Review'])
  assert.equal((await wait()).stdout, 'SETTLED 0\n')
  await new Promise((resolve) => setTimeout(resolve, 5))
  await child(dir, 'px-2', { agent: 'agent-b', stage: 'Review' })
  assert.equal((await wait()).stdout, 'STILL_RUNNING 1 px-2\n')
  await child(dir, 'px-2', { agent: 'agent-b', stage: 'Review', ended: true })
  assert.equal((await wait()).stdout, 'ANSWER px-2 -\nSETTLED 1\n')
})

test('wait.mjs --one returns once one of the running children ended: a place under the cap', async (t) => {
  const dir = await live(t)
  await script('stage.mjs', ['--review', dir, 'start', 'Scenarios'])
  await child(dir, 'px-1', { agent: 'agent-a', stage: 'Scenarios' })
  await child(dir, 'px-2', { agent: 'agent-b', stage: 'Scenarios' })
  const waiting = script('wait.mjs', [
    '--review',
    dir,
    'Scenarios',
    '--one',
    '--timeout-ms',
    '5000',
  ])
  await new Promise((resolve) => setTimeout(resolve, 300))
  await child(dir, 'px-1', { agent: 'agent-a', stage: 'Scenarios', ended: true })
  assert.equal((await waiting).stdout, 'ANSWER px-1 -\nSTILL_RUNNING 1 px-2\n')
  await child(dir, 'px-2', { agent: 'agent-b', stage: 'Scenarios', ended: true })
  assert.equal(
    (
      await script('wait.mjs', [
        '--review',
        dir,
        'Scenarios',
        '--one',
        '--timeout-ms',
        '5000',
      ])
    ).stdout,
    'SETTLED 2\n',
  )
})

test('hook.mjs lets the runner run its scripts, and its children none', async (t) => {
  const dir = await live(t)
  const project = await tempDir(t)
  /** @param {string} name @param {string} command */
  const pre = async (name, command) => {
    const ran = await run(
      process.execPath,
      [
        path.join(SCRIPTS, 'hook.mjs'),
        'pre',
        '--reviewer',
        name,
        '--review',
        dir,
        '--project',
        project,
      ],
      {
        input: JSON.stringify({
          tool_name: 'Bash',
          tool_input: { command },
          tool_use_id: `t-${Math.random()}`,
          agent_id: 'a1',
        }),
        env: { TRANCHANT_STATE_DIR: stateDir },
      },
    )
    assert.equal(ran.code, 0, ran.stderr)
    return ran.stdout
      ? JSON.parse(ran.stdout).hookSpecificOutput.permissionDecisionReason
      : undefined
  }
  for (const command of [
    `node ${SCRIPTS}stage.mjs --review ${dir} start Scenarios`,
    `node ${SCRIPTS}wait.mjs --review ${dir} Scenarios`,
    `node ${SCRIPTS}report.mjs --review ${dir} <<'R'\n{}\nR`,
    `node ${SCRIPTS}add.mjs --review ${dir} --lens process <<'F'\n{}\nF`,
    `node ${SCRIPTS}verify.mjs process-1 --review ${dir} --by "Seams · checker"`,
    `node ${SCRIPTS}summarize.mjs --review ${dir} <<'S'\n{}\nS`,
  ])
    assert.equal(await pre('pr-process', command), undefined, command)
  assert.match(
    await pre(
      'pr-process',
      `node ${SCRIPTS}add.mjs --review ${dir} --lens bugs <<'F'\n{}\nF`,
    ),
    /^Refused: a reviewer names its lens, .* --lens process\./,
  )
  assert.match(
    await pre('pr-process', `node ${SCRIPTS}reply.mjs f-01 --review ${dir}`),
    /^Refused: the runner of the process does not run reply\.mjs/,
  )
  // Its verdicts on its own findings only, and it removes none.
  assert.match(
    await pre(
      'pr-process',
      `node ${SCRIPTS}verify.mjs bugs-1 --review ${dir} --by "x · y"`,
    ),
    /^Refused: the runner gives its process's verdicts on its own findings only/,
  )
  assert.match(
    await pre('pr-process', `node ${SCRIPTS}remove.mjs process-1 --review ${dir}`),
    /^Refused: the runner of the process does not run remove\.mjs/,
  )
  assert.match(
    await pre(
      'px-1',
      `node ${SCRIPTS}add.mjs --review ${dir} --lens process <<'F'\n{}\nF`,
    ),
    /^Refused: an agent of the process reads and reports to its runner/,
  )
  assert.match(await pre('px-1', 'rm -rf src'), /^Refused: rm is not a reading command/)
  assert.equal(await pre('px-1', `git -C ${project} diff main...HEAD`), undefined)
})

test("a process's finding keeps its origin and disposition, and the step that verified it", async (t) => {
  const dir = await live(t)
  const [finding] = (await fixture('ours')).findings
  const found = {
    ...finding,
    id: 'process-1',
    origin: 'Scenarios · retry reviewer',
    disposition: 'Must resolve before MR',
  }
  const added = await script(
    'add.mjs',
    ['--review', dir, '--lens', 'process'],
    JSON.stringify(found),
  )
  assert.equal(added.stdout, 'ADDED process-1\n', added.stderr)
  const unsound = await script(
    'add.mjs',
    ['--review', dir, '--lens', 'process'],
    JSON.stringify({ ...found, id: 'process-2', origin: 'two\nlines' }),
  )
  assert.match(
    unsound.stdout,
    /^ADD_REFUSED .*origin: one line of 120 characters at most/,
  )
  const verified = await script('verify.mjs', [
    'process-1',
    '--review',
    dir,
    '--by',
    'Verification · verifier',
  ])
  assert.equal(verified.stdout, 'VERIFIED process-1\n', verified.stderr)
  const kept = JSON.parse(await readFile(findingPath(dir, 'process-1'), 'utf8'))
  assert.equal(kept.verified, true)
  assert.equal(kept.verifiedBy, 'Verification · verifier')
  // Amended by Tranchant's verifier: it stays the process's finding, verified by Tranchant.
  const amended = await script(
    'verify.mjs',
    ['process-1', '--review', dir, '--amend'],
    JSON.stringify({
      ...found,
      title: 'Retry reuses no idempotency key',
      origin: 'elsewhere',
    }),
  )
  assert.equal(amended.stdout, 'AMENDED process-1\n', amended.stderr)
  const after = JSON.parse(await readFile(findingPath(dir, 'process-1'), 'utf8'))
  assert.equal(after.origin, 'Scenarios · retry reviewer')
  assert.equal(after.disposition, 'Must resolve before MR')
  assert.equal(after.lens, 'process')
  assert.equal(after.verifiedBy, undefined)
})

test("add.mjs adds a process's findings in one call, the sound ones, and verify.mjs gives their verdicts in one", async (t) => {
  const dir = await live(t)
  const [finding] = (await fixture('ours')).findings
  const at = (/** @type {number} */ n) => ({
    ...finding,
    id: `process-${n}`,
    origin: 'Scenarios · retry reviewer',
  })
  const added = await script(
    'add.mjs',
    ['--review', dir, '--lens', 'process'],
    JSON.stringify([
      at(1),
      { ...at(2), origin: 'two\nlines' },
      { title: 'no id' },
      at(3),
    ]),
  )
  assert.equal(added.code, 2)
  const lines = added.stdout.trim().split('\n')
  assert.equal(lines.length, 4, added.stdout)
  assert.equal(lines[0], 'ADDED process-1')
  assert.match(lines[1] ?? '', /^ADD_REFUSED process-2: .*origin: one line/)
  assert.match(lines[2] ?? '', /^ADD_REFUSED #3: /)
  assert.equal(lines[3], 'ADDED process-3')
  for (const id of ['process-1', 'process-3'])
    assert.equal(JSON.parse(await readFile(findingPath(dir, id), 'utf8')).lens, 'process')
  assert.equal(existsSync(findingPath(dir, 'process-2')), false)
  const again = await script(
    'add.mjs',
    ['--review', dir, '--lens', 'process'],
    JSON.stringify([at(2)]),
  )
  assert.equal(again.stdout, 'ADDED process-2\n', again.stderr)
  assert.equal(again.code, 0)
  const empty = await script('add.mjs', ['--review', dir], '[]')
  assert.match(empty.stdout, /^ADD_REFUSED no finding given/)

  const verified = await script('verify.mjs', [
    'process-1',
    'process-3',
    'process-9',
    '--review',
    dir,
    '--by',
    'Verification · verifiers',
  ])
  assert.equal(verified.code, 2)
  const verdicts = verified.stdout.trim().split('\n')
  assert.deepEqual(verdicts.slice(0, 2), ['VERIFIED process-1', 'VERIFIED process-3'])
  assert.match(verdicts[2] ?? '', /^VERIFY_REFUSED process-9: /)
  for (const id of ['process-1', 'process-3']) {
    const kept = JSON.parse(await readFile(findingPath(dir, id), 'utf8'))
    assert.equal(kept.verified, true)
    assert.equal(kept.verifiedBy, 'Verification · verifiers')
  }
  assert.equal(
    JSON.parse(await readFile(findingPath(dir, 'process-2'), 'utf8')).verified,
    undefined,
  )
  const amend = await script(
    'verify.mjs',
    ['process-1', 'process-2', '--review', dir, '--amend'],
    JSON.stringify(at(1)),
  )
  assert.match(amend.stdout, /^VERIFY_REFUSED an amendment names one finding alone/)
  const fromFile = await script('verify.mjs', [
    'process-1',
    'process-2',
    '--review',
    dir,
    '--file',
    'finding.json',
  ])
  assert.match(fromFile.stdout, /^VERIFY_REFUSED an amendment names one finding alone/)
  const sound = await script('verify.mjs', ['process-2', 'process-3', '--review', dir])
  assert.equal(sound.code, 0, sound.stderr)
  assert.equal(sound.stdout, 'VERIFIED process-2\nVERIFIED process-3\n')
})

test('brief.mjs writes the brief the process shares, again replacing it, while the review runs', async (t) => {
  const dir = await live(t)
  const file = path.join(dir, 'process', 'brief.md')
  const written = await script(
    'brief.mjs',
    ['--review', dir],
    '  # Brief\n\nRead the diff.  ',
  )
  assert.equal(written.stdout, `BRIEF_WRITTEN ${file}\n`, written.stderr)
  assert.equal(await readFile(file, 'utf8'), '# Brief\n\nRead the diff.\n')
  await script('brief.mjs', ['--review', dir], 'Second.')
  assert.equal(await readFile(file, 'utf8'), 'Second.\n')
  for (const [input, why] of /** @type {[string, RegExp][]} */ ([
    ['', /^BRIEF_REFUSED no brief given/],
    ['x'.repeat(64 * 1024 + 1), /^BRIEF_REFUSED a brief takes 65536 characters at most/],
  ])) {
    const refused = await script('brief.mjs', ['--review', dir], input)
    assert.equal(refused.code, 2)
    assert.match(refused.stdout, why)
  }
  await createStore(dir).complete()
  const late = await script('brief.mjs', ['--review', dir], 'Late.')
  assert.equal(late.code, 2)
  assert.match(late.stdout, /^BRIEF_REFUSED the review is complete, not reviewing/)
  assert.equal(await readFile(file, 'utf8'), 'Second.\n')
})

test('a stages file that cannot be read is refused, never written over; Reset removes process/', async (t) => {
  const dir = await live(t)
  await mkdir(path.join(dir, 'process'), { recursive: true })
  await writeFile(path.join(dir, 'process', 'stages.json'), '{ not json')
  const refused = await script('stage.mjs', ['--review', dir, 'start', 'Scenarios'])
  assert.equal(refused.code, 2)
  assert.match(refused.stdout, /^STAGE_REFUSED process\/stages\.json is not JSON/)
  assert.equal(
    await readFile(path.join(dir, 'process', 'stages.json'), 'utf8'),
    '{ not json',
  )
  assert.match(
    (await script('wait.mjs', ['--review', dir, '--timeout-ms', '0'])).stdout,
    /^WAIT_REFUSED process\/stages\.json is not JSON/,
  )
  await writeFile(path.join(dir, 'process', 'stages.json'), '{"stages": []}')
  assert.equal(
    (await script('stage.mjs', ['--review', dir, 'start', 'Scenarios'])).stdout,
    'STAGE_STARTED Scenarios\n',
  )
  const store = createStore(dir)
  await store.halt()
  await store.reset()
  assert.equal(existsSync(path.join(dir, 'process')), false)
})

test("a review plans its group's stage steps alone, each name once, and none without a stage", () => {
  assert.equal(planStages(undefined), undefined)
  assert.equal(
    planStages([
      { name: 'Resolve', kind: 'setup' },
      { name: 'Post', kind: 'output', shown: 'Findings' },
    ]),
    undefined,
  )
  assert.deepEqual(
    planStages([
      { name: 'Resolve', kind: 'setup' },
      { name: 'Plan', kind: 'stage', shown: 'Scenarios', slot: 'summary' },
      { name: 'Wave', kind: 'stage' },
      { name: 'Plan', kind: 'stage', shown: 'Plan again' },
    ]),
    [{ name: 'Plan', shown: 'Scenarios', slot: 'summary' }, { name: 'Wave' }],
  )
})

test('a stages file whose runs or expect are out of shape is refused; a stage known starts again at the cap', async (t) => {
  const dir = await live(t)
  const file = path.join(dir, 'process', 'stages.json')
  await mkdir(path.dirname(file), { recursive: true })
  for (const bad of [
    { runs: 1 },
    { runs: 2.5 },
    { expect: -1 },
    { expect: 1000 },
    { expect: 1.5 },
  ]) {
    await writeFile(
      file,
      JSON.stringify({ stages: [{ name: 'Wave', state: 'done', startedAt: 1, ...bad }] }),
    )
    assert.match(
      (await script('stage.mjs', ['--review', dir, 'start', 'Wave'])).stdout,
      /^STAGE_REFUSED process\/stages\.json is not a list of stages/,
      JSON.stringify(bad),
    )
  }
  await writeFile(
    file,
    JSON.stringify({
      stages: Array.from({ length: 80 }, (_, i) => ({
        name: `Stage ${i}`,
        state: 'done',
        startedAt: i,
      })),
    }),
  )
  assert.match(
    (await script('stage.mjs', ['--review', dir, 'start', 'One more'])).stdout,
    /^STAGE_REFUSED 80 stages at most/,
  )
  for (const expect of ['0', '999'])
    assert.equal(
      (
        await script('stage.mjs', [
          '--review',
          dir,
          'start',
          'Stage 0',
          '--expect',
          expect,
        ])
      ).stdout,
      'STAGE_STARTED Stage 0\n',
    )
  const { stages } = JSON.parse(await readFile(file, 'utf8'))
  assert.deepEqual([stages[0].runs, stages[0].expect], [3, 999])
})

test("wait.mjs on a stage run again keeps an agent whose run file says no start: it cannot tell it is an earlier run's", async (t) => {
  const dir = await live(t)
  await script('stage.mjs', ['--review', dir, 'start', 'Review'])
  await script('stage.mjs', ['--review', dir, 'start', 'Review'])
  await mkdir(path.join(dir, 'reviewers'), { recursive: true })
  await writeFile(
    path.join(dir, 'reviewers', 'px-1.jsonl'),
    `${JSON.stringify({ kind: 'start', label: 'general-purpose: x', state: 'done', agent: 'agent-a', stage: 'Review' })}\n`,
  )
  assert.equal(
    (await script('wait.mjs', ['--review', dir, 'Review', '--timeout-ms', '0'])).stdout,
    'STILL_RUNNING 1 px-1\n',
  )
})

test('a finding added says nothing of who verified it: add.mjs drops verifiedBy, and adding it again agrees', async (t) => {
  const dir = await live(t)
  const [finding] = (await fixture('ours')).findings
  const found = { ...finding, id: 'process-1', verifiedBy: 'Seams · checker' }
  assert.equal(
    (
      await script(
        'add.mjs',
        ['--review', dir, '--lens', 'process'],
        JSON.stringify(found),
      )
    ).stdout,
    'ADDED process-1\n',
  )
  const landed = JSON.parse(await readFile(findingPath(dir, 'process-1'), 'utf8'))
  assert.equal(landed.verifiedBy, undefined)
  await script('verify.mjs', ['process-1', '--review', dir, '--by', 'Seams · checker'])
  // The runner run again after Pause now adds it again: the same finding, not another.
  const again = await script(
    'add.mjs',
    ['--review', dir, '--lens', 'process'],
    JSON.stringify(found),
  )
  assert.equal(again.code, 0, again.stdout)
})

test("a child's description is what its Agent call said, its type left out, on one line", async (t) => {
  const dir = await live(t)
  await mkdir(path.join(dir, 'reviewers'), { recursive: true })
  const starts = /** @type {const} */ ([
    ['px-1', { type: 'general-purpose', label: 'general-purpose: scenario 1' }],
    ['px-2', { label: 'general-purpose: no type said' }],
    ['px-3', { type: 'code-reviewer', label: 'code-reviewer: line one\nline two' }],
    ['px-4', { type: 'code-reviewer', label: 'code-reviewer: ' }],
    ['px-5', { type: 'x', label: `x: ${'a'.repeat(200)}` }],
  ])
  for (const [name, start] of starts)
    await writeFile(
      path.join(dir, 'reviewers', `${name}.jsonl`),
      `${JSON.stringify({ at: 1, kind: 'start', state: 'done', agent: `agent-${name}`, ...start })}\n`,
    )
  assert.deepEqual(
    (await readChildren(dir)).map((one) => [one.name, one.description]),
    [
      ['px-1', 'scenario 1'],
      ['px-2', 'general-purpose: no type said'],
      ['px-3', 'line one line two'],
      ['px-4', undefined],
      ['px-5', undefined],
    ],
  )
})
