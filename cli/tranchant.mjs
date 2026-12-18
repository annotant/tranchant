#!/usr/bin/env node
// tranchant [open | stop | update] [options] | --version | --help: Tranchant
// as an app (skills/tranchant/scripts/app.mjs says what each does). It runs
// the app it ships with and no other: from npm, the one in the package's
// plugin/ (.github/scripts/pack.mjs); in a clone, the repository's. What
// Claude Code installed never decides which app runs.
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const APP = path.join('skills', 'tranchant', 'scripts', 'app.mjs')
const here = path.dirname(fileURLToPath(import.meta.url))

/** Whether `dir` holds Tranchant: its manifest, and its app. @param {string} dir */
function isTranchant(dir) {
  try {
    const manifest = JSON.parse(
      readFileSync(path.join(dir, '.claude-plugin', 'plugin.json'), 'utf8'),
    )
    return manifest?.name === 'tranchant' && existsSync(path.join(dir, APP))
  } catch {
    return false
  }
}

// The clone's is checked by name: from npm, the folder above is node_modules.
const root = [path.join(here, 'plugin'), path.resolve(here, '..')].find(isTranchant)
if (!root) {
  console.error(
    `tranchant: its app is missing beside ${here}: install it again (npm install -g tranchant)`,
  )
  process.exit(1)
}
await import(pathToFileURL(path.join(root, APP)).href)
