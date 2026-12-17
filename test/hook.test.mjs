// scripts/hook.mjs, run as Claude Code runs a finding's agent's hooks: the
// event as JSON on stdin, a deny as JSON on stdout.
import assert from 'node:assert/strict'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { before, test } from 'node:test'
import {
  createStore,
  historyPath,
  progressPath,
} from '../skills/tranchant/scripts/lib/store.mjs'
import { SCRIPTS, importReview, run, tempDir } from './helpers.mjs'

/** @type {string} */
let stateDir

before(async (t) => {
  stateDir = await tempDir(t)
})

const HOOK = path.join(SCRIPTS, 'hook.mjs')
let ids = 0
let reviews = 0

/**
 * A review with its first `count` findings queued for a fix; `lockRoot`: the
 * repository the project is in.
 * @param {import('node:test').TestContext} t
 * @param {number} [count]
 * @param {{ lockRoot?: string }} [options]
 */
async function world(t, count = 1, { lockRoot } = {}) {
  const { dir, project } = await importReview(t, 'ours', stateDir, {
    id: `review-${++reviews}`,
    ...(lockRoot ? { project: path.join(lockRoot, `web${reviews}`) } : {}),
  })
  const root = lockRoot ? path.join(lockRoot, `web${reviews}`) : project
  const store = createStore(dir)
  /** @type {string[]} */
  const queued = []
  for (let i = 0; i < count; i++) {
    const id = `f-0${i + 1}`
    await store.decide(id, { action: 'fix' })
    queued.push(id)
  }
  const id = (/** @type {number} */ index) => queued[index]
  /**
   * Runs the hook of finding `index`'s agent.
   * @param {number} index
   * @param {string} mode
   * @param {Record<string, unknown> | string} [event] A string as is.
   */
  const hook = async (index, mode, event = {}) => {
    const ran = await run(
      process.execPath,
      [
        HOOK,
        mode,
        '--finding',
        id(index),
        '--review',
        dir,
        '--project',
        root,
        ...(lockRoot ? ['--lock-root', lockRoot] : []),
      ],
      {
        input:
          typeof event === 'string'
            ? event
            : JSON.stringify({ agent_id: `a${index + 1}`, ...event }),
        env: {
          TRANCHANT_STATE_DIR: stateDir,
          TRANCHANT_LOCK_WAIT_MS: '300',
          // The machine's settings would name a model for the Started step.
          XDG_CONFIG_HOME: stateDir,
        },
      },
    )
    assert.equal(ran.code, 0, ran.stderr)
    return ran.stdout
      ? JSON.parse(ran.stdout).hookSpecificOutput.permissionDecisionReason
      : undefined
  }
  /**
   * A tool's two hooks, `between` run between them; the deny when pre refuses it.
   * @param {number} index
   * @param {string} name
   * @param {Record<string, unknown>} input
   * @param {{ between?: () => Promise<unknown>, error?: string }} [options]
   */
  const tool = async (index, name, input, { between, error } = {}) => {
    const event = { tool_name: name, tool_input: input, tool_use_id: `t${++ids}` }
    const deny = await hook(index, 'pre', event)
    if (deny) return deny
    await between?.()
    await hook(index, 'post', error ? { ...event, error } : event)
    return undefined
  }
  const claim = (index) =>
    tool(
      index,
      'Bash',
      { command: `node ${SCRIPTS}claim.mjs ${id(index)} --review ${dir}` },
      {
        between: () =>
          store.claim(id(index), { agent: `a${index + 1}`, model: 'claude-opus-5-5' }),
      },
    )
  const progress = async (index) =>
    (await readFile(progressPath(dir, id(index)), 'utf8').catch(() => ''))
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line))
  /** Moves the finding as the reviewer would, in the file. */
  const setState = async (index, state) => {
    const file = path.join(dir, 'decisions.json')
    const decisions = JSON.parse(await readFile(file, 'utf8'))
    decisions.findings[id(index)].state = state
    await writeFile(file, JSON.stringify(decisions))
  }
  return { dir, root, store, hook, tool, claim, progress, setState, id }
}

