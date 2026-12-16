// The home, the app (`/tranchant` with no review, or `tranchant` in a
// terminal): lib/forge.mjs, which reads the project's pull or merge requests
// with gh or glab; home.mjs, which serves them to the page and hands a pick
// on, to the session that reads its lines or to a terminal it opens; app.mjs
// and cli/tranchant.mjs, the `tranchant` command.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { chmod, mkdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { before, test } from 'node:test'
import {
  fromGithub,
  fromGitlab,
  pipelineOf,
  rollupOf,
} from '../skills/tranchant/scripts/lib/forge.mjs'
import { hashOf } from '../skills/tranchant/scripts/lib/project.mjs'
import { claudeLine } from '../skills/tranchant/scripts/lib/terminal.mjs'
import { SCRIPTS, json, run, tempDir } from './helpers.mjs'

const HOME = path.join(SCRIPTS, 'home.mjs')
const APP = path.join(SCRIPTS, 'app.mjs')
const LAUNCHER = new URL('../cli/tranchant.mjs', import.meta.url).pathname

let stateDir = ''
let configDir = ''
let page = ''
/** The fakes' folder: each call's arguments in calls.txt, a line each; `logged-out` makes auth status fail. */
let fakeDir = ''
let gh = ''
let glab = ''
/** A terminal that writes what it was given into terminal.txt; `no-terminal` makes it fail. */
let terminal = ''

/** Asked of kev, the fakes' user. */
const PR = {
  number: 12,
  url: 'https://github.com/shop/web/pull/12',
  title: 'Cart totals',
  author: { login: 'jdoe' },
  headRefName: 'feature/cart',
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
      "  if (existsSync(dir + '/logged-out')) { console.error('You are not logged into any hosts.'); process.exit(1) }",
      '  process.exit(0)',
      '}',
      "if (args[0] === 'pr') {",
      "  if (existsSync(dir + '/list-fails')) { console.error('HTTP 502: bad gateway'); process.exit(1) }",
      `  console.log(JSON.stringify([${[PR, MINE, ASSIGNED, OTHER].map((one) => JSON.stringify(one)).join(', ')}, { url: 'not a url' }]))`,
      '  process.exit(0)',
      '}',
      "const route = args.at(-1) ?? ''",
      `if (route === 'user') { console.log(JSON.stringify(${tool === 'gh' ? "{ login: 'kev' }" : "{ username: 'kev' }"})); process.exit(0) }`,
      'if (/merge_requests\\?/.test(route)) {',
      '  console.log(JSON.stringify([',
      "    { iid: 7, web_url: 'https://gitlab.example.com/shop/web/-/merge_requests/7', title: 'Totals', author: { username: 'jdoe' }, reviewers: [{ username: 'kev' }], source_branch: 'feature/x', target_branch: 'main', created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-03T10:00:00Z', draft: true },",
      "    { iid: 8, web_url: 'https://gitlab.example.com/shop/web/-/merge_requests/8', title: 'No details', author: { username: 'kev' }, source_branch: 'feature/y', target_branch: 'main', created_at: '2026-12-02T10:00:00Z' },",
      '  ]))',
      '  process.exit(0)',
      '}',
      "if (/merge_requests\\/7$/.test(route)) { console.log(JSON.stringify({ changes_count: '1000+', head_pipeline: { status: 'running' } })); process.exit(0) }",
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
  for (const one of [gh, glab, terminal]) await chmod(one, 0o755)
})

