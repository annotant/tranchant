// The groups of lenses: lib/groups.mjs keeps a project's in its settings
// folder, with its default group, and the global ones in one file every
// project offers; `/tranchant review --group <name>`
// (prepare.mjs) runs a group's lenses whatever their switches, the default
// group with no --group; lenses.mjs records the group and plans another one
// the page picks.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { SCRIPTS, run, tempDir } from './helpers.mjs'

// Read once, when lib/settings.mjs loads: set before the groups' module is imported.
const configDir = await mkdtemp(path.join(os.tmpdir(), 'tranchant-config-'))
const stateDir = await mkdtemp(path.join(os.tmpdir(), 'tranchant-state-'))
process.env.XDG_CONFIG_HOME = configDir
after(() =>
  Promise.all([
    rm(configDir, { recursive: true, force: true }),
    rm(stateDir, { recursive: true, force: true }),
  ]),
)
const {
  GROUPS_FILE,
  addProcessGroup,
  groupsFile,
  processesDir,
  forgetLens,
  moveLens,
  readGroups,
  removeGroup,
  saveGroup,
  setDefaultGroup,
  switchLenses,
  forgetRemoved,
} = await import('../skills/tranchant/scripts/lib/groups.mjs')
const { PROJECTS_DIR, projectSettingsDir } =
  await import('../skills/tranchant/scripts/lib/settings.mjs')
const { hashOf } = await import('../skills/tranchant/scripts/lib/project.mjs')

const PREPARE = path.join(SCRIPTS, 'prepare.mjs')
const OPEN = path.join(SCRIPTS, 'open.mjs')
const LENSES = path.join(SCRIPTS, 'lenses.mjs')

const env = () => ({
  TRANCHANT_STATE_DIR: stateDir,
  TRANCHANT_GLAB: path.join(stateDir, 'no-glab'),
  XDG_CONFIG_HOME: configDir,
})

/** A repository with `main` and, checked out, `feature/cart` changing `src/cart.js`. @param {import('node:test').TestContext} t */
async function repository(t) {
  const dir = await tempDir(t, 'tranchant-repo-')
  const git = async (/** @type {string[]} */ ...args) => {
    const ran = await run('git', [
      '-C',
      dir,
      '-c',
      'commit.gpgsign=false',
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@t',
      ...args,
    ])
    assert.equal(ran.code, 0, ran.stderr)
  }
  await git('init', '-q', '-b', 'main')
  await mkdir(path.join(dir, 'src'))
  await writeFile(path.join(dir, 'src', 'cart.js'), 'export const total = () => 0\n')
  await git('add', '.')
  await git('commit', '-q', '-m', 'base')
  await git('switch', '-q', '-c', 'feature/cart')
  await writeFile(path.join(dir, 'src', 'cart.js'), 'export const total = () => 1\n')
  await git('commit', '-q', '-am', 'change')
  return dir
}

/** A recipe of three lenses, `js`, `api` and `all`, every one reading the change, and the settings naming it. @param {import('node:test').TestContext} t */
async function recipe(t, /** @type {object} */ more = {}) {
  const dir = await tempDir(t, 'tranchant-recipe-')
  for (const name of ['js', 'api', 'all'])
    await writeFile(path.join(dir, `${name}.md`), `The ${name} lens.\n`)
  const file = path.join(dir, 'recipe.json')
  await writeFile(
    file,
    JSON.stringify({
      version: 1,
      lenses: [
        { name: 'js', prompt: 'js.md', paths: ['src/**'] },
        { name: 'api', prompt: 'api.md', paths: ['src/**'] },
        { name: 'all', prompt: 'all.md' },
      ],
    }),
  )
  const settingsFile = path.join(configDir, 'tranchant', 'settings.json')
  await mkdir(path.dirname(settingsFile), { recursive: true })
  await writeFile(settingsFile, JSON.stringify({ version: 1, recipe: file, ...more }))
  t.after(() => rm(settingsFile, { force: true }))
  return file
}

/**
 * The project's groups file and the global one, written whole: the global
 * one with none unless `global` names some.
 * @param {string} project
 * @param {{ default?: string, groups: object[] }} groups
 * @param {object[]} [global]
 */
async function writeGroups(project, groups, global = []) {
  const file = groupsFile(project)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify({ version: 1, ...groups }))
  await writeFile(GROUPS_FILE, JSON.stringify({ version: 1, groups: global }))
}

/** Both groups files removed: no group anywhere. @param {string} project */
const noGroups = (project) =>
  Promise.all([
    rm(GROUPS_FILE, { force: true }),
    rm(groupsFile(project), { force: true }),
  ])

/** Whether `file` reads: read, not checked, the file being written next. @param {string} file */
const reads = (file) =>
  readFile(file).then(
    () => true,
    () => false,
  )

const member = (/** @type {string} */ name) => ({
  scope: /** @type {const} */ ('recipe'),
  name,
})

/** prepare.mjs in `cwd`: what it printed, and its plan when it wrote one. */
async function prepare(/** @type {string} */ cwd, /** @type {string[]} */ args = []) {
  const ran = await run(process.execPath, [PREPARE, ...args], { cwd, env: env() })
  const planLine = ran.stdout.split('\n').find((line) => line.startsWith('PLAN '))
  const inboxLine = ran.stdout.split('\n').find((line) => line.startsWith('INBOX '))
  return {
    ...ran,
    inbox: inboxLine?.slice('INBOX '.length),
    planFile: planLine?.slice('PLAN '.length),
    plan: planLine
      ? JSON.parse(await readFile(planLine.slice('PLAN '.length), 'utf8'))
      : undefined,
  }
}

const rows = (/** @type {any} */ progress) =>
  progress.lenses.map((/** @type {any} */ row) => [row.name, row.off ?? false])

const names = (/** @type {any} */ plan) =>
  plan.lenses.map((/** @type {any} */ lens) => lens.name)

const local = (/** @type {string} */ name) => ({
  scope: /** @type {const} */ ('local'),
  name,
})
const global = (/** @type {string} */ name) => ({
  scope: /** @type {const} */ ('global'),
  name,
})