const edit = (file) => ({ file_path: file, old_string: 'a', new_string: 'b' })

test("records a claimed run's steps, and ends the run on done", async (t) => {
  const w = await world(t, 2)
  await w.tool(0, 'Read', { file_path: path.join(w.root, 'package.json') })
  await w.claim(0)
  await w.tool(0, 'Edit', edit(path.join(w.root, 'src/App.tsx')))
  const steps = await w.progress(0)
  // Nothing before the claim: no run yet. The Started step names the model.
  assert.deepEqual(
    steps.map((step) => ({
      kind: step.kind,
      label: step.label,
      state: step.state,
      run: step.run,
      agent: step.agent,
    })),
    [
      { kind: 'start', label: 'Started', state: 'done', run: 'r1', agent: 'a1' },
      { kind: 'edit', label: 'src/App.tsx', state: 'running', run: 'r1', agent: 'a1' },
      { kind: 'edit', label: 'src/App.tsx', state: 'done', run: 'r1', agent: 'a1' },
    ],
  )
  assert.equal(steps[0].model, 'claude-opus-5-5')
  assert.equal(steps[1].file, 'src/App.tsx')

  await w.tool(
    0,
    'Bash',
    { command: `node ${SCRIPTS}done.mjs ${w.id(0)} --review . "Done."` },
    { between: () => w.store.done(w.id(0), 'Done.') },
  )
  assert.deepEqual(await w.progress(0), [])
  // The whole run is in the history: its three steps, the done.mjs call as
  // it started, and that call done, last.
  const history = (await readFile(historyPath(w.dir, w.id(0)), 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  assert.deepEqual(
    history.map((step) => [step.kind, step.state, step.run]),
    [
      ['start', 'done', 'r1'],
      ['edit', 'running', 'r1'],
      ['edit', 'done', 'r1'],
      ['bash', 'running', 'r1'],
      ['bash', 'done', undefined],
    ],
  )
  // Its locks went with the run.
  await w.claim(1)
  assert.equal(await w.tool(1, 'Edit', edit(path.join(w.root, 'src/App.tsx'))), undefined)
})

test('a write records its path from the project; outside the repository, its label is a name', async (t) => {
  const w = await world(t, 1)
  await w.claim(0)
  await w.tool(0, 'Write', { file_path: '/tmp/elsewhere/App.tsx', content: 'x' })
  const outside = (await w.progress(0)).at(-1)
  assert.equal(outside?.label, 'App.tsx')
  assert.equal(outside?.file, path.relative(w.root, '/tmp/elsewhere/App.tsx'))
  assert.match(outside?.file ?? '', /^\.\.\//)
})

test("refuses a file another finding's agent holds, after the wait", async (t) => {
  const w = await world(t, 2)
  await w.claim(0)
  await w.claim(1)
  assert.equal(
    await w.tool(1, 'Edit', edit(path.join(w.root, 'src/Other.tsx'))),
    undefined,
  )
  assert.equal(await w.tool(0, 'Edit', edit(path.join(w.root, 'src/App.tsx'))), undefined)

  const deny = await w.tool(1, 'Edit', edit(path.join(w.root, 'src/App.tsx')))
  assert.match(
    deny ?? '',
    new RegExp(`src/App\\.tsx is being changed by the agent of finding ${w.id(0)}`),
  )
  assert.match(deny ?? '', /Your 1 lock\(s\) were released/)
  assert.equal((await w.progress(1)).at(-1).state, 'failed')
  // The second agent let src/Other.tsx go: the first takes it at once.
  assert.equal(
    await w.tool(0, 'Edit', edit(path.join(w.root, 'src/Other.tsx'))),
    undefined,
  )
})

test('an agent that stops holds nothing; one whose finding was stopped neither', async (t) => {
  const w = await world(t, 3)
  for (const index of [0, 1, 2]) await w.claim(index)
  await w.tool(0, 'Edit', edit(path.join(w.root, 'src/App.tsx')))
  await w.hook(0, 'stop', { hook_event_name: 'Stop' })
  assert.equal(await w.tool(1, 'Edit', edit(path.join(w.root, 'src/App.tsx'))), undefined)
  // The reviewer stopped finding 2: its agent's lock is stale.
  await w.setState(1, 'stopped')
  assert.equal(await w.tool(2, 'Edit', edit(path.join(w.root, 'src/App.tsx'))), undefined)
})

test('a finding its agent left working when its turn ended fails', async (t) => {
  const w = await world(t, 3)
  await w.claim(0)
  await w.claim(1)
  await w.store.done(w.id(1), 'Done.')
  await w.store.claim(w.id(2), { agent: 'a3' })
  await w.tool(0, 'Edit', edit(path.join(w.root, 'src/App.tsx')))
  const ended = (index, agent = 'a1') =>
    run(
      process.execPath,
      [
        HOOK,
        'ended',
        '--finding',
        w.id(index),
        '--review',
        w.dir,
        '--project',
        w.root,
        '--agent',
        agent,
      ],
      { input: '', env: { TRANCHANT_STATE_DIR: stateDir } },
    )
  assert.equal((await ended(0)).stdout.trim(), `AGENT_ENDED ${w.id(0)}`)
  // A fixed finding, or one failed already, stays as it is.
  assert.equal((await ended(1)).stdout, '')
  assert.equal((await ended(0)).stdout, '')
  // Another agent's end leaves a run it did not claim.
  assert.equal((await ended(2, 'a1')).stdout, '')
  const { findings } = await w.store.readDecisions()
  assert.equal(findings[w.id(2)].state, 'working')
  assert.equal(findings[w.id(0)].state, 'failed')
  assert.equal(findings[w.id(0)].reason, 'the agent ended without done.mjs or ask.mjs')
  assert.equal(findings[w.id(0)].runs[0].outcome, 'failed')
  assert.equal(findings[w.id(1)].state, 'fixed')
  // Its lock went with it.
  assert.equal(await w.tool(2, 'Edit', edit(path.join(w.root, 'src/App.tsx'))), undefined)
})

test('tells an agent whose finding the reviewer stopped or dropped to stop', async (t) => {
  const w = await world(t)
  await w.claim(0)
  for (const state of ['stopped', 'dropped', 'fixed']) {
    await w.setState(0, state)
    assert.match(
      (await w.tool(0, 'Edit', edit(path.join(w.root, 'src/App.tsx')))) ?? '',
      /reply "CANCELLED"/,
      state,
    )
  }
})

test("the Started step takes the settings' model when claim.mjs recorded none", async (t) => {
  const w = await world(t)
  const file = path.join(stateDir, 'tranchant', 'settings.json')
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify({ version: 1, fixModel: 'claude-haiku-5-5' }))
  try {
    await w.tool(
      0,
      'Bash',
      { command: `node ${SCRIPTS}claim.mjs ${w.id(0)} --review ${w.dir}` },
      { between: () => w.store.claim(w.id(0), { agent: 'a1' }) },
    )
    assert.equal((await w.progress(0))[0].model, 'claude-haiku-5-5')
  } finally {
    await rm(file, { force: true })
  }
})

test("refuses to write the person's settings file, by any tool", async (t) => {
  const w = await world(t)
  await w.claim(0)
  const file = path.join(stateDir, 'tranchant', 'settings.json')
  /** @type {[string, Record<string, unknown>][]} */
  const attempts = [
    ['Write', { file_path: file, content: '{}' }],
    ['Edit', edit(file)],
    ['Bash', { command: `cat > ${file} <<'EOF'\n{}\nEOF` }],
  ]
  for (const [tool, input] of attempts) {
    assert.match(
      (await w.tool(0, tool, input)) ?? '',
      /settings file|Edit or Write tool/,
      tool,
    )
  }
})

test('refuses a Bash command that writes files, which no lock covers', async (t) => {
  const w = await world(t)
  await w.claim(0)
  const writes = [
    `python3 - <<'EOF'\np='src/a.ts'\nopen(p, 'w').write('x')\nEOF`,
    `node -e "require('fs').writeFileSync('src/a.ts', 'x')"`,
    `sed -i '' 's/a/b/' src/a.ts`,
    `perl -pi -e 's/a/b/' src/a.ts`,
    `cat > src/a.ts <<'EOF'\nx\nEOF`,
    `echo x | tee src/a.ts`,
  ]
  for (const command of writes) {
    assert.match(
      (await w.tool(0, 'Bash', { command })) ?? '',
      /Edit or Write tool/,
      command,
    )
  }
  assert.equal((await w.progress(0)).at(-1).state, 'failed')
  for (const command of ['pnpm exec vitest run src/people', `sed -n '1,20p' src/a.ts`]) {
    assert.equal(await w.tool(0, 'Bash', { command }), undefined, command)
  }
  // Its summary passes, whatever it quotes.
  const summary = `node ${SCRIPTS}done.mjs ${w.id(0)} --review ${w.dir} <<'EOF'\nNo more open(p, 'w').\nEOF`
  assert.equal(
    await w.hook(0, 'pre', { tool_name: 'Bash', tool_input: { command: summary } }),
    undefined,
  )
})

test('sends AskUserQuestion to the page', async (t) => {
  const w = await world(t)
  await w.claim(0)
  const deny = await w.tool(0, 'AskUserQuestion', { questions: [] })
  // The review folder quoted: a path may hold a space.
  assert.ok(
    deny?.includes(
      `node ${JSON.stringify(path.join(SCRIPTS, 'ask.mjs'))} ${w.id(0)} --review ${JSON.stringify(w.dir)} "<question>"`,
    ),
    deny,
  )
  // Not a step the reviewer sees.
  assert.deepEqual(
    (await w.progress(0)).map((step) => step.kind),
    ['start'],
  )
})

test('locks files across the git repository, outside the project too', async (t) => {
  const repo = await tempDir(t)
  const w = await world(t, 2, { lockRoot: repo })
  await w.claim(0)
  await w.claim(1)
  const shared = path.join(repo, 'scanner/x.py')
  assert.equal(await w.tool(0, 'Edit', edit(shared)), undefined)
  assert.equal((await w.progress(0)).at(-1).label, '../scanner/x.py')
  assert.match(
    (await w.tool(1, 'Edit', edit(shared))) ?? '',
    /scanner\/x\.py is being changed/,
  )
})

test('keeps a lock another review of the repository holds while its finding is at work', async (t) => {
  const repo = await tempDir(t)
  const web = await world(t, 1, { lockRoot: repo })
  const admin = await world(t, 1, { lockRoot: repo })
  await web.claim(0)
  await admin.claim(0)
  const shared = path.join(repo, 'packages/ui/Button.tsx')
  assert.equal(await web.tool(0, 'Edit', edit(shared)), undefined)
  assert.match(
    (await admin.tool(0, 'Edit', edit(shared))) ?? '',
    /packages\/ui\/Button\.tsx is being changed/,
  )
  // Stale once the reviewer stopped it, in its own review's decisions.
  await web.setState(0, 'stopped')
  assert.equal(await admin.tool(0, 'Edit', edit(shared)), undefined)
})

test('a build holds the build lock until it ends, failed or not', async (t) => {
  const w = await world(t, 2)
  await w.claim(0)
  await w.claim(1)
  let during
  await w.tool(
    0,
    'Bash',
    { command: 'npm run build' },
    {
      between: async () => {
        during = await w.tool(1, 'Bash', { command: 'npx vite build' })
      },
      error: 'Exit code 1',
    },
  )
  assert.match(during ?? '', /@build is being changed/)
  assert.equal((await w.progress(0)).at(-1).detail, 'Exit code 1')
  assert.equal(await w.tool(1, 'Bash', { command: 'npx vite build' }), undefined)
})

test("records what the hooks module notes of the agent's words, in the run", async (t) => {
  const w = await world(t)
  await w.hook(0, 'note', '{"at":1,"kind":"note","label":"Before the claim"}')
  await w.claim(0)
  await w.hook(0, 'note', '{"at":2,"kind":"note","label":"Early return added."}')
  assert.deepEqual(
    (await w.progress(0)).map((step) => [step.kind, step.run]),
    [
      ['start', 'r1'],
      ['note', 'r1'],
    ],
  )
})

test('never stands in the way of the tool when it cannot read its input', async (t) => {
  const w = await world(t)
  assert.equal(await w.hook(0, 'pre', 'not json'), undefined)
})

/** A figure of `n` tokens of each count. */
const figure = (/** @type {number} */ n) => ({
  models: [
    { model: 'claude-opus-5-5', input: n, output: n, cacheRead: n, cacheWrite: n },
  ],
})

/**
 * hook.mjs `mode` for finding `id`, its agent `agent`, with `args` after.
 * @param {{ dir: string, root: string }} w
 * @param {string} mode
 * @param {string} id
 * @param {string} agent
 * @param {string[]} [args]
 * @param {string} [input]
 */
const hookOf = (w, mode, id, agent, args = [], input = '') =>
  run(
    process.execPath,
    [
      HOOK,
      mode,
      '--finding',
      id,
      '--review',
      w.dir,
      '--project',
      w.root,
      '--agent',
      agent,
      ...args,
    ],
    { input, env: { TRANCHANT_STATE_DIR: stateDir } },
  )

test("the claim's Bash call stamps its agent on the run it opened", async (t) => {
  const w = await world(t)
  // worker.md claims with no --agent: the hook knows it from the tool's event.
  await w.tool(
    0,
    'Bash',
    { command: `node ${SCRIPTS}claim.mjs ${w.id(0)} --review ${w.dir}` },
    { between: () => w.store.claim(w.id(0)) },
  )
  const run1 = (await w.store.readDecisions()).findings[w.id(0)]?.runs[0]
  assert.equal(run1?.agent, 'a1')
  // A run that names its agent keeps it.
  assert.equal(await w.store.stamp(w.id(0), 'a9'), false)
})

test('ended --usage puts the figure on the run its agent claimed, ended or not; with none, unclaimed', async (t) => {
  const w = await world(t, 3)
  await w.claim(0)
  await w.store.done(w.id(0), 'Done.')
  await hookOf(w, 'live', w.id(0), 'a1', [], JSON.stringify(figure(1)))
  assert.equal(
    JSON.parse(await readFile(path.join(w.dir, 'usage.json'), 'utf8')).live.length,
    1,
  )
  const ended = await hookOf(w, 'ended', w.id(0), 'a1', [
    '--usage',
    JSON.stringify(figure(7)),
  ])
  assert.equal(ended.code, 0, ended.stderr)
  const { findings } = await w.store.readDecisions()
  assert.deepEqual(findings[w.id(0)]?.runs[0]?.usage, figure(7))
  assert.equal(findings[w.id(0)]?.state, 'fixed')
  // Its live figure went with its end.
  const usage = JSON.parse(await readFile(path.join(w.dir, 'usage.json'), 'utf8'))
  assert.deepEqual(usage.live, [])

  // Ended before its claim: no run, so unclaimed, by finding.
  await hookOf(w, 'ended', w.id(1), 'a2', ['--usage', JSON.stringify(figure(3))])
  const after = JSON.parse(await readFile(path.join(w.dir, 'usage.json'), 'utf8'))
  assert.deepEqual(after.unclaimed, [{ finding: w.id(1), agent: 'a2', usage: figure(3) }])
})

test('ended --usage, unsound or not JSON: the finding still fails, and the agent goes unreported', async (t) => {
  const w = await world(t, 2)
  await w.claim(0)
  await w.claim(1)
  for (const [index, given] of /** @type {const} */ ([
    [0, '{"models": [{"model": "x", "input": -1}]}'],
    [1, '{not json'],
  ])) {
    const ended = await hookOf(w, 'ended', w.id(index), `a${index + 1}`, [
      '--usage',
      given,
    ])
    assert.equal(ended.code, 0, ended.stderr)
    assert.equal(ended.stdout.trim(), `AGENT_ENDED ${w.id(index)}`)
  }
  const { findings } = await w.store.readDecisions()
  for (const index of [0, 1]) {
    assert.equal(findings[w.id(index)]?.state, 'failed')
    assert.equal(findings[w.id(index)]?.runs[0]?.usage, undefined)
  }
})

test("a review agent's live figure goes once its end step is written", async (t) => {
  const w = await world(t)
  const reviewer = (/** @type {string} */ mode, /** @type {string} */ input) =>
    run(
      process.execPath,
      [
        HOOK,
        mode,
        '--reviewer',
        'rv-bugs',
        '--review',
        w.dir,
        '--project',
        w.root,
        '--agent',
        'r1',
      ],
      { input, env: { TRANCHANT_STATE_DIR: stateDir } },
    )
  await reviewer('live', JSON.stringify(figure(2)))
  // Unsound: nothing written over it.
  await reviewer('live', '{"models": "all"}')
  const file = path.join(w.dir, 'usage.json')
  assert.deepEqual(
    JSON.parse(await readFile(file, 'utf8')).live.map((one) => [
      one.key,
      one.agent,
      one.usage,
    ]),
    [['rv-bugs', 'r1', figure(2)]],
  )
  const end = {
    at: Date.now(),
    kind: 'end',
    label: 'Ended',
    state: 'done',
    usage: figure(4),
  }
  assert.equal((await reviewer('note', JSON.stringify(end))).code, 0)
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).live, [])
  const steps = (await readFile(path.join(w.dir, 'reviewers', 'rv-bugs.jsonl'), 'utf8'))
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
  assert.deepEqual(steps.at(-1)?.usage, figure(4))
})