/** The environment every script of these tests runs in: the fakes, and a state and settings of their own. */
const testEnv = () => ({
  TRANCHANT_STATE_DIR: stateDir,
  TRANCHANT_PAGE: page,
  TRANCHANT_GH: gh,
  TRANCHANT_GLAB: glab,
  TRANCHANT_TERMINAL: terminal,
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

test('the home says the CLI and the login it lacks, with the command that logs in, and lists nothing', async (t) => {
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
      login: said.login,
      who: said.who,
      standalone: said.standalone,
    },
    {
      forge: {
        tool: 'gh',
        host: 'github.com',
        path: 'shop/web',
        web: 'https://github.com/shop/web',
      },
      login: {
        ok: false,
        said: 'You are not logged into any hosts.',
        command: 'gh auth login',
      },
      who: undefined,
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
  assert.equal(said.who, 'kev')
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
  assert.equal(said.login.ok, false)
  assert.match(said.login.said, /is not installed, or not on the PATH/)
  assert.equal(said.login.command, undefined)
})

test('the terminal runs an interactive claude in the project, its API keys removed, every word quoted', () => {
  assert.equal(
    claudeLine("/Users/me/it's here", '/tranchant review https://x/pull/1'),
    "cd '/Users/me/it'\\''s here' && env -u ANTHROPIC_API_KEY -u ANTHROPIC_AUTH_TOKEN claude '/tranchant review https://x/pull/1'",
  )
})

test('standalone, a pick opens a terminal running claude on its command; one that cannot open gives the command to paste', async (t) => {
  const project = await repository(t, 'https://github.com/shop/web.git')
  const home = await startHome(t, project, { standalone: true })
  t.after(() => rm(path.join(fakeDir, 'terminal.txt'), { force: true }))
  // Recorded for the next `tranchant`, while it runs.
  const record = JSON.parse(await readFile(appRecord(project), 'utf8'))
  assert.deepEqual(
    { url: record.url, project: record.project },
    { url: home.base, project },
  )
  assert.equal((await json(await home.fetch('/api/home'))).standalone, true)
  await json(await home.fetch('/api/home/requests'))
  const pick = (/** @type {object} */ body) =>
    home.fetch('/api/home/pick', { method: 'POST', body: JSON.stringify(body) })
  const line = claudeLine(project, `/tranchant review ${PR.url}`)
  const started = await pick({ url: PR.url, action: 'review' })
  assert.equal(started.status, 202)
  assert.deepEqual(await json(started), {
    started: 'review',
    via: 'terminal',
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
    command: claudeLine(project, `/tranchant comments ${MINE.url}`),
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
  const outside = await run(process.execPath, [APP], { env, cwd: stateDir })
  assert.equal(outside.code, 1)
  assert.match(outside.stderr, /is not in a git checkout/)
})

test('tranchant install writes the launcher, which runs the installed plugin, else the one it came from', async (t) => {
  const bin = await tempDir(t)
  const claude = await tempDir(t, 'tranchant-claude-')
  const installed = await run(process.execPath, [APP, 'install', '--dir', bin], {
    env: { ...testEnv(), PATH: '/usr/bin:/bin' },
  })
  assert.equal(installed.code, 0, installed.stderr)
  assert.match(installed.stdout, /is not on your PATH/)
  const launcher = path.join(bin, 'tranchant')
  assert.equal((await stat(launcher)).mode & 0o111, 0o111)
  // No plugin in Claude Code's list: the one it was installed from runs.
  const env = { ...testEnv(), CLAUDE_CONFIG_DIR: claude, TRANCHANT_PLUGIN_ROOT: '' }
  const fallback = await run(launcher, ['nope'], { env })
  assert.equal(fallback.code, 1)
  assert.match(fallback.stderr, /^tranchant: no command nope/)
  // A plugin in the list wins, the newest of them.
  const plugin = await tempDir(t, 'tranchant-plugin-')
  await mkdir(path.join(plugin, 'skills', 'tranchant', 'scripts'), { recursive: true })
  await writeFile(
    path.join(plugin, 'skills', 'tranchant', 'scripts', 'app.mjs'),
    "console.log('installed plugin', process.argv.slice(2).join(' '))\n",
  )
  await mkdir(path.join(claude, 'plugins'))
  await writeFile(
    path.join(claude, 'plugins', 'installed_plugins.json'),
    JSON.stringify({
      version: 2,
      plugins: {
        'tranchant@tranchant': [
          { scope: 'user', installPath: '/nowhere', lastUpdated: '2026-01-01T00:00:00Z' },
          { scope: 'user', installPath: plugin, lastUpdated: '2026-12-01T00:00:00Z' },
        ],
      },
    }),
  )
  const listed = await run(launcher, ['stop'], { env })
  assert.equal(listed.stdout.trim(), 'installed plugin stop')
  // The repository's own launcher, with no plugin anywhere: the clone it sits in.
  await rm(path.join(claude, 'plugins'), { recursive: true })
  const cloned = await run(process.execPath, [LAUNCHER, 'nope'], { env })
  assert.match(cloned.stderr, /^tranchant: no command nope/)
})
