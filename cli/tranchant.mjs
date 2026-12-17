#!/usr/bin/env node
// tranchant [open | stop | install] [options] | --version | --help: Tranchant
// as an app, with no Claude Code session (skills/tranchant/scripts/app.mjs
// says what each does). It runs the installed plugin's app.mjs, never a copy
// of its own: the version that reads the reviews is the one that writes them.
// The plugin is, in this order: TRANCHANT_PLUGIN_ROOT; the tranchant installs
// in Claude Code's list of plugins, the last updated first; the plugin `tranchant install`
// wrote this file from; the folder above this file, in a clone of the
// repository.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Filled in by `tranchant install`.
/** @type {string | undefined} */
const INSTALLED_FROM = undefined
/** @type {string | undefined} */
const INSTALLED_VERSION = undefined

const APP = path.join('skills', 'tranchant', 'scripts', 'app.mjs')
const USAGE = `Usage: tranchant [open] [--project <dir>] [--no-open]
       tranchant stop [--project <dir>]
       tranchant install [--dir <dir>]
       tranchant --version | --help

Opens the app of the folder's project: its open pull or merge requests,
listed with gh or glab. Outside a project, the projects you reach.
It runs the Tranchant plugin Claude Code installed, its newest version.`
const NO_PLUGIN = `tranchant: the Tranchant plugin is not installed. In a terminal:
  claude plugin marketplace add annotant/tranchant#stable
  claude plugin install tranchant@tranchant
or in Claude Code: /plugin marketplace add annotant/tranchant#stable, then /plugin install tranchant@tranchant.`

/** The file's JSON; undefined when it is missing, said when it cannot be read. @param {string} file @returns {unknown} */
function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    const code = field(error, 'code')
    if (code !== 'ENOENT' && code !== 'ENOTDIR') {
      console.error(`tranchant: cannot read ${file}: ${String(field(error, 'message'))}`)
    }
    return undefined
  }
}

/** @param {unknown} value @param {string} key @returns {unknown} */
const field = (value, key) =>
  typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined

/**
 * The tranchant installs Claude Code lists, the last updated first.
 * @returns {string[]}
 */
function installed() {
  const config = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')
  const list = readJson(path.join(config, 'plugins', 'installed_plugins.json'))
  const plugins = field(list, 'plugins')
  /** @type {{ dir: string, at: string }[]} */
  const entries = []
  for (const [name, installs] of Object.entries(
    typeof plugins === 'object' && plugins !== null ? plugins : {},
  )) {
    if (!name.startsWith('tranchant@') || !Array.isArray(installs)) continue
    for (const one of installs) {
      const dir = field(one, 'installPath')
      const at = field(one, 'lastUpdated')
      if (typeof dir === 'string')
        entries.push({ dir, at: typeof at === 'string' ? at : '' })
    }
  }
  return entries.toSorted((a, b) => b.at.localeCompare(a.at)).map((one) => one.dir)
}

const here = path.dirname(fileURLToPath(import.meta.url))

/** The package.json beside this file, when it is the command's: the npm package, or the clone's cli/. */
function ownPackage() {
  const own = path.join(here, 'package.json')
  return existsSync(own) && field(readJson(own), 'name') === 'tranchant' ? own : undefined
}

/** This command's version: its package's, else the plugin's `tranchant install` wrote it from. */
function ownVersion() {
  const own = ownPackage()
  const version = own ? field(readJson(own), 'version') : INSTALLED_VERSION
  return typeof version === 'string' ? version : undefined
}

/** @param {string} dir */
const manifest = (dir) => readJson(path.join(dir, '.claude-plugin', 'plugin.json'))

/** @param {string} dir */
function pluginVersion(dir) {
  const version = field(manifest(dir), 'version')
  return typeof version === 'string' ? version : undefined
}

/** Negative when x.y.z `a` comes before `b`. @param {string} a @param {string} b */
function compare(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map((n) => Number.parseInt(n, 10) || 0))
  for (let i = 0; i < 3; i++) {
    const diff = (x?.[i] ?? 0) - (y?.[i] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

/** @param {string} dir */
function tilde(dir) {
  const home = os.homedir()
  return dir === home || dir.startsWith(home + path.sep)
    ? `~${dir.slice(home.length)}`
    : dir
}

const args = process.argv.slice(2)
if (args.includes('--help') || args.includes('-h')) {
  console.log(USAGE)
  process.exit(0)
}

const above = path.resolve(here, '..')
const root = [
  process.env.TRANCHANT_PLUGIN_ROOT,
  ...installed(),
  INSTALLED_FROM,
  // Only a clone: from npm, the folder above is node_modules, where another package may sit.
  existsSync(path.join(above, '.claude-plugin', 'plugin.json')) &&
  field(manifest(above), 'name') === 'tranchant'
    ? above
    : undefined,
].find(
  (dir) =>
    typeof dir === 'string' && path.isAbsolute(dir) && existsSync(path.join(dir, APP)),
)

if (args.includes('--version') || args.includes('-v')) {
  const mine = ownVersion()
  const command = `tranchant ${mine ?? '(version unknown)'}`
  if (!root) {
    console.log(`${command}, no plugin installed`)
    console.error(NO_PLUGIN)
    process.exit(1)
  }
  const plugin = pluginVersion(root)
  console.log(`${command}, running the plugin ${plugin ?? '(version unknown)'}`)
  console.log(`  ${tilde(root)}`)
  const order = plugin && mine ? compare(plugin, mine) : 0
  if (order < 0) {
    console.log(
      'The plugin is the one that runs. Update it: claude plugin update tranchant@tranchant',
    )
  } else if (order > 0) {
    console.log(
      `The plugin is the one that runs. Update the command: ${ownPackage() ? 'npm install -g tranchant' : 'tranchant install'}`,
    )
  }
  process.exit(0)
}

if (!root) {
  console.error(NO_PLUGIN)
  process.exit(1)
}
const ran = spawnSync(process.execPath, [path.join(root, APP), ...args], {
  stdio: 'inherit',
})
if (ran.error)
  console.error(`tranchant: cannot run ${path.join(root, APP)}: ${ran.error.message}`)
if (ran.signal) process.kill(process.pid, ran.signal)
process.exit(ran.status ?? 1)