/**
 * A review agent's pre hook on Bash `command`: its deny, or undefined.
 * @param {string} dir
 * @param {string} project
 * @param {Record<string, string>} [env]
 */
const reviewerPre =
  (dir, project, env = {}) =>
  async (/** @type {string} */ command, /** @type {string} */ name = 'rv-bugs') => {
    const ran = await run(
      process.execPath,
      [HOOK, 'pre', '--reviewer', name, '--review', dir, '--project', project],
      {
        input: JSON.stringify({
          agent_id: 'r1',
          tool_name: 'Bash',
          tool_input: { command },
          tool_use_id: `t${++ids}`,
        }),
        env: { TRANCHANT_STATE_DIR: stateDir, ...env },
      },
    )
    assert.equal(ran.code, 0, ran.stderr)
    return ran.stdout
      ? JSON.parse(ran.stdout).hookSpecificOutput.permissionDecisionReason
      : undefined
  }

test("a review agent reads with cd, sed -n, git branch's lists and assignments", async (t) => {
  const { dir, project } = await importReview(t, 'ours', stateDir, {
    id: `review-${++reviews}`,
  })
  const pre = reviewerPre(dir, project)
  for (const command of [
    `cd ${project} && git log -3`,
    `cd ${project}; sed -n '1,20p' src/a.ts && sed -n 5p a.ts b.ts`,
    `sed -nE -e '10p' -e '$p' a.ts`,
    `sed -n -r -e 1,5p a.ts`,
    `sed -ne '1,5p;9p' a.ts`,
    `sed -n '1,5p;9p' a.ts`,
    `sed --quiet '3,$p' a.ts`,
    `sed --silent --expression 2p --expression=4,6p a.ts`,
    'git branch',
    'git branch -a -vv',
    'git branch --show-current',
    `git -C ${project} branch --contains HEAD --merged main`,
    'git branch --contains=HEAD --no-merged=main --points-at HEAD --no-contains main',
    "git branch --list 'feat/*'",
    "git branch -l 'feat/*'",
    "git branch -r --format='%(refname:short)' --sort=-committerdate",
    'git branch --sort -committerdate --abbrev=8 --color=never --omit-empty',
    `R=${project}; cat $R/a.md && grep -rn total "\${R}/src"`,
    'A=1 && B=2; echo $A $B',
    'A=x\ncat $A.md',
    'grep -n "total$" src/a.ts && grep -n total$ src/a.ts',
    'ls src/*.ts && grep -rn x ./*',
    'git diff HEAD~1 -- *.md',
    "git log 'HEAD@{1}..HEAD'",
    `cd /tmp && node ${SCRIPTS}add.mjs --review ${dir} --lens bugs <<'F'\n{}\nF`,
  ])
    assert.equal(await pre(command), undefined, command)
})

