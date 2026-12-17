#!/usr/bin/env node
// app.mjs [open] [--project <dir>] [--no-open] | stop [--project <dir>] | install [--dir <bin>]
// (the launcher answers --version and --help itself)
// The `tranchant` command (cli/tranchant.mjs runs this file of the installed
// plugin): Tranchant as an app, with no Claude Code session.
// - open (the default): the app of the project the folder belongs to, or
//   outside a checkout, of the folder itself, which lists the user's
//   projects. One already running (lib/apps.mjs) is opened again; else home.mjs
//   --standalone starts, detached from the terminal, its output in the app's
//   log, and the browser opens on it once it says READY.
// - stop: stops the project's app.
// - install: writes the `tranchant` command into `--dir` (~/.local/bin), for
//   a machine without the npm package: the launcher, told which plugin it
//   came from.
// Prints prose for a person; exits 1 when it could not do what was asked.
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { appFile, appLog, appUrl, readApp } from './lib/apps.mjs'
import { PLUGIN_ROOT, PLUGIN_VERSION, SKILL_DIR } from './lib/project.mjs'

const START_MS = 15_000
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    project: { type: 'string' },
    'no-open': { type: 'boolean' },
    dir: { type: 'string' },
  },
})
const action = positionals[0] ?? 'open'

/** @param {string} words @returns {never} */
function fail(words) {
  console.error(`tranchant: ${words}`)
  process.exit(1)
}

/**
 * The git repository `dir` is in: the project, as the hooks name it; else
 * `dir`, whose app lists the user's projects. Any other failure of git (not
 * installed, a folder it does not trust) is said, not read as no checkout.
 * @param {string} dir
 */
function projectOf(dir) {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim()
  } catch (error) {
    const stderr =
      typeof error === 'object' && error !== null && 'stderr' in error
        ? error.stderr
        : undefined
    const said = typeof stderr === 'string' ? stderr.trim() : ''
    if (/not a git repository/i.test(said)) return dir
    return fail(`git cannot read ${dir}: ${said.split('\n')[0] || String(error)}`)
  }
}

/** Whether the app on `port` answers as the project's. @param {number} port @param {string} project */
async function answers(port, project) {
  try {
    const response = await fetch(`${appUrl(port)}/api/health`, {
      signal: AbortSignal.timeout(2000),
    })
    /** @type {unknown} */
    const health = await response.json()
    return (
      response.ok &&
      typeof health === 'object' &&
      health !== null &&
      'home' in health &&
      health.home === project
    )
  } catch {
    return false
  }
}

/** Opens `url` in the person's browser; TRANCHANT_BROWSER names another program (the tests'). @param {string} url */
function browse(url) {
  const custom = process.env.TRANCHANT_BROWSER
  const [command, args] = custom
    ? [custom, [url]]
    : process.platform === 'darwin'
      ? ['open', [url]]
      : process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '', url]]
        : ['xdg-open', [url]]
  const child = spawn(command, args, { stdio: 'ignore', detached: true })
  child.on('error', () => console.error(`tranchant: open ${url} in your browser`))
  child.unref()
}

/** The first line the app wrote in its log, once there is one. @param {string} log */
async function firstLine(log) {
  const deadline = Date.now() + START_MS
  while (Date.now() < deadline) {
    const said = await readFile(log, 'utf8').catch(() => '')
    const line = said.split('\n').find((one) => /^[A-Z_]+( |$)/.test(one))
    if (line) return line
    await sleep(100)
  }
  return undefined
}

async function open() {
  const project = projectOf(path.resolve(values.project ?? process.cwd()))
  const running = await readApp(project)
  if (running && (await answers(running.port, project))) {
    const url = appUrl(running.port)
    console.log(`Tranchant is already open for ${project}: ${url}`)
    if (!values['no-open']) browse(url)
    return
  }
  const log = appLog(project)
  mkdirSync(path.dirname(log), { recursive: true })
  const out = openSync(log, 'w')
  const child = spawn(
    process.execPath,
    [path.join(SKILL_DIR, 'scripts', 'home.mjs'), '--project', project, '--standalone'],
    { cwd: project, detached: true, stdio: ['ignore', out, out] },
  )
  child.unref()
  const line = await firstLine(log)
  const ready = /^READY (\S+)/.exec(line ?? '')?.[1]
  if (!ready)
    fail(line ? `the app did not start: ${line}` : `the app did not start: see ${log}`)
  console.log(`Tranchant is open for ${project}: ${ready}`)
  console.log(
    'It stops by itself 30 minutes after its page is closed; `tranchant stop` stops it now.',
  )
  if (!values['no-open']) browse(ready)
}

async function stop() {
  const project = projectOf(path.resolve(values.project ?? process.cwd()))
  const running = await readApp(project)
  if (!running) return console.log(`Tranchant is not open for ${project}.`)
  try {
    process.kill(running.pid, 'SIGTERM')
  } catch {
    // Gone already: only its record was left.
  }
  await rm(appFile(project), { force: true })
  console.log(`Tranchant stopped for ${project}.`)
}

function install() {
  const dir = path.resolve(values.dir ?? path.join(os.homedir(), '.local', 'bin'))
  const launcher = readFileSync(path.join(PLUGIN_ROOT, 'cli', 'tranchant.mjs'), 'utf8')
  // Its last resort when Claude Code's list of plugins has no tranchant: the plugin it came from.
  const marked = launcher.replace(
    /^const INSTALLED_FROM = undefined$/m,
    `const INSTALLED_FROM = ${JSON.stringify(PLUGIN_ROOT)}`,
  )
  if (marked === launcher) fail('the launcher has no INSTALLED_FROM line to fill in')
  // `tranchant --version` names it: the launcher has no package.json beside it here.
  const versioned = marked.replace(
    /^const INSTALLED_VERSION = undefined$/m,
    `const INSTALLED_VERSION = ${JSON.stringify(PLUGIN_VERSION)}`,
  )
  if (versioned === marked) fail('the launcher has no INSTALLED_VERSION line to fill in')
  const file = path.join(dir, 'tranchant')
  mkdirSync(dir, { recursive: true })
  writeFileSync(file, versioned)
  chmodSync(file, 0o755)
  console.log(`Installed ${file}.`)
  const onPath = (process.env.PATH ?? '').split(path.delimiter).includes(dir)
  console.log(
    onPath
      ? 'Run `tranchant` in a folder of a project to open its app.'
      : `${dir} is not on your PATH: add it, then run \`tranchant\` in a folder of a project.`,
  )
}

if (action === 'open') await open()
else if (action === 'stop') await stop()
else if (action === 'install') install()
else
  fail(
    `no command ${action}: tranchant [--project <dir>] [--no-open], tranchant stop, tranchant install [--dir <bin>]`,
  )
