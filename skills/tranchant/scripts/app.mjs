#!/usr/bin/env node
// app.mjs [open] [--project <dir>] [--no-open] | stop [--project <dir>] | update | handover | --version | --help
// The `tranchant` command (cli/tranchant.mjs runs this file of its own
// package, or of its clone): Tranchant as an app, with no Claude Code
// session and no plugin installed. The app's version is this code's.
// - open (the default): the app of the project the folder belongs to, or
//   outside a checkout, of the folder itself, which lists the user's
//   projects. One already running (lib/apps.mjs) is opened again when it is
//   this Tranchant; another version, or another copy, is replaced on its
//   port. Else home.mjs --standalone starts, detached from the terminal, its
//   output in the app's log, and the browser opens on it once it says READY.
// - stop: stops the project's app.
// - update: from npm, installs the latest package, hands every running app
//   over to it, then brings the plugin Claude Code installed, if any, to
//   that release.
// - handover: every running app of another Tranchant than this code is
//   replaced by this one, on its port (what `update` runs, as the new code).
// Prints prose for a person; exits 1 when it could not do what was asked.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, openSync } from 'node:fs'
import { readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { appFile, appLog, appUrl, listApps, readApp } from './lib/apps.mjs'
import { alive } from './lib/filelock.mjs'
import { IDENTITY, sameIdentity, SKILL_DIR } from './lib/project.mjs'
import {
  compareVersions,
  installedPlugins,
  latestRelease,
  npmProgram,
  packageDir,
  versionOnDisk,
} from './lib/release.mjs'

const START_MS = 15_000
const STOP_MS = 5000
const USAGE = `Usage: tranchant [open] [--project <dir>] [--no-open]
       tranchant stop [--project <dir>]
       tranchant update
       tranchant --version | --help

Opens the app of the folder's project: its open pull or merge requests,
listed with gh or glab. Outside a project, the projects you reach.
A review runs in a background Claude Code session, on the app's own plugin:
none has to be installed.`

/** @param {string} words @returns {never} */
function fail(words) {
  console.error(`tranchant: ${words}`)
  process.exit(1)
}

const { values, positionals } = (() => {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        project: { type: 'string' },
        'no-open': { type: 'boolean' },
        version: { type: 'boolean', short: 'v' },
        help: { type: 'boolean', short: 'h' },
      },
    })
  } catch (error) {
    return fail(`${error instanceof Error ? error.message : String(error)}\n${USAGE}`)
  }
})()
const action = positionals[0] ?? 'open'

