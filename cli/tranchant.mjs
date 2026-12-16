#!/usr/bin/env node
// tranchant [open | stop | install] [options]: Tranchant as an app, with no
// Claude Code session (skills/tranchant/scripts/app.mjs says what each does).
// It runs the installed plugin's app.mjs, never a copy of its own: the
// version that reads the reviews is the one that writes them. The plugin is,
// in this order: TRANCHANT_PLUGIN_ROOT; the newest tranchant in Claude
// Code's list of installed plugins; the plugin `tranchant install` wrote this
// file from; the folder above this file, in a clone of the repository.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Filled in by `tranchant install`.
const INSTALLED_FROM = undefined

const APP = path.join('skills', 'tranchant', 'scripts', 'app.mjs')

/** The newest tranchant Claude Code installed, as its list names it. */
function installed() {
  const config = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')
  let list
  try {
    list = JSON.parse(
      readFileSync(path.join(config, 'plugins', 'installed_plugins.json'), 'utf8'),
    )
  } catch {
    return undefined
  }
  const entries = Object.entries(list?.plugins ?? {})
    .filter(([name]) => name.startsWith('tranchant@'))
    .flatMap(([, installs]) => (Array.isArray(installs) ? installs : []))
    .filter((one) => typeof one?.installPath === 'string')
    .toSorted((a, b) => String(b.lastUpdated).localeCompare(String(a.lastUpdated)))
  return entries[0]?.installPath
}

const here = path.dirname(fileURLToPath(import.meta.url))
const root = [
  process.env.TRANCHANT_PLUGIN_ROOT,
  installed(),
  INSTALLED_FROM,
  path.resolve(here, '..'),
].find(
  (dir) =>
    typeof dir === 'string' && path.isAbsolute(dir) && existsSync(path.join(dir, APP)),
)

if (!root) {
  console.error(
    'tranchant: the Tranchant plugin is not installed. In Claude Code: ' +
      '/plugin marketplace add annotant/tranchant, then /plugin install tranchant@tranchant.',
  )
  process.exit(1)
}
const ran = spawnSync(
  process.execPath,
  [path.join(root, APP), ...process.argv.slice(2)],
  {
    stdio: 'inherit',
  },
)
process.exit(ran.status ?? 1)
