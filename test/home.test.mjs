// The home (`/tranchant` with no review): lib/forge.mjs, which reads the
// project's pull or merge requests with gh or glab, and home.mjs, which
// serves them to the page and prints the pick the hooks act on.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chmod, mkdir, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { before, test } from 'node:test'
import {
  fromGithub,
  fromGitlab,
  pipelineOf,
  rollupOf,
} from '../skills/tranchant/scripts/lib/forge.mjs'
import { hashOf } from '../skills/tranchant/scripts/lib/project.mjs'
import { SCRIPTS, json, run, tempDir } from './helpers.mjs'

const HOME = path.join(SCRIPTS, 'home.mjs')

let stateDir = ''
let configDir = ''
let page = ''
/** The fakes' folder: each call's arguments in calls.txt, a line each; `logged-out` makes auth status fail. */
let fakeDir = ''
let gh = ''
let glab = ''

const PR = {
  number: 12,
  url: 'https://github.com/shop/web/pull/12',
  title: 'Cart totals',
  author: { login: 'jdoe' },
  headRefName: 'feature/cart',
  baseRefName: 'main',
  createdAt: '2026-12-01T10:00:00Z',
  isDraft: false,
  additions: 40,
  deletions: 3,
  changedFiles: 4,
  statusCheckRollup: [{ status: 'COMPLETED', conclusion: 'SUCCESS' }],
}
const MINE = {
  ...PR,
  number: 14,
  url: 'https://github.com/shop/web/pull/14',
  title: 'Mine',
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
      `const pr = ${JSON.stringify(PR)}`,
      `const mine = ${JSON.stringify(MINE)}`,
      "if (args[0] === 'pr') {",
      "  if (existsSync(dir + '/list-fails')) { console.error('HTTP 502: bad gateway'); process.exit(1) }",
      "  console.log(JSON.stringify(args.some((one) => one.includes('author:@me')) ? [mine] : [pr, { url: 'not a url' }]))",
      '  process.exit(0)',
      '}',
      "const route = args.at(-1) ?? ''",
      "if (route === 'user') { console.log(JSON.stringify({ username: 'kev' })); process.exit(0) }",
      'if (/merge_requests\\?/.test(route)) {',
      '  console.log(JSON.stringify([',
      "    { iid: 7, web_url: 'https://gitlab.example.com/shop/web/-/merge_requests/7', title: 'Totals', author: { username: 'jdoe' }, source_branch: 'feature/x', target_branch: 'main', created_at: '2026-12-01T10:00:00Z', draft: true },",
      "    { iid: 8, web_url: 'https://gitlab.example.com/shop/web/-/merge_requests/8', title: 'No details', author: { username: 'amy' }, source_branch: 'feature/y', target_branch: 'main', created_at: '2026-12-02T10:00:00Z' },",
      '  ]))',
      '  process.exit(0)',
      '}',
      "if (/merge_requests\\/7$/.test(route)) { console.log(JSON.stringify({ changes_count: '1000+', head_pipeline: { status: 'running' } })); process.exit(0) }",
      "console.error('404 Not Found'); process.exit(1)",
      '',
    ].join('\n')
  gh = path.join(fakeDir, 'gh')
  glab = path.join(fakeDir, 'glab')
  await writeFile(gh, fake('gh'))
  await writeFile(glab, fake('glab'))
  await chmod(gh, 0o755)
  await chmod(glab, 0o755)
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
 * @param {Record<string, string>} [env]
 */