/** @param {string} dir */
function tilde(dir) {
  const home = os.homedir()
  return dir === home || dir.startsWith(home + path.sep)
    ? `~${dir.slice(home.length)}`
    : dir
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

/**
 * The Tranchant that answers on `port` as the project's app, or undefined
 * when none does.
 * @param {number} port
 * @param {string} project
 * @returns {Promise<{ version?: string, root?: string } | undefined>}
 */
async function answers(port, project) {
  try {
    const response = await fetch(`${appUrl(port)}/api/health`, {
      signal: AbortSignal.timeout(2000),
    })
    /** @type {any} */
    const health = await response.json()
    if (!response.ok || health?.home !== project) return undefined
    return {
      ...(typeof health.version === 'string' && { version: health.version }),
      ...(typeof health.root === 'string' && { root: health.root }),
    }
  } catch {
    return undefined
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

/**
 * Starts the project's app, detached, on `port` when it is free: its url,
 * or what it said instead of READY.
 * @param {string} project
 * @param {number} [port]
 * @returns {Promise<{ url: string } | { said: string }>}
 */
async function start(project, port) {
  if (!existsSync(project)) return { said: `${project} is not there` }
  const log = appLog(project)
  mkdirSync(path.dirname(log), { recursive: true })
  const out = openSync(log, 'w')
  const child = spawn(
    process.execPath,
    [path.join(SKILL_DIR, 'scripts', 'home.mjs'), '--project', project, '--standalone'],
    {
      cwd: project,
      detached: true,
      stdio: ['ignore', out, out],
      env: { ...process.env, ...(port && { TRANCHANT_PORT: String(port) }) },
    },
  )
  child.unref()
  const line = await firstLine(log)
  const url = /^READY (\S+)/.exec(line ?? '')?.[1]
  if (url) return { url }
  // Taken since the app it replaces left it: any port will do.
  if (port && line?.startsWith('PORT_BUSY')) return start(project)
  return { said: line ?? `see ${log}` }
}

/** Stops the app `pid` and waits until it is gone. @param {number} pid */
async function end(pid) {
  try {
    process.kill(pid, 'SIGTERM')
  } catch {
    return true
  }
  const deadline = Date.now() + STOP_MS
  while (alive(pid) && Date.now() < deadline) await sleep(50)
  return !alive(pid)
}

/**
 * Replaces the running app of `project` by this Tranchant, on its port, so
 * its page finds it again where it was.
 * @param {import('./lib/apps.mjs').App} running
 */
async function replace(running) {
  if (!(await end(running.pid)))
    return { said: `the app that runs (pid ${running.pid}) did not stop` }
  await rm(appFile(running.project), { force: true })
  return start(running.project, running.port)
}

/** @param {{ version?: string, root?: string }} from */
const moved = (from) =>
  from.version === IDENTITY.version
    ? `now runs from ${tilde(IDENTITY.root)}`
    : `${from.version ?? 'an older version'} → ${IDENTITY.version}`

async function open() {
  const project = projectOf(path.resolve(values.project ?? process.cwd()))
  const running = await readApp(project)
  const health = running && (await answers(running.port, project))
  /** @type {{ url: string } | { said: string }} */
  let started
  if (running && health && (running.newer || sameIdentity(health, IDENTITY))) {
    const url = appUrl(running.port)
    console.log(`Tranchant is already open for ${project}: ${url}`)
    if (running.newer)
      console.log(
        `A newer Tranchant runs it (${health.version ?? 'version unknown'}), this command is ${IDENTITY.version}: \`tranchant update\` updates it.`,
      )
    if (!values['no-open']) browse(url)
    return
  }
  if (running && health) {
    started = await replace(running)
    if ('url' in started) console.log(`Tranchant updated: ${moved(health)}.`)
  } else started = await start(project)
  if (!('url' in started)) fail(`the app did not start: ${started.said}`)
  console.log(`Tranchant is open for ${project}: ${started.url}`)
  console.log(
    'It stops by itself 30 minutes after its page is closed; `tranchant stop` stops it now.',
  )
  if (!values['no-open']) browse(started.url)
}

async function stop() {
  const named = path.resolve(values.project ?? process.cwd())
  // A folder that is gone names its own app: git has nothing to say of it.
  const project = existsSync(named) ? projectOf(named) : named
  const running = await readApp(project)
  if (!running) return console.log(`Tranchant is not open for ${project}.`)
  await end(running.pid)
  await rm(appFile(project), { force: true })
  console.log(`Tranchant stopped for ${project}.`)
}

async function handover() {
  let failed = false
  for (const running of await listApps()) {
    const health = await answers(running.port, running.project)
    if (!health || running.newer || sameIdentity(health, IDENTITY)) continue
    if (!existsSync(running.project)) {
      await end(running.pid)
      await rm(appFile(running.project), { force: true })
      console.log(`Tranchant for ${running.project}: stopped, its folder is gone`)
      continue
    }
    const started = await replace(running)
    if ('url' in started)
      console.log(`Tranchant for ${running.project}: ${moved(health)}, on ${started.url}`)
    else {
      failed = true
      console.error(
        `tranchant: the app of ${running.project} did not start again: ${started.said}`,
      )
    }
  }
  if (failed) process.exit(1)
}

/** Runs `program` in this terminal; whether it ended well. @param {string} program @param {string[]} args */
function runs(program, args) {
  console.log(`$ ${path.basename(program)} ${args.join(' ')}`)
  const ran = spawnSync(program, args, { stdio: 'inherit' })
  if (ran.error) console.error(`tranchant: cannot run ${program}: ${ran.error.message}`)
  return ran.status === 0
}

/** Brings the plugin Claude Code installed, if any, to `version`: what `/tranchant` runs in a session. @param {string} version */
function updatePlugin(version) {
  const claude = process.env.TRANCHANT_CLAUDE || 'claude'
  const seen = new Set()
  for (const plugin of installedPlugins()) {
    if (seen.has(plugin.id) || plugin.version === version) continue
    seen.add(plugin.id)
    const marketplace = plugin.id.slice(plugin.id.indexOf('@') + 1)
    console.log(
      `Claude Code's plugin ${plugin.id} is at ${plugin.version ?? 'an unknown version'}:`,
    )
    const done =
      runs(claude, ['plugin', 'marketplace', 'update', marketplace]) &&
      runs(claude, ['plugin', 'update', plugin.id])
    if (!done)
      console.error(
        `tranchant: ${plugin.id} was not updated: the app runs without it, /tranchant in a session keeps its version`,
      )
  }
}

async function update() {
  const dir = packageDir()
  if (!dir) {
    console.log(
      `This tranchant runs from ${tilde(IDENTITY.root)}, not from npm: update that folder (git pull, then npm run build).`,
    )
    return handover()
  }
  if (!runs(npmProgram(), ['install', '-g', 'tranchant@latest']))
    fail('npm did not install the latest tranchant')
  const now = versionOnDisk()
  const latest = await latestRelease({ fresh: true })
  if (now && latest && compareVersions(now, latest) < 0)
    fail(
      `npm installed tranchant ${latest} elsewhere: this command, in ${tilde(dir)}, is still ${now}. Update it the way it was installed.`,
    )
  console.log(
    now === IDENTITY.version
      ? `tranchant ${IDENTITY.version} is the latest.`
      : `tranchant ${IDENTITY.version} → ${now ?? 'unknown'}.`,
  )
  // The code on disk is the new one: this process still holds the old.
  const handed = spawnSync(
    process.execPath,
    [fileURLToPath(import.meta.url), 'handover'],
    {
      stdio: 'inherit',
    },
  )
  if (now) updatePlugin(now)
  if (handed.status !== 0) process.exit(1)
}

function sayVersion() {
  console.log(`tranchant ${IDENTITY.version}`)
  console.log(`  ${tilde(IDENTITY.root)}`)
  const [plugin] = installedPlugins()
  console.log(
    plugin
      ? `Claude Code's plugin, for /tranchant in a session: ${plugin.id} ${plugin.version ?? '(version unknown)'}. The app runs its own, never that one.`
      : 'Claude Code has no Tranchant plugin installed: the app needs none; /tranchant in a session does.',
  )
  if (plugin?.version && plugin.version !== IDENTITY.version)
    console.log(
      compareVersions(plugin.version, IDENTITY.version) < 0
        ? `\`claude plugin update ${plugin.id}\` brings it to this release.`
        : '`tranchant update` brings the app to the latest release.',
    )
}

if (values.help) console.log(USAGE)
else if (values.version) sayVersion()
else if (action === 'open') await open()
else if (action === 'stop') await stop()
else if (action === 'update') await update()
else if (action === 'handover') await handover()
else fail(`no command ${action}\n${USAGE}`)