test('a group is made where it is told, saved, renamed, made the default and deleted; its lenses one per name', async (t) => {
  const project = await realpath(await tempDir(t, 'tranchant-project-'))
  await noGroups(project)
  assert.deepEqual((await readGroups(project)).groups, { groups: [] })
  await assert.rejects(
    saveGroup(project, undefined, { name: 'nowhere', lenses: [member('js')] }),
    /scope: local/,
  )
  await saveGroup(project, undefined, {
    name: 'backend',
    scope: 'local',
    lenses: [member('js'), local('money')],
  })
  await assert.rejects(
    saveGroup(project, undefined, {
      name: 'backend',
      scope: 'local',
      lenses: [member('js')],
    }),
    /already named backend/,
  )
  // A global group: no lens of a project, and no name a group of this project has.
  await assert.rejects(
    saveGroup(project, undefined, {
      name: 'shared',
      scope: 'global',
      lenses: [member('js'), local('money')],
    }),
    /global and built-in lenses only, not money/,
  )
  await assert.rejects(
    saveGroup(project, undefined, {
      name: 'backend',
      scope: 'global',
      lenses: [member('js')],
    }),
    /a this project's group is already named backend/,
  )
  await saveGroup(project, undefined, {
    name: 'shared',
    scope: 'global',
    lenses: [member('js'), global('sql')],
  })
  await assert.rejects(
    saveGroup(project, undefined, {
      name: 'shared',
      scope: 'local',
      lenses: [member('js')],
    }),
    /a global group is already named shared/,
  )
  // A group keeps where it was made.
  await assert.rejects(
    saveGroup(project, 'shared', {
      name: 'shared',
      scope: 'local',
      lenses: [member('js')],
    }),
    /keeps where it was made/,
  )
  await assert.rejects(
    saveGroup(project, 'shared', { name: 'shared', lenses: [local('money')] }),
    /global and built-in lenses only/,
  )
  await assert.rejects(
    saveGroup(project, undefined, {
      name: 'twice',
      scope: 'local',
      lenses: [member('js'), local('js')],
    }),
    /one lens per name/,
  )
  await assert.rejects(
    saveGroup(project, undefined, { name: 'empty', scope: 'local', lenses: [] }),
    /at least one/,
  )
  await assert.rejects(
    saveGroup(project, undefined, {
      name: '../x',
      scope: 'local',
      lenses: [member('js')],
    }),
    /letters, digits/,
  )
  await setDefaultGroup(project, 'backend')
  await assert.rejects(setDefaultGroup(project, 'nope'), /no group nope/)
  // Renamed, it stays the default.
  await saveGroup(project, 'backend', { name: 'api', lenses: [member('api')] })
  let { groups } = await readGroups(project)
  assert.deepEqual(groups, {
    default: 'api',
    groups: [
      { name: 'api', scope: 'local', lenses: [member('api')] },
      { name: 'shared', scope: 'global', lenses: [member('js'), global('sql')] },
    ],
  })
  // Deleted, the default is every lens that is on again; its lenses stay where they are.
  await removeGroup(project, 'api')
  ;({ groups } = await readGroups(project))
  assert.deepEqual(groups.default, undefined)
  assert.deepEqual(
    groups.groups.map((group) => group.name),
    ['shared'],
  )
  await assert.rejects(removeGroup(project, 'api'), /no group api/)
  // A file it cannot read is never written over.
  await writeFile(groupsFile(project), '{ not json')
  assert.match((await readGroups(project)).problem ?? '', /is not JSON/)
  await assert.rejects(
    saveGroup(project, undefined, { name: 'a', scope: 'global', lenses: [member('js')] }),
    /the groups are not changed/,
  )
  assert.equal(await readFile(groupsFile(project), 'utf8'), '{ not json')
  // A global file holding a project's lens is not one this Tranchant reads.
  await writeGroups(project, { groups: [] }, [{ name: 'bad', lenses: [local('money')] }])
  assert.match(
    (await readGroups(project)).problem ?? '',
    /global and built-in lenses only/,
  )
})

test('a global lens removed leaves every group here, said until a review runs; renamed or moved, it stays in them', async (t) => {
  const project = await realpath(await tempDir(t, 'tranchant-project-'))
  const money = global('money')
  await writeGroups(
    project,
    {
      groups: [
        { name: 'A', lenses: [member('js'), money] },
        { name: 'C', lenses: [member('api')] },
      ],
    },
    [{ name: 'B', lenses: [money] }],
  )
  // Renamed: the same lens in A and B.
  const cents = global('cents')
  const js = global('js')
  assert.deepEqual(await moveLens(project, money, cents), ['A', 'B'])
  let { groups } = await readGroups(project)
  assert.deepEqual(groups.groups[0]?.lenses, [member('js'), cents])
  // Renamed to the name of another of the group's lenses: that one leaves it, recorded.
  await moveLens(project, cents, js)
  ;({ groups } = await readGroups(project))
  assert.deepEqual(groups.groups[0]?.lenses, [js])
  assert.deepEqual(groups.groups[0]?.removed, [member('js')])
  // Removed: out of every group it was in, the project's and the global ones.
  assert.deepEqual(await forgetLens(project, js), ['A', 'B'])
  ;({ groups } = await readGroups(project))
  assert.deepEqual(
    groups.groups.map((group) => [group.name, group.lenses.length]),
    [
      ['A', 0],
      ['C', 1],
      ['B', 0],
    ],
  )
  assert.deepEqual(groups.groups[0]?.removed, [member('js'), js])
  assert.deepEqual(groups.groups[2]?.removed, [js])
  // A review of A ran and said them: forgotten, those said only.
  await forgetRemoved(project, 'A', [member('js')])
  ;({ groups } = await readGroups(project))
  assert.deepEqual(groups.groups[0]?.removed, [js])
  await forgetRemoved(project, 'B', [js])
  ;({ groups } = await readGroups(project))
  assert.equal(groups.groups[2]?.removed, undefined)
  assert.deepEqual(await forgetLens(project, member('nope')), [])
  // Saving the switches of a review: off leaves, on joins in place of its name's.
  await switchLenses(project, 'C', [
    { member: member('js'), on: true },
    { member: local('api'), on: true },
  ])
  ;({ groups } = await readGroups(project))
  assert.deepEqual(groups.groups[1]?.lenses, [member('js'), local('api')])
  await assert.rejects(
    switchLenses(project, 'C', [
      { member: member('js'), on: false },
      { member: local('api'), on: false },
    ]),
    /no lens left/,
  )
  // A lens of this project turned on does not join a global group; the others' switches are saved.
  await switchLenses(project, 'B', [
    { member: local('api'), on: true },
    { member: member('all'), on: true },
  ])
  ;({ groups } = await readGroups(project))
  assert.deepEqual(groups.groups[2]?.lenses, [member('all')])
  await assert.rejects(switchLenses(project, 'gone', []), /no group gone any more/)
})