test('a review agent refuses what those forms would hide', async (t) => {
  const { dir, project } = await importReview(t, 'ours', stateDir, {
    id: `review-${++reviews}`,
  })
  const pre = reviewerPre(dir, project, { TRANCHANT_EXPORTED: 'y' })
  for (const [command, why] of /** @type {[string, RegExp][]} */ ([
    [`sed -i 's/a/b/' a.ts`, /sed prints lines only/],
    [`sed -n -i '1p' a.ts`, /sed prints lines only/],
    [`sed -ni '1p' a.ts`, /sed prints lines only/],
    [`sed -n '1w out.ts' a.ts`, /sed prints lines only/],
    [`sed -n 'w out.ts' a.ts`, /sed prints lines only/],
    [`sed -n '1p;w out.ts' a.ts`, /sed prints lines only/],
    [`sed -n '1p\nw out.ts' a.ts`, /sed prints lines only/],
    [`sed -n '1e rm -rf src' a.ts`, /sed prints lines only/],
    [`sed -n 's/a/b/w out.ts' a.ts`, /sed prints lines only/],
    [`sed '1,5p' a.ts`, /sed prints lines only/],
    [`sed -n -f script.sed a.ts`, /sed prints lines only/],
    [`sed -n --expression='1w out' a.ts`, /sed prints lines only/],
    ['sed -n --expression', /sed prints lines only/],
    ['sed -n --in-place 1p a.ts', /sed prints lines only/],
    ['git branch -D x', /-D is not a listing option/],
    ['git branch -d x', /-d is not a listing option/],
    ['git branch -m a b', /-m is not a listing option/],
    ['git branch -c a b', /-c is not a listing option/],
    ['git branch -f x HEAD', /-f is not a listing option/],
    ['git branch --set-upstream-to=origin/x', /--set-upstream-to=origin\/x is not/],
    ['git branch -u origin/x', /-u is not a listing option/],
    ['git branch --delete x', /--delete is not a listing option/],
    ['git branch --edit-description', /--edit-description is not/],
    ['git branch x', /a name creates a branch/],
    ['git branch --contains HEAD x', /a name creates a branch/],
    [`git -C ${project} branch x`, /a name creates a branch/],
    ['git branch --format --list x', /a name creates a branch/],
    ['git branch --sort -l x', /a name creates a branch/],
    ['git branch --sort', /--sort takes a value/],
    ['X=$(rm -rf src)', /a substitution/],
    ['X=a b', /an assignment before a command/],
    ['X=1 cat a.ts', /an assignment before a command/],
    [`X='a b'; cat $X`, /takes a literal value/],
    [`X='$HOME'; cat $X`, /takes a literal value/],
    ['X=$HOME; cat $X', /an expansion the hook cannot read/],
    ['A=(-i.bak); sed -n -e 1p $A f.txt', /an unquoted \(/],
    ['X=~/a; cat $X', /takes a literal value/],
    ['_=README.md; echo -i.bak; sed -n -e 1p $_ f.txt', /upper case/],
    ['path=/tmp; cat a.ts', /upper case/],
    ['PATH=/tmp; cat a.ts', /read by the shell/],
    ['IFS=_; X=--output_file; git diff $X', /read by the shell/],
    ['GIT_PAGER=sh; git log', /read by the shell/],
    ['RANDOM=--list; git branch $RANDOM', /read by the shell/],
    ['OPTIND=1; cat a.ts', /read by the shell/],
    ['TRANCHANT_EXPORTED=1; cat a.ts', /read by the shell/],
    ['X=--output=o; git diff $X', /a git option that writes/],
    ['X=rm; $X -rf src', /rm is not a reading command/],
    ['cat a.ts | X=cat; $X b', /an assignment runs alone/],
    ['git log && X=cat; $X b', /an assignment runs alone/],
    ['X=cat & $X b', /an assignment runs alone/],
    ['X=cat | cat a.ts', /an assignment runs alone/],
    ['A=x-i.bak; sed -n -e 1p $A[2,6] f.txt', /an expansion the hook cannot read/],
    ['A=a/b; cat $A:t', /an expansion the hook cannot read/],
    ['echo -i.bak; sed -n -e 1p $_ f.txt', /an expansion the hook cannot read/],
    ["sed -n -e 1p $'\\x2di' f.txt", /an expansion the hook cannot read/],
    ['git diff ${X:---output=o}', /an expansion the hook cannot read/],
    ['X=a; echo ${(e)X}', /an expansion the hook cannot read/],
    ['X=-opwn; sort $=X a.ts', /an expansion the hook cannot read/],
    ['sort $@ a.ts', /an expansion the hook cannot read/],
    ['cat $UNSET', /an expansion the hook cannot read/],
    ['sed -n -e 1p {-i.bak,f.txt}', /an unquoted \{/],
    ["git diff {'--output=o',HEAD}", /an unquoted \{/],
    ['sed -n -e 1p {"-i .bak",f}', /an unquoted \{/],
    ['cat =(touch pwn)', /an unquoted \(/],
    ["echo ./(e:'touch pwn':)", /an unquoted \(/],
    ['sed -n 1p *', /may expand to an option/],
    ['git diff --o* HEAD', /may expand to an option/],
    [`cd /tmp && node skills/tranchant/scripts/add.mjs --review ${dir}`, /absolute path/],
    [`cd /tmp && node ${SCRIPTS}add.mjs --review review --lens bugs`, /absolute path/],
  ])) {
    const deny = await pre(command)
    assert.match(deny ?? '', why, command)
    assert.match(deny ?? '', /cd <dir> and NAME=<value>/)
    assert.match(deny ?? '', /git branch to list/)
    assert.match(deny ?? '', /sed -n '<n>,<m>p'/)
  }
})

test("a verifier verifies its own finding alone; the runner, its process's, several at once", async (t) => {
  const { dir, project } = await importReview(t, 'ours', stateDir, {
    id: `review-${++reviews}`,
  })
  const pre = reviewerPre(dir, project)
  const verify = `node ${SCRIPTS}verify.mjs`
  const reply = `node ${SCRIPTS}reply.mjs`
  assert.equal(await pre(`${verify} f-01 --review ${dir}`, 'vf-f-01'), undefined)
  assert.equal(await pre(`${verify} --review ${dir} f-01`, 'vf-f-01'), undefined)
  for (const command of [
    `${verify} f-01 f-02 --review ${dir}`,
    `${verify} f-01 --review ${dir} f-02`,
    `${verify} f-01 --review ${dir} -- f-02`,
    `${verify} --pending --review ${dir}`,
  ])
    assert.match((await pre(command, 'vf-f-01')) ?? '', /on f-01 only/, command)
  assert.match(
    (await pre(`${reply} f-01 --review ${dir} -- f-02`, 'ds-f-01')) ?? '',
    /on f-01 only/,
  )
  assert.equal(
    await pre(
      `${verify} process-1 process-2 --review ${dir} --by "Verify · two"`,
      'pr-process',
    ),
    undefined,
  )
  assert.match(
    (await pre(`${verify} process-1 f-02 --review ${dir}`, 'pr-process')) ?? '',
    /its own findings only/,
  )
  const brief = `node ${SCRIPTS}brief.mjs --review ${dir} <<'B'\n# Brief\nB`
  assert.equal(await pre(brief, 'pr-process'), undefined)
  for (const name of ['rv-bugs', 'vf-f-01', 'ds-f-01', 'sm-summary'])
    assert.match((await pre(brief, name)) ?? '', /brief\.mjs/, name)
})