async function startHome(t, project, env = {}) {
  const child = spawn(process.execPath, [HOME, '--project', project], {
    env: {
      ...process.env,
      TRANCHANT_STATE_DIR: stateDir,
      TRANCHANT_PAGE: page,
      TRANCHANT_GH: gh,
      TRANCHANT_GLAB: glab,
      XDG_CONFIG_HOME: configDir,
      ...env,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  t.after(() => child.kill())
  let output = ''
  child.stdout.on('data', (chunk) => (output += chunk))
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

const calls = async () =>
  (await readFile(path.join(fakeDir, 'calls.txt'), 'utf8').catch(() => '')).split('\n')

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

test('a request is read from what the forge gave, and left out without its url, number or title', () => {
  assert.deepEqual(fromGithub(PR), {
    url: PR.url,
    number: 12,
    title: 'Cart totals',
    author: 'jdoe',
    source: 'feature/cart',
    target: 'main',
    createdAt: PR.createdAt,
    draft: false,
    files: 4,
    additions: 40,
    deletions: 3,
    pipeline: 'success',
  })
  assert.equal(fromGithub({ ...PR, url: 'javascript:alert(1)' }), undefined)
  assert.equal(fromGithub({ ...PR, number: '12' }), undefined)
  const mr = {
    iid: 7,
    web_url: 'https://gitlab.example.com/shop/web/-/merge_requests/7',
    title: 'Totals',
    author: { username: 'jdoe' },
    source_branch: 'x',
    target_branch: 'main',
    created_at: 'then',
    work_in_progress: true,
  }
  assert.deepEqual(
    fromGitlab(mr, { changes_count: '1000+', head_pipeline: { status: 'failed' } }),
    {
      url: mr.web_url,
      number: 7,
      title: 'Totals',
      author: 'jdoe',
      source: 'x',
      target: 'main',
      createdAt: 'then',
      draft: true,
      files: 1000,
      moreFiles: true,
      pipeline: 'failed',
    },
  )
  assert.equal(fromGitlab({ ...mr, title: '' }), undefined)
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
    { forge: said.forge, login: said.login, postWith: said.postWith },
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
      postWith: 'auto',
    },
  )
  const listed = await home.fetch('/api/home/requests?tab=all')
  assert.equal(listed.status, 409)
  assert.ok(!(await calls()).some((line) => line.startsWith('gh pr')))
})

test('the home lists a tab with gh, each request with its review, and prints the pick of a listed one only', async (t) => {
  const project = await repository(t, 'https://github.com/shop/web.git')
  // A review of PR 12 already there, and a threads' import of it, which is not one.
  const reviewed = reviewDir(project, 'rev-12')
  await mkdir(reviewed, { recursive: true })
  await writeFile(
    path.join(reviewed, 'review.json'),
    JSON.stringify({
      id: 'rev-12',
      status: 'reviewing',
      createdAt: 'yesterday',
      mr: { url: PR.url },
    }),
  )
  const threads = reviewDir(project, 'comments-abc')
  await mkdir(threads, { recursive: true })
  await writeFile(
    path.join(threads, 'review.json'),
    JSON.stringify({ id: 'comments-abc', mr: { url: MINE.url } }),
  )
  const home = await startHome(t, project)
  assert.equal((await home.fetch('/api/home/requests?tab=nope')).status, 400)
  const requested = await json(await home.fetch('/api/home/requests?tab=requested'))
  assert.equal(requested.tool, 'gh')
  // The entry with no url is left out.
  assert.deepEqual(
    requested.requests.map((/** @type {any} */ one) => [one.number, one.review]),
    [[12, { status: 'reviewing', createdAt: 'yesterday' }]],
  )
  const asked = (await calls()).filter((line) => line.startsWith('gh pr list'))
  assert.match(
    asked.at(-1) ?? '',
    /--repo github\.com\/shop\/web --state open --limit 50 --search review-requested:@me sort:updated-desc --json /,
  )

  const pick = (/** @type {object} */ body) =>
    home.fetch('/api/home/pick', { method: 'POST', body: JSON.stringify(body) })
  assert.equal(
    (await pick({ url: 'https://github.com/other/repo/pull/1', action: 'review' }))
      .status,
    400,
  )
  assert.equal((await pick({ url: PR.url, action: 'comments' })).status, 400)
  assert.equal((await pick({ url: PR.url, action: 'open' })).status, 202)
  assert.equal((await pick({ url: PR.url, action: 'review' })).status, 409)
  await json(await home.fetch('/api/home/requests?tab=mine'))
  assert.equal((await pick({ url: MINE.url, action: 'open' })).status, 404)
  assert.equal((await pick({ url: MINE.url, action: 'comments' })).status, 202)
  assert.deepEqual(home.output().trim().split('\n').slice(1), [
    `OPEN ${reviewed}`,
    `COMMENTS ${MINE.url}`,
  ])
  // A page of another site is refused.
  const evil = await home.fetch('/api/home/pick', {
    method: 'POST',
    body: JSON.stringify({ url: PR.url, action: 'review' }),
    headers: { origin: 'https://evil.example' },
  })
  assert.equal(evil.status, 403)
})

test('a list the CLI refuses is said in its words', async (t) => {
  const project = await repository(t, 'git@github.com:shop/web.git')
  await writeFile(path.join(fakeDir, 'list-fails'), '')
  t.after(() => rm(path.join(fakeDir, 'list-fails'), { force: true }))
  const home = await startHome(t, project)
  const listed = await home.fetch('/api/home/requests?tab=all')
  assert.equal(listed.status, 502)
  assert.deepEqual(await json(listed), {
    error: 'gh cannot list the pull requests: HTTP 502: bad gateway',
  })
})

test('the home lists with glab, its size and pipeline asked per merge request; the CLI set is kept in the settings', async (t) => {
  const project = await repository(t, 'git@gitlab.example.com:shop/web.git')
  const home = await startHome(t, project)
  const mine = await json(await home.fetch('/api/home/requests?tab=mine'))
  assert.equal(mine.tool, 'glab')
  assert.deepEqual(
    mine.requests.map((/** @type {any} */ one) => [
      one.number,
      one.draft,
      one.files,
      one.moreFiles,
      one.pipeline,
    ]),
    [
      [7, true, 1000, true, 'running'],
      [8, false, undefined, undefined, undefined],
    ],
  )
  const asked = (await calls()).filter((line) => line.startsWith('glab api'))
  assert.ok(
    asked.some((line) =>
      line.includes(
        '--hostname gitlab.example.com projects/shop%2Fweb/merge_requests?state=opened&order_by=updated_at&per_page=50&author_username=kev',
      ),
    ),
    asked.join('\n'),
  )
  // Set to gh: a GitLab origin is not GitHub's, said.
  const set = await home.fetch('/api/home/cli', {
    method: 'PUT',
    body: JSON.stringify({ postWith: 'gh' }),
  })
  assert.equal(set.status, 200)
  assert.match(
    (await json(set)).reason,
    /is on GitLab: the settings' gh cannot open issues there/,
  )
  const saved = JSON.parse(
    await readFile(path.join(configDir, 'tranchant', 'settings.json'), 'utf8'),
  )
  assert.equal(saved.postWith, 'gh')
  const bad = await home.fetch('/api/home/cli', {
    method: 'PUT',
    body: JSON.stringify({ postWith: 'svn' }),
  })
  assert.equal(bad.status, 400)
  await rm(path.join(configDir, 'tranchant', 'settings.json'))
})

test('the home refuses a request with no x-tranchant header, or for another host', async (t) => {
  const project = await repository(t, 'git@github.com:shop/web.git')
  const home = await startHome(t, project)
  // An <img> of another site: no Origin, the right Host, no header.
  const bare = await fetch(`${home.base}/api/home/requests?tab=all`)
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

test('a pick to review prints REVIEW; the newest review of a request is the one opened, a mangled one skipped', async (t) => {
  const project = await repository(t, 'git@github.com:shop/web.git')
  const older = reviewDir(project, 'rev-old')
  const newer = reviewDir(project, 'rev-new')
  const mangled = reviewDir(project, 'rev-mangled')
  for (const [dir, status] of [
    [older, 'complete'],
    [newer, 'reviewing'],
  ]) {
    await mkdir(dir, { recursive: true })
    await writeFile(
      path.join(dir, 'review.json'),
      JSON.stringify({
        id: path.basename(dir),
        status,
        createdAt: status,
        mr: { url: PR.url },
      }),
    )
  }
  await utimes(path.join(older, 'review.json'), new Date(1000), new Date(1000))
  // Half written, as prepare.mjs may leave it for a moment: skipped, the rest still read.
  await mkdir(mangled, { recursive: true })
  await writeFile(path.join(mangled, 'review.json'), '{"id": "rev-mang')
  const home = await startHome(t, project)
  const requested = await json(await home.fetch('/api/home/requests?tab=requested'))
  assert.deepEqual(requested.requests[0].review, {
    status: 'reviewing',
    createdAt: 'reviewing',
  })
  const pick = (/** @type {object} */ body) =>
    home.fetch('/api/home/pick', { method: 'POST', body: JSON.stringify(body) })
  assert.equal((await pick({ url: PR.url, action: 'open' })).status, 202)
  const second = await startHome(t, project)
  await json(await second.fetch('/api/home/requests?tab=requested'))
  assert.equal(
    (
      await second.fetch('/api/home/pick', {
        method: 'POST',
        body: JSON.stringify({ url: PR.url, action: 'review' }),
      })
    ).status,
    202,
  )
  assert.deepEqual(home.output().trim().split('\n').slice(1), [`OPEN ${newer}`])
  assert.deepEqual(second.output().trim().split('\n').slice(1), [`REVIEW ${PR.url}`])
})

test('the GitLab review requested tab asks for the user as reviewer, and counts the requests without their size', async (t) => {
  const project = await repository(t, 'git@gitlab.example.com:shop/web.git')
  const home = await startHome(t, project)
  const requested = await json(await home.fetch('/api/home/requests?tab=requested'))
  // !8's details are refused by the fake: listed, without them.
  assert.equal(requested.unsized, 1)
  const asked = (await calls()).filter((line) => line.startsWith('glab api'))
  assert.ok(
    asked.some((line) =>
      line.endsWith(
        'projects/shop%2Fweb/merge_requests?state=opened&order_by=updated_at&per_page=50&reviewer_username=kev',
      ),
    ),
    asked.join('\n'),
  )
})

test('a CLI that is not installed is said as such, with no login command to run', async (t) => {
  const project = await repository(t, 'git@github.com:shop/web.git')
  const home = await startHome(t, project, { TRANCHANT_GH: path.join(fakeDir, 'no-gh') })
  const said = await json(await home.fetch('/api/home'))
  assert.equal(said.login.ok, false)
  assert.match(said.login.said, /is not installed, or not on the PATH/)
  assert.equal(said.login.command, undefined)
})