test('--group runs its lenses whatever their switches; two groups sharing a lens both run it', async (t) => {
  const dir = await repository(t)
  await recipe(t, { disabledLenses: ['api'] })
  await writeGroups(dir, {
    groups: [
      { name: 'backend', lenses: [member('js'), member('api')] },
      { name: 'frontend', lenses: [member('js'), member('all')] },
    ],
  })
  const backend = await prepare(dir, ['--group', 'backend'])
  assert.equal(backend.code, 0, backend.stdout + backend.stderr)
  assert.deepEqual(names(backend.plan), ['js', 'api'])
  assert.equal(backend.plan.group, 'backend')
  // Off in the settings, run by the group: said on its lens.
  assert.equal(backend.plan.lenses[1].offInSettings, true)
  const frontend = await prepare(dir, ['--group', 'frontend'])
  assert.equal(frontend.code, 0, frontend.stdout + frontend.stderr)
  assert.deepEqual(names(frontend.plan), ['js', 'all'])
  // No --group, no default: every lens that is on, as before.
  const switches = await prepare(dir)
  assert.equal(switches.code, 0, switches.stdout + switches.stderr)
  assert.deepEqual(names(switches.plan), ['js', 'all'])
  assert.equal(switches.plan.group, undefined)
  // The default group runs with no --group.
  await writeGroups(dir, {
    default: 'backend',
    groups: [{ name: 'backend', lenses: [member('api')] }],
  })
  const byDefault = await prepare(dir)
  assert.equal(byDefault.code, 0, byDefault.stdout + byDefault.stderr)
  assert.deepEqual(names(byDefault.plan), ['api'])
  assert.equal(byDefault.plan.group, 'backend')
  // --no-group: every lens that is on, the default left aside; never with --group.
  const noGroup = await prepare(dir, ['--no-group'])
  assert.equal(noGroup.code, 0, noGroup.stdout + noGroup.stderr)
  assert.deepEqual(names(noGroup.plan), ['js', 'all'])
  assert.equal(noGroup.plan.group, undefined)
  const contrary = await prepare(dir, ['--no-group', '--group', 'backend'])
  assert.equal(contrary.code, 2)
  assert.match(contrary.stdout, /REVIEW_REFUSED give --group or --no-group, not both/)
  // A group the project has not, or --group with --recipe: refused, saying why.
  const unknown = await prepare(dir, ['--group', 'nope'])
  assert.equal(unknown.code, 2)
  assert.match(unknown.stdout, /^REVIEW_REFUSED no group nope \(Settings.*: backend$/m)
  const both = await prepare(dir, ['--group', 'backend', '--recipe', 'x.json'])
  assert.equal(both.code, 2)
  assert.match(both.stdout, /REVIEW_REFUSED give --recipe or --group, not both/)
  // A groups file it cannot read: the default reads as none, said; --group is refused.
  await writeFile(GROUPS_FILE, '{ not json')
  const unread = await prepare(dir)
  assert.equal(unread.code, 0, unread.stdout + unread.stderr)
  assert.match(unread.stderr, /^groups: .*is not JSON/m)
  assert.deepEqual(names(unread.plan), ['js', 'all'])
  assert.equal((await prepare(dir, ['--group', 'backend'])).code, 2)
})

test("a group's reviews say the lenses removed until one runs, and those gone; the review records its group", async (t) => {
  const dir = await repository(t)
  await recipe(t)
  await writeGroups(dir, {
    groups: [
      {
        name: 'A',
        lenses: [member('js'), member('gone')],
        removed: [{ scope: /** @type {const} */ ('local'), name: 'money' }],
      },
    ],
  })
  const first = await prepare(dir, ['--group', 'A'])
  assert.equal(first.code, 0, first.stdout + first.stderr)
  assert.deepEqual(names(first.plan), ['js'])
  assert.deepEqual(first.plan.notes, [
    "lens money (this project's) was removed: group A runs without it",
    'lens gone (built-in) of group A is gone: not run',
  ])
  assert.match(first.stderr, /^group: lens money \(this project's\) was removed/m)
  // No review of A ran yet: said again.
  const second = await prepare(dir, ['--group', 'A'])
  assert.deepEqual(second.plan.notes, first.plan.notes)
  // Built, the review records the group it ran, and lenses.json names it.
  const opened = await run(process.execPath, [OPEN, String(second.inbox), '--verify'], {
    env: env(),
  })
  const review = opened.stdout.trim().replace(/^REVIEW /, '')
  const ran = await run(
    process.execPath,
    [LENSES, '--review', review, '--plan', String(second.planFile)],
    { env: env() },
  )
  assert.equal(ran.code, 0, ran.stdout + ran.stderr)
  const envelope = JSON.parse(await readFile(path.join(review, 'review.json'), 'utf8'))
  assert.equal(envelope.status, 'reviewing')
  assert.equal(envelope.group, 'A')
  const progress = JSON.parse(await readFile(path.join(review, 'lenses.json'), 'utf8'))
  assert.equal(progress.group, 'A')
  assert.deepEqual(progress.notes, second.plan.notes)
  // That review ran: the removed lens said, forgotten; the lens gone still said.
  const third = await prepare(dir, ['--group', 'A'])
  assert.deepEqual(third.plan.notes, ['lens gone (built-in) of group A is gone: not run'])
})

test('an emptied group refuses its review with why; a group runs the lens it names, not another of its name', async (t) => {
  const dir = await repository(t)
  await recipe(t)
  // A lens of the project named js, off, beside the recipe's js.
  const project = await realpath(dir)
  const own = path.join(projectSettingsDir(project), 'lenses', 'js')
  await mkdir(own, { recursive: true })
  await writeFile(path.join(own, 'lens.md'), 'Project JS.\n')
  await writeFile(
    path.join(own, 'lens.json'),
    JSON.stringify({
      version: 1,
      name: 'js',
      source: 'js.md',
      on: false,
      paths: ['src/**'],
      rules: '',
      cleaned: { at: '2026-11-18T09:12:00Z', sourceHash: 'x', removed: [], added: [] },
    }),
  )
  await writeGroups(dir, {
    groups: [
      { name: 'builtin', lenses: [member('js')] },
      { name: 'mine', lenses: [{ scope: 'local', name: 'js' }] },
      { name: 'empty', lenses: [], removed: [{ scope: 'local', name: 'money' }] },
    ],
  })
  const builtin = await prepare(dir, ['--group', 'builtin'])
  assert.equal(builtin.code, 0, builtin.stdout + builtin.stderr)
  assert.equal(builtin.plan.lenses[0].added, undefined)
  const mine = await prepare(dir, ['--group', 'mine'])
  assert.equal(mine.code, 0, mine.stdout + mine.stderr)
  assert.equal(mine.plan.lenses[0].added?.scope, 'local')
  assert.equal(mine.plan.lenses[0].offInSettings, true)
  const empty = await prepare(dir, ['--group', 'empty'])
  assert.equal(empty.code, 2)
  assert.match(
    empty.stdout,
    /REVIEW_REFUSED group empty has no lens that can run .*: lens money \(this project's\) was removed/,
  )
})

test('a review waiting to start plans the group the page picks, and every lens that is on again', async (t) => {
  const dir = await repository(t)
  await recipe(t)
  await writeGroups(dir, { groups: [{ name: 'A', lenses: [member('api')] }] })
  const waiting = await prepare(dir, ['--no-start'])
  assert.equal(waiting.code, 0, waiting.stdout + waiting.stderr)
  const opened = await run(process.execPath, [OPEN, String(waiting.inbox), '--verify'], {
    env: env(),
  })
  const review = opened.stdout.trim().replace(/^REVIEW /, '')
  const step = async (/** @type {string} */ mode, /** @type {object} */ choices) => {
    await writeFile(path.join(review, 'choices.json'), JSON.stringify(choices))
    const ran = await run(
      process.execPath,
      [LENSES, '--review', review, '--plan', String(waiting.planFile), mode],
      { env: env() },
    )
    assert.equal(ran.code, 0, ran.stdout + ran.stderr)
    return JSON.parse(await readFile(path.join(review, 'lenses.json'), 'utf8'))
  }
  const first = await step('--replan', { lenses: {}, remember: false })
  assert.equal(first.group, undefined)
  assert.equal(first.process, undefined)
  assert.deepEqual(rows(first), [
    ['js', false],
    ['api', false],
    ['all', false],
  ])
  // Group A picked: its lens alone, no other to turn on.
  const inA = await step('--replan', { lenses: {}, remember: false, group: 'A' })
  assert.equal(inA.group, 'A')
  assert.equal(inA.process, undefined)
  assert.deepEqual(rows(inA), [['api', false]])
  // A lens outside the group turned on by the page runs not.
  const mixed = await step('--replan', {
    lenses: { js: true },
    remember: false,
    group: 'A',
  })
  assert.deepEqual(rows(mixed), [['api', false]])
  // Back to lenses one by one: every lens comes back.
  const back = await step('--replan', { lenses: {}, remember: false, group: null })
  assert.equal(back.group, undefined)
  assert.deepEqual(rows(back), rows(first))
  // A group gone meanwhile: the last plan stands, said.
  const gone = await step('--replan', { lenses: {}, remember: false, group: 'B' })
  assert.match(gone.problem, /no group B/)
  // Started on A, the review records it.
  await step('--replan', { lenses: {}, remember: false, group: 'A' })
  await writeFile(
    path.join(review, 'choices.json'),
    JSON.stringify({ lenses: { js: true }, remember: false, group: 'A' }),
  )
  const ranA = await run(
    process.execPath,
    [LENSES, '--review', review, '--plan', String(waiting.planFile), '--start'],
    { env: env() },
  )
  assert.equal(ranA.code, 0, ranA.stdout + ranA.stderr)
  assert.doesNotMatch(ranA.stdout, /^LENS .*"name":"js"/m)
  const envelope = JSON.parse(await readFile(path.join(review, 'review.json'), 'utf8'))
  assert.equal(envelope.group, 'A')
  assert.deepEqual(
    envelope.lenses.map((/** @type {any} */ lens) => lens.name),
    ['api'],
  )
})

test('a waiting review of the default group starts on it when the page picked no group', async (t) => {
  const dir = await repository(t)
  await recipe(t)
  await writeGroups(dir, {
    default: 'A',
    groups: [{ name: 'A', lenses: [member('api')] }],
  })
  const waiting = await prepare(dir, ['--no-start'])
  assert.equal(waiting.code, 0, waiting.stdout + waiting.stderr)
  assert.equal(waiting.plan.group, 'A')
  const opened = await run(process.execPath, [OPEN, String(waiting.inbox), '--verify'], {
    env: env(),
  })
  const review = opened.stdout.trim().replace(/^REVIEW /, '')
  await writeFile(
    path.join(review, 'choices.json'),
    JSON.stringify({ lenses: {}, remember: false }),
  )
  const ran = await run(
    process.execPath,
    [LENSES, '--review', review, '--plan', String(waiting.planFile), '--start'],
    { env: env() },
  )
  assert.equal(ran.code, 0, ran.stdout + ran.stderr)
  const envelope = JSON.parse(await readFile(path.join(review, 'review.json'), 'utf8'))
  assert.equal(envelope.group, 'A')
  assert.deepEqual(
    envelope.lenses.map((/** @type {any} */ lens) => lens.name),
    ['api'],
  )
})

test('a global group is offered in every project, each keeping its own default; one of its name hides it', async (t) => {
  const one = await realpath(await tempDir(t, 'tranchant-project-'))
  const two = await realpath(await tempDir(t, 'tranchant-project-'))
  await Promise.all([noGroups(one), noGroups(two)])
  await saveGroup(one, undefined, {
    name: 'shared',
    scope: 'global',
    lenses: [member('js')],
  })
  assert.deepEqual((await readGroups(two)).groups, {
    groups: [{ name: 'shared', scope: 'global', lenses: [member('js')] }],
  })
  await setDefaultGroup(one, 'shared')
  await setDefaultGroup(two, 'shared')
  assert.equal((await readGroups(one)).groups.default, 'shared')
  // Renamed in one, it stays its default; the other's names a group gone, said.
  await saveGroup(one, 'shared', { name: 'both', lenses: [member('js')] })
  assert.equal((await readGroups(one)).groups.default, 'both')
  const other = await readGroups(two)
  assert.equal(other.groups.default, undefined)
  assert.deepEqual(other.notes, [
    'the default group shared is gone: a review runs every lens that is on',
  ])
  await removeGroup(one, 'both')
  assert.equal((await readGroups(one)).groups.default, undefined)
  // A group of this project of a global group's name: the global one is hidden here only.
  await saveGroup(one, undefined, {
    name: 'web',
    scope: 'global',
    lenses: [member('js')],
  })
  await writeFile(
    groupsFile(two),
    JSON.stringify({ version: 1, groups: [{ name: 'web', lenses: [local('money')] }] }),
  )
  const hidden = await readGroups(two)
  assert.deepEqual(
    hidden.groups.groups.map((group) => [group.name, group.scope]),
    [['web', 'local']],
  )
  assert.deepEqual(hidden.notes, [
    "the global group web is hidden here by this project's group of its name: rename one",
  ])
  assert.deepEqual(
    (await readGroups(one)).groups.groups.map((group) => [group.name, group.scope]),
    [['web', 'global']],
  )
  // The project's group that hides it is saved still; made under that name, refused.
  await saveGroup(two, 'web', { name: 'web', lenses: [member('js')] })
  await assert.rejects(
    saveGroup(one, undefined, { name: 'web', scope: 'local', lenses: [member('js')] }),
    /a global group is already named web/,
  )
})

test('a lens of this project: removed or renamed, its groups follow; a global one moved into it leaves the global groups', async (t) => {
  const dir = await repository(t)
  await recipe(t)
  const money = local('money')
  const sql = global('sql')
  await writeGroups(
    dir,
    { groups: [{ name: 'A', lenses: [member('js'), money, sql] }] },
    [{ name: 'G', lenses: [member('js'), sql] }],
  )
  const cents = local('cents')
  assert.deepEqual(await moveLens(dir, money, cents), ['A'])
  assert.deepEqual((await readGroups(dir)).groups.groups[0]?.lenses, [
    member('js'),
    cents,
    sql,
  ])
  assert.deepEqual(await forgetLens(dir, cents), ['A'])
  let { groups } = await readGroups(dir)
  assert.deepEqual(groups.groups[0]?.lenses, [member('js'), sql])
  assert.deepEqual(groups.groups[0]?.removed, [cents])
  // Moved into the project: it follows in the project's groups, leaves the global ones.
  assert.deepEqual(await moveLens(dir, sql, local('sql')), ['A', 'G'])
  ;({ groups } = await readGroups(dir))
  assert.deepEqual(groups.groups[0]?.lenses, [member('js'), local('sql')])
  assert.deepEqual(groups.groups[1]?.lenses, [member('js')])
  assert.deepEqual(groups.groups[1]?.removed, [sql])
  const ran = await prepare(dir, ['--group', 'G'])
  assert.equal(ran.code, 0, ran.stdout + ran.stderr)
  assert.deepEqual(names(ran.plan), ['js'])
  assert.deepEqual(ran.plan.notes, [
    'lens sql (global) was removed: group G runs without it',
  ])
})

test('another worktree of the repository has its groups, its default and its lenses, those of its own path moved in', async (t) => {
  const dir = await repository(t)
  await recipe(t)
  const worktree = path.join(await tempDir(t, 'tranchant-worktree-'), 'other')
  const added = await run('git', [
    '-C',
    dir,
    'worktree',
    'add',
    '-q',
    worktree,
    '-b',
    'other',
  ])
  assert.equal(added.code, 0, added.stderr)
  // A lens and the groups the worktree's own path kept, before.
  const folder = path.join(PROJECTS_DIR, hashOf(await realpath(worktree)))
  const before = path.join(folder, 'lenses', 'js')
  await mkdir(before, { recursive: true })
  await writeFile(path.join(before, 'lens.md'), 'Project JS.\n')
  await writeFile(
    path.join(before, 'lens.json'),
    JSON.stringify({
      version: 1,
      name: 'js',
      source: 'js.md',
      on: true,
      paths: ['src/**'],
      rules: '',
      cleaned: { at: '2026-11-18T09:12:00Z', sourceHash: 'x', removed: [], added: [] },
    }),
  )
  await writeFile(
    path.join(folder, 'groups.json'),
    JSON.stringify({
      version: 1,
      default: 'mine',
      groups: [{ name: 'mine', lenses: [local('js')] }],
    }),
  )
  // A lens of a name both folders have stays where it is: the home's runs.
  const twin = path.join(path.dirname(before), 'api')
  const home = path.join(projectSettingsDir(dir), 'lenses', 'api')
  for (const one of [twin, home]) {
    await mkdir(one, { recursive: true })
    await writeFile(path.join(one, 'lens.md'), `${one}\n`)
  }
  await noGroups(dir)
  const there = await prepare(worktree)
  assert.equal(there.code, 0, there.stdout + there.stderr)
  assert.equal(there.plan.group, 'mine')
  assert.equal(there.plan.lenses[0].added?.scope, 'local')
  assert.equal(projectSettingsDir(await realpath(worktree)), projectSettingsDir(dir))
  assert.ok(await reads(path.join(projectSettingsDir(dir), 'lenses', 'js', 'lens.json')))
  assert.equal(await reads(path.join(before, 'lens.json')), false)
  // The main worktree reads them too: one folder for the repository.
  assert.equal((await readGroups(dir)).groups.default, 'mine')
  assert.equal(await reads(path.join(folder, 'groups.json')), false)
  assert.equal(await readFile(path.join(twin, 'lens.md'), 'utf8'), `${twin}\n`)
  assert.equal(await readFile(path.join(home, 'lens.md'), 'utf8'), `${home}\n`)
  // A second worktree's own groups, the project's file there already: merged in, a name taken getting -2.
  const third = path.join(await tempDir(t, 'tranchant-worktree-'), 'third')
  const made = await run('git', [
    '-C',
    dir,
    'worktree',
    'add',
    '-q',
    third,
    '-b',
    'third',
  ])
  assert.equal(made.code, 0, made.stderr)
  const real = await realpath(third)
  const oldFile = path.join(PROJECTS_DIR, hashOf(real), 'groups.json')
  await mkdir(path.dirname(oldFile), { recursive: true })
  await writeFile(
    oldFile,
    JSON.stringify({
      version: 1,
      default: 'web',
      groups: [
        { name: 'mine', lenses: [member('api')] },
        { name: 'web', lenses: [member('all')] },
      ],
    }),
  )
  const merged = await readGroups(real)
  assert.deepEqual(
    merged.groups.groups.map((group) => group.name),
    ['mine', 'mine-2', 'web'],
  )
  assert.equal(merged.groups.default, 'mine')
  assert.equal(await reads(oldFile), false)
  assert.ok(await reads(`${oldFile}.moved`))
})

test("a group's process runs behind runProcesses: planned, built into the runner's prompt, recorded and printed", async (t) => {
  const dir = await repository(t)
  const processDir = await tempDir(t, 'tranchant-process-')
  const processFile = path.join(processDir, 'review.md')
  await writeFile(
    processFile,
    '# Review\n\n1. Plan the scenarios.\n2. One agent per scenario.\n',
  )
  const staged = {
    name: 'staged',
    lenses: [],
    process: {
      file: processFile,
      summary: 'process',
      verification: 'both',
      steps: [
        { name: 'Resolve the target', kind: 'setup' },
        {
          name: 'Plan the scenarios',
          kind: 'stage',
          shown: '1. Scenarios',
          slot: 'summary',
        },
        { name: 'Review wave', kind: 'stage' },
        { name: 'Post the comments', kind: 'output', shown: 'Findings' },
      ],
    },
  }
  // Read from a version 1 file as from a version 2 one.
  await writeGroups(dir, { groups: [staged] })
  assert.deepEqual((await readGroups(dir)).groups.groups[0]?.process, staged.process)
  // Off, the process is said and the group's lenses run alone: here none.
  await recipe(t)
  const off = await prepare(dir, ['--group', 'staged'])
  assert.equal(off.code, 2)
  assert.match(off.stderr, /^group: staged's process does not run, runProcesses is off/m)
  await recipe(t, { runProcesses: true })
  const on = await prepare(dir, ['--group', 'staged'])
  assert.equal(on.code, 0, on.stdout + on.stderr)
  assert.deepEqual(on.plan.lenses, [])
  assert.deepEqual(on.plan.process, staged.process)
  const opened = await run(process.execPath, [OPEN, String(on.inbox), '--verify'], {
    env: env(),
  })
  const review = opened.stdout.trim().replace(/^REVIEW /, '')
  const ran = await run(
    process.execPath,
    [LENSES, '--review', review, '--plan', String(on.planFile)],
    { env: env() },
  )
  assert.equal(ran.code, 0, ran.stdout + ran.stderr)
  const line = ran.stdout.split('\n').find((one) => one.startsWith('PROCESS '))
  const printed = JSON.parse(String(line).slice('PROCESS '.length))
  assert.deepEqual(
    { ...printed, prompt: undefined },
    { prompt: undefined, summary: 'process', verification: 'both' },
  )
  const prompt = await readFile(printed.prompt, 'utf8')
  assert.match(prompt, /^You run one team's review process on one change/)
  assert.match(prompt, /## The process[\s\S]*1\. Plan the scenarios\./)
  // The runner is given the stages' names, which the page fills its chevrons by.
  assert.match(
    prompt,
    /## The process\n\nThe process's stages, [^\n]*\n\n```json\n\[\n {2}"Plan the scenarios",\n {2}"Review wave"\n\]\n```/,
  )
  const envelope = JSON.parse(await readFile(path.join(review, 'review.json'), 'utf8'))
  assert.equal(envelope.status, 'reviewing')
  assert.equal(envelope.process.file, processFile)
  assert.match(envelope.process.hash, /^[0-9a-f]{64}$/)
  // Its stages planned, its other steps left out: the page shows them from the start.
  assert.deepEqual(envelope.process.steps, [
    { name: 'Plan the scenarios', shown: '1. Scenarios', slot: 'summary' },
    { name: 'Review wave' },
  ])
  // A process file gone refuses the review, as a lens that cannot be built.
  const again = await prepare(dir, ['--group', 'staged'])
  await rm(processFile)
  const reopened = await run(process.execPath, [OPEN, String(again.inbox), '--verify'], {
    env: env(),
  })
  const refusedReview = reopened.stdout.trim().replace(/^REVIEW /, '')
  const refused = await run(
    process.execPath,
    [LENSES, '--review', refusedReview, '--plan', String(again.planFile)],
    { env: env() },
  )
  assert.equal(refused.code, 2)
  assert.match(
    refused.stdout,
    /^REVIEW_REFUSED lens process \(.*\): the process .* cannot be read/m,
  )
})

test("a group's review waiting to start lists its lenses alone; saved switches may leave a group in stages with none", async (t) => {
  const dir = await repository(t)
  await recipe(t)
  const processFile = path.join(dir, 'review.md')
  await writeFile(processFile, '# Review\n')
  await writeGroups(dir, {
    groups: [
      { name: 'A', lenses: [member('api')] },
      { name: 'S', lenses: [member('api')], process: { file: processFile } },
    ],
  })
  const waiting = await prepare(dir, ['--group', 'A', '--no-start'])
  assert.equal(waiting.code, 0, waiting.stdout + waiting.stderr)
  assert.deepEqual(
    [...waiting.plan.lenses, ...(waiting.plan.others ?? [])].map(
      (/** @type {any} */ lens) => lens.name,
    ),
    ['api'],
  )
  await assert.rejects(
    switchLenses(dir, 'A', [{ member: member('api'), on: false }]),
    /no lens left/,
  )
  await switchLenses(dir, 'S', [{ member: member('api'), on: false }])
  const { groups } = await readGroups(dir)
  assert.deepEqual(groups.groups.find((one) => one.name === 'S')?.lenses, [])
})

test('a waiting review of a group in stages with no lens says its process runs, and starts on it alone', async (t) => {
  const dir = await repository(t)
  const processDir = await tempDir(t, 'tranchant-process-')
  const processFile = path.join(processDir, 'review.md')
  await writeFile(processFile, '# Review\n\n1. Plan the scenarios.\n')
  await writeGroups(dir, {
    groups: [{ name: 'staged', lenses: [], process: { file: processFile } }],
  })
  await recipe(t, { runProcesses: true })
  const waiting = await prepare(dir, ['--group', 'staged', '--no-start'])
  assert.equal(waiting.code, 0, waiting.stdout + waiting.stderr)
  const opened = await run(process.execPath, [OPEN, String(waiting.inbox), '--verify'], {
    env: env(),
  })
  const review = opened.stdout.trim().replace(/^REVIEW /, '')
  const step = async (/** @type {string[]} */ mode) => {
    const ran = await run(
      process.execPath,
      [LENSES, '--review', review, '--plan', String(waiting.planFile), ...mode],
      { env: env() },
    )
    assert.equal(ran.code, 0, ran.stdout + ran.stderr)
    return {
      ran,
      progress: JSON.parse(await readFile(path.join(review, 'lenses.json'), 'utf8')),
    }
  }
  const checked = await step(['--check'])
  assert.deepEqual(checked.progress.process, { name: 'staged' })
  const built = await step([])
  assert.match(built.ran.stdout, /^WAITING$/m)
  assert.equal(built.progress.state, 'waiting')
  assert.deepEqual(built.progress.process, { name: 'staged' })
  assert.deepEqual(built.progress.lenses, [])
  const choose = (/** @type {object} */ choices) =>
    writeFile(path.join(review, 'choices.json'), JSON.stringify(choices))
  // Back to lenses one by one, the process runs not; the group again, it does.
  await choose({ lenses: {}, remember: false, group: null })
  const lenses = await step(['--replan'])
  assert.equal(lenses.progress.process, undefined)
  assert.ok(lenses.progress.lenses.length > 0)
  await choose({ lenses: {}, remember: false, group: 'staged' })
  const again = await step(['--replan'])
  assert.deepEqual(again.progress.process, { name: 'staged' })
  assert.deepEqual(again.progress.lenses, [])
  const started = await step(['--start'])
  assert.match(started.ran.stdout, /^PROCESS /m)
  assert.doesNotMatch(started.ran.stdout, /^LENS /m)
  const envelope = JSON.parse(await readFile(path.join(review, 'review.json'), 'utf8'))
  assert.equal(envelope.status, 'reviewing')
  assert.equal(envelope.group, 'staged')
  assert.equal(envelope.process.file, processFile)
})

test("a group's process is checked, its lens name kept for its findings, and kept when the page saves the group", async (t) => {
  const project = await realpath(await tempDir(t, 'tranchant-project-'))
  const processFile = path.join(project, 'review.md')
  /** @param {object} group */
  const problemOf = async (group) => {
    await writeGroups(project, {
      groups: [{ name: 'g', lenses: [member('js')], ...group }],
    })
    return (await readGroups(project)).problem ?? ''
  }
  assert.match(
    await problemOf({ process: { file: 'review.md' } }),
    /process\.file: the absolute path/,
  )
  assert.match(
    await problemOf({ process: { file: processFile, summary: 'tranchant' } }),
    /process\.summary: process .* or both/,
  )
  assert.match(
    await problemOf({ lenses: [member('process')], process: { file: processFile } }),
    /process is the name its process's findings land under/,
  )
  assert.match(
    await problemOf({ process: { file: processFile, verification: 'tranchant' } }),
    /process\.verification: process .* or both/,
  )
  assert.equal(
    await problemOf({ process: { file: processFile, verification: 'process' } }),
    '',
  )
  // The page edits its lenses: its process stays, and it may then have none.
  await saveGroup(project, 'g', { name: 'g', lenses: [] })
  const [group] = (await readGroups(project)).groups.groups
  assert.deepEqual(group?.process, { file: processFile, verification: 'process' })
  assert.deepEqual(group?.lenses, [])
  const written = JSON.parse(await readFile(groupsFile(project), 'utf8'))
  assert.equal(written.version, 2)
  await writeGroups(project, { groups: [{ name: 'flat', lenses: [member('js')] }] })
  await assert.rejects(
    saveGroup(project, 'flat', { name: 'flat', lenses: [] }),
    /lenses: check at least one/,
  )
  // No group holds a process: written as version 1, which Tranchant 0.10 reads.
  await saveGroup(project, 'flat', { name: 'flat', lenses: [member('api')] })
  assert.equal(JSON.parse(await readFile(groupsFile(project), 'utf8')).version, 1)
})

test("a process's steps are checked and kept; the page changes its slots alone, on a group that holds a process", async (t) => {
  const project = await realpath(await tempDir(t, 'tranchant-project-'))
  const file = path.join(project, 'review.md')
  const steps = [
    { name: 'Resolve the target', where: 'SKILL.md § 1', kind: 'setup' },
    {
      name: 'Build the change map',
      kind: 'stage',
      shown: 'Stage “Change map”',
      slot: 'summary',
    },
    { name: 'Post the threads', kind: 'output', shown: 'The page: Post' },
  ]
  /** @param {unknown} given */
  const problemOf = async (given) => {
    await writeGroups(project, {
      groups: [{ name: 'g', lenses: [], process: { file, steps: given } }],
    })
    return (await readGroups(project)).problem ?? ''
  }
  const stage = { name: 'Plan', kind: 'stage' }
  for (const given of ['none', [], Array.from({ length: 41 }, () => stage)])
    assert.match(await problemOf(given), /process\.steps: a list of 1 to 40 steps/)
  assert.equal(await problemOf(Array.from({ length: 40 }, () => stage)), '')
  for (const given of [null, 'Plan', [stage]])
    assert.match(await problemOf([given]), /steps\[0\]: \{ name, where\?, kind/)
  assert.match(await problemOf([{ kind: 'stage' }]), /steps\[0\]\.name: one line/)
  assert.match(
    await problemOf([{ ...stage, name: 'x'.repeat(161) }]),
    /steps\[0\]\.name: one line, not empty, of 160 characters at most/,
  )
  assert.match(
    await problemOf([{ ...stage, where: 'two\nlines' }]),
    /steps\[0\]\.where: one line/,
  )
  assert.match(await problemOf([{ ...stage, shown: '' }]), /steps\[0\]\.shown: one line/)
  assert.match(
    await problemOf([{ name: 'Diff', kind: 'setup', shown: 'Stage “Diff”' }]),
    /steps\[0\]\.shown: a setup step is not shown/,
  )
  assert.match(
    await problemOf([{ name: 'Post', kind: 'output', slot: 'summary' }]),
    /steps\[0\]\.slot: a stage fills a slot, not a output step/,
  )
  assert.match(
    await problemOf([
      { ...stage, slot: 'verification' },
      { ...stage, slot: 'verification' },
    ]),
    /two steps fill the verification slot/,
  )
  assert.match(
    await problemOf([{ name: 'two\nlines', kind: 'stage' }]),
    /steps\[0\]\.name: one line/,
  )
  assert.match(
    await problemOf([{ name: 'Plan', kind: 'plan' }]),
    /steps\[0\]\.kind: setup, stage, output, other/,
  )
  assert.match(
    await problemOf([{ name: 'Plan', kind: 'stage', slot: 'plan' }]),
    /steps\[0\]\.slot: summary or verification/,
  )
  assert.match(
    await problemOf([
      { name: 'Map', kind: 'stage', slot: 'summary' },
      { name: 'Sum up', kind: 'stage', slot: 'summary' },
    ]),
    /two steps fill the summary slot/,
  )
  assert.equal(await problemOf(steps), '')

  await saveGroup(project, 'g', {
    name: 'g',
    lenses: [],
    process: { summary: 'process', verification: 'both' },
  })
  const read = async () => (await readGroups(project)).groups.groups[0]?.process
  assert.deepEqual(await read(), {
    file,
    summary: 'process',
    verification: 'both',
    steps,
  })
  // null, Tranchant's step alone; a slot not named stays.
  await saveGroup(project, 'g', { name: 'g', lenses: [], process: { summary: null } })
  assert.deepEqual(await read(), { file, verification: 'both', steps })
  // Its file and its steps are never the page's to change.
  await saveGroup(project, 'g', {
    name: 'g',
    lenses: [],
    process: { file: '/elsewhere.md', steps: [], verification: null },
  })
  assert.deepEqual(await read(), { file, steps })
  // No slot named, or no process at all in the save: nothing of it changes.
  await saveGroup(project, 'g', { name: 'g', lenses: [], process: {} })
  await saveGroup(project, 'g', { name: 'g', lenses: [member('js')] })
  assert.deepEqual(await read(), { file, steps })
  // Renamed with a slot changed in the same save: its file and steps follow.
  await saveGroup(project, 'g', {
    name: 'h',
    lenses: [],
    process: { verification: 'process' },
  })
  const [renamed] = (await readGroups(project)).groups.groups
  assert.equal(renamed?.name, 'h')
  assert.deepEqual(renamed?.process, { file, verification: 'process', steps })
  await saveGroup(project, 'h', {
    name: 'g',
    lenses: [],
    process: { verification: null },
  })
  await assert.rejects(
    saveGroup(project, 'g', {
      name: 'g',
      lenses: [],
      process: { verification: 'tranchant' },
    }),
    /process\.verification: process .* both, or null/,
  )
  await assert.rejects(
    saveGroup(project, 'g', { name: 'g', lenses: [], process: { summary: 'tranchant' } }),
    /process\.summary: process .* both, or null/,
  )
  await assert.rejects(
    saveGroup(project, 'g', { name: 'g', lenses: [], process: [] }),
    /process: \{ summary\?, verification\? \}/,
  )
  await writeGroups(project, { groups: [{ name: 'flat', lenses: [member('js')] }] })
  await assert.rejects(
    saveGroup(project, 'flat', { name: 'flat', lenses: [member('js')], process: {} }),
    /group flat holds no process/,
  )
  await assert.rejects(
    saveGroup(project, undefined, {
      name: 'made',
      scope: 'local',
      lenses: [member('js')],
      process: { summary: 'process' },
    }),
    /group made holds no process/,
  )
})

test("a process's tables are checked and kept; an imported process makes a group of its own, its file removed with it", async (t) => {
  const project = await realpath(await tempDir(t, 'tranchant-project-'))
  const file = path.join(project, 'review.md')
  const table = {
    title: 'Scenarios',
    columns: ['Scenario', 'Status'],
    statuses: { 'Must resolve': 'broken', Clear: 'ok' },
  }
  /** @param {unknown} reports */
  const problemOf = async (reports) => {
    await writeGroups(project, {
      groups: [{ name: 'g', lenses: [], process: { file, reports } }],
    })
    return (await readGroups(project)).problem ?? ''
  }
  for (const given of ['none', [], Array.from({ length: 13 }, () => table)])
    assert.match(await problemOf(given), /process\.reports: a list of 1 to 12 tables/)
  assert.match(await problemOf(['Scenarios']), /reports\[0\]: \{ title, columns/)
  assert.match(
    await problemOf([{ ...table, title: 'two\nlines' }]),
    /reports\[0\]\.title: one line of 80 characters at most/,
  )
  assert.match(
    await problemOf([{ ...table, columns: [] }]),
    /reports\[0\]\.columns: 1 to 8 names/,
  )
  assert.match(
    await problemOf([{ ...table, statuses: { Clear: 'green' } }]),
    /reports\[0\]\.statuses\.Clear: ok, broken, uncertain, none/,
  )
  assert.match(
    await problemOf([{ ...table, title: '★★' }]),
    /reports\[0\]\.title: a report's title needs a letter or a digit/,
  )
  assert.match(
    await problemOf([table, { ...table, title: 'scenarios' }]),
    /reports\[1\]\.title: another table publishes under the same title/,
  )
  // Rows are a review's, never the import's: none is kept.
  assert.equal(await problemOf([{ ...table, rows: [{ cells: ['a', 'b'] }] }]), '')
  assert.deepEqual((await readGroups(project)).groups.groups[0]?.process, {
    file,
    reports: [table],
  })

  const written = path.join(processesDir(project, 'local'), 'team-1234abcd-12ab34.md')
  await mkdir(path.dirname(written), { recursive: true })
  await writeFile(written, 'The process.\n')
  /** @type {import('../skills/tranchant/scripts/lib/groups.mjs').GroupProcess} */
  const process = {
    file: written,
    summary: 'process',
    steps: [{ name: 'Map', kind: 'stage', slot: 'summary' }],
  }
  await addProcessGroup(project, { name: 'team', scope: 'local', process })
  const team = (await readGroups(project)).groups.groups.find(
    (one) => one.name === 'team',
  )
  assert.deepEqual(team, { name: 'team', lenses: [], process, scope: 'local' })
  await assert.rejects(
    addProcessGroup(project, { name: 'team', scope: 'global', process }),
    /a group is already named team: choose another name/,
  )
  await assert.rejects(
    addProcessGroup(project, { name: 'no way', scope: 'local', process }),
    /name: letters, digits/,
  )
  // A process file of the user's own is left: only the one its import wrote goes with its group.
  await writeFile(file, 'Mine.\n')
  // In processes/ by hand, under another name: the user's own.
  const placed = path.join(processesDir(project, 'local'), 'mine.md')
  await writeFile(placed, 'Mine too.\n')
  await writeGroups(project, {
    groups: [
      { name: 'g', lenses: [], process: { file } },
      { name: 'h', lenses: [], process: { file: placed } },
      { name: 'team', lenses: [], process },
      { name: 'twin', lenses: [], process },
    ],
  })
  await removeGroup(project, 'g')
  await removeGroup(project, 'h')
  assert.equal(await readFile(file, 'utf8'), 'Mine.\n')
  assert.equal(await readFile(placed, 'utf8'), 'Mine too.\n')
  // Another group still runs it: kept until the last one goes.
  await removeGroup(project, 'team')
  assert.equal(await readFile(written, 'utf8'), 'The process.\n')
  await removeGroup(project, 'twin')
  await assert.rejects(readFile(written, 'utf8'), { code: 'ENOENT' })
})

test("a review checks its group's process against the source it records: changed, it is read again first; not read again, its last version runs, said why", async (t) => {
  const dir = await repository(t)
  const sourceDir = await tempDir(t, 'tranchant-source-')
  const source = path.join(sourceDir, 'SKILL.md')
  const text = '# Review\n\n1. Plan the scenarios.\n'
  await writeFile(source, text)
  const processFile = path.join(sourceDir, 'copy.md')
  await writeFile(processFile, text)
  await writeGroups(dir, {
    groups: [
      {
        name: 'staged',
        lenses: [],
        process: {
          file: processFile,
          base: '/gone/0.20.0',
          source,
          sourceHash: createHash('sha256').update(text).digest('hex'),
          steps: [{ name: 'Plan the scenarios', kind: 'stage' }],
        },
      },
    ],
  })
  await recipe(t, { runProcesses: true })
  const lenses = async (/** @type {string[]} */ args) => {
    const planned = await prepare(dir, ['--group', 'staged'])
    const opened = await run(
      process.execPath,
      [OPEN, String(planned.inbox), '--verify'],
      {
        env: env(),
      },
    )
    const review = opened.stdout.trim().replace(/^REVIEW /, '')
    const ran = await run(
      process.execPath,
      [LENSES, '--review', review, '--plan', String(planned.planFile), ...args],
      { env: env() },
    )
    const progress = JSON.parse(await readFile(path.join(review, 'lenses.json'), 'utf8'))
    return { ran, progress }
  }
  const same = await lenses(['--check'])
  assert.doesNotMatch(same.ran.stdout, /^STALE /m)
  await writeFile(source, `${text}2. One agent per scenario.\n`)
  const stale = await lenses(['--check'])
  assert.match(stale.ran.stdout, /^STALE {"group":"staged","scope":"local"}$/m)
  assert.deepEqual(stale.progress.process, { name: 'staged', cleaning: 'running' })
  // Not read again: its last version runs, its links from the source's folder as found now.
  const built = await lenses([])
  assert.equal(built.ran.code, 0, built.ran.stdout + built.ran.stderr)
  assert.equal(built.progress.process.cleaning, 'failed')
  assert.match(
    built.progress.process.reason,
    /^its source changed since it was last read/,
  )
  const line = built.ran.stdout.split('\n').find((one) => one.startsWith('PROCESS '))
  const prompt = await readFile(
    JSON.parse(String(line).slice('PROCESS '.length)).prompt,
    'utf8',
  )
  assert.ok(
    prompt.includes(`its relative links are relative to \`${sourceDir}\``),
    prompt,
  )
})

test("the runner's prompt lists the planned stages' names alone, and none with no plan", async (t) => {
  const { buildProcess } = await import(path.join(SCRIPTS, 'lib', 'lens.mjs'))
  const dir = await tempDir(t, 'tranchant-process-')
  const file = path.join(dir, 'review.md')
  await writeFile(file, '# Review\n\n1. Plan.\n')
  for (const stages of [undefined, []])
    assert.doesNotMatch(
      (await buildProcess(file, undefined, dir, stages)).text,
      /The process's stages/,
    )
  const { text } = await buildProcess(file, undefined, dir, [
    { name: 'Plan `the` scenarios', shown: 'Scenarios' },
    { name: 'Review wave' },
  ])
  const list = /The process's stages[^\n]*\n\n(`{3,})json\n([\s\S]*?)\n\1\n/.exec(text)
  assert.ok(list, text)
  assert.deepEqual(JSON.parse(list[2] ?? ''), ['Plan `the` scenarios', 'Review wave'])
})
