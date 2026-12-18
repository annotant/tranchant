// How the app that runs was installed, and what it would update to. From
// npm, the plugin sits in the package's `plugin/` (.github/scripts/pack.mjs);
// anywhere else it runs from a clone, or from Claude Code's cache in a
// session, and is not the app's to update.
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PLUGIN_ROOT } from './project.mjs'

const PACKAGE = 'tranchant'
/** `npm view` past this says nothing. */
const VIEW_MS = 15_000
/** How long what npm said its latest is stands. */
const LATEST_MS = 60 * 60_000

/** `npm`, or TRANCHANT_NPM's program (the tests'). */
export const npmProgram = () => process.env.TRANCHANT_NPM || 'npm'

/** @param {string} file @returns {any} */
function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return undefined
  }
}

/** The npm package this app runs from, its folder; undefined from a clone or a plugin cache. */
export function packageDir() {
  const dir = path.dirname(PLUGIN_ROOT)
  return path.basename(PLUGIN_ROOT) === 'plugin' &&
    readJson(path.join(dir, 'package.json'))?.name === PACKAGE
    ? dir
    : undefined
}

/** The version the plugin at `root` declares now, on disk. @param {string} [root] @returns {string | undefined} */
export function versionOnDisk(root = PLUGIN_ROOT) {
  const version = readJson(path.join(root, '.claude-plugin', 'plugin.json'))?.version
  return typeof version === 'string' ? version : undefined
}

/** Negative when x.y.z `a` comes before `b`. @param {string} a @param {string} b */
export function compareVersions(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map((n) => Number.parseInt(n, 10) || 0))
  for (let i = 0; i < 3; i++) {
    const diff = (x?.[i] ?? 0) - (y?.[i] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

/** @type {{ at: number, version: string | undefined } | undefined} */
let asked

/**
 * The latest version npm has of the package, asked at most once an hour;
 * undefined when npm does not say (offline, not installed, never published).
 * @param {{ fresh?: boolean }} [options]
 * @returns {Promise<string | undefined>}
 */
export async function latestRelease({ fresh = false } = {}) {
  if (!fresh && asked && Date.now() - asked.at < LATEST_MS) return asked.version
  const version = await new Promise((resolve) => {
    execFile(
      npmProgram(),
      ['view', PACKAGE, 'version'],
      { timeout: VIEW_MS },
      (error, stdout) => {
        const said = stdout.trim()
        resolve(!error && /^\d+\.\d+\.\d+$/.test(said) ? said : undefined)
      },
    )
  })
  asked = { at: Date.now(), version }
  return version
}

/**
 * The Tranchant plugins Claude Code installed, the last updated first: what
 * `/tranchant` runs in a session, never what the app runs.
 * @returns {{ id: string, dir: string, version?: string }[]}
 */
export function installedPlugins() {
  const config = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')
  const plugins = readJson(
    path.join(config, 'plugins', 'installed_plugins.json'),
  )?.plugins
  /** @type {{ id: string, dir: string, at: string }[]} */
  const entries = []
  for (const [id, installs] of Object.entries(
    typeof plugins === 'object' && plugins !== null ? plugins : {},
  )) {
    if (!id.startsWith(`${PACKAGE}@`) || !Array.isArray(installs)) continue
    for (const one of installs) {
      if (typeof one?.installPath === 'string')
        entries.push({
          id,
          dir: one.installPath,
          at: typeof one.lastUpdated === 'string' ? one.lastUpdated : '',
        })
    }
  }
  return entries
    .toSorted((a, b) => b.at.localeCompare(a.at))
    .map(({ id, dir }) => {
      const version = versionOnDisk(dir)
      return { id, dir, ...(version && { version }) }
    })
}
