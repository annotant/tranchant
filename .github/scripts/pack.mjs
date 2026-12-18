#!/usr/bin/env node
// pack.mjs <out> (`npm run app:pack`, and the Release workflow)
// Stages the npm package `tranchant` in <out>, to publish from there: the
// command (cli/), and in `plugin/` the app it runs and the plugin its hosts
// load, with the built page. One tree, one version: the package needs no
// plugin installed in Claude Code. Run after `npm run build`.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

/** What the package holds beside its plugin: from cli/, and the license. */
const COMMAND = ['cli/package.json', 'cli/tranchant.mjs', 'cli/README.md', 'LICENSE']
/** The plugin, as the `stable` branch holds it, less what only the repository needs. */
const PLUGIN = [
  '.claude-plugin/plugin.json',
  'LICENSE',
  'agents',
  'hooks',
  'skills/tranchant/SKILL.md',
  'skills/tranchant/scripts',
  'skills/tranchant/page/dist',
  'types',
]

/** @param {string} file @returns {any} */
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))

/**
 * Stages the package of the repository at `root` into `out`, which must be
 * empty or missing. Throws, with what is wrong, when it cannot.
 * @param {string} root
 * @param {string} out
 * @returns {string} The version staged.
 */
export function pack(root, out) {
  if (existsSync(out) && readdirSync(out).length)
    throw new Error(`${out} is not empty: the package is staged in a folder of its own`)
  if (!existsSync(path.join(root, 'skills', 'tranchant', 'page', 'dist', 'page.js')))
    throw new Error('the page is not built: run npm run build first')
  const { version } = readJson(path.join(root, '.claude-plugin', 'plugin.json'))
  const declared = readJson(path.join(root, 'cli', 'package.json')).version
  if (declared !== version)
    throw new Error(`cli/package.json declares ${declared}, plugin.json ${version}`)
  mkdirSync(out, { recursive: true })
  for (const one of COMMAND)
    cpSync(path.join(root, one), path.join(out, path.basename(one)))
  for (const one of PLUGIN)
    cpSync(path.join(root, one), path.join(out, 'plugin', one), { recursive: true })
  return version
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = process.argv[2]
  if (!out) {
    console.error('usage: pack.mjs <out>')
    process.exit(2)
  }
  try {
    const version = pack(ROOT, path.resolve(out))
    console.log(`Staged tranchant ${version} in ${path.resolve(out)}.`)
  } catch (error) {
    console.error(`pack: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }
}
