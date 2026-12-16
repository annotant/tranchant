#!/usr/bin/env node
// app-link.mjs [--dir <bin>] [--no-build] | --remove [--dir <bin>]
// (`npm run app:link`, `npm run app:unlink`)
// Tries the app from this clone: builds the page, then writes a
// `tranchant-dev` command into --dir (~/.local/bin) that runs this clone's
// launcher with TRANCHANT_PLUGIN_ROOT set to the clone, since the launcher
// otherwise runs the plugin Claude Code installed first. A name of its own:
// an installed `tranchant` stays as it is, and nothing in the clone changes.
// --remove takes away a `tranchant-dev` this script wrote, never another file.
// macOS and Linux: the command is a shell script. Run from anywhere.
import { spawnSync } from 'node:child_process'
import {
  closeSync,
  constants,
  fchmodSync,
  ftruncateSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const COMMAND = 'tranchant-dev'
/** The line that marks a command this script wrote: --remove takes away no other file. */
const MARK = `# ${COMMAND}: written by npm run app:link`

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

/** `text` as one word of a POSIX shell, whatever it holds. @param {string} text */
export const quoted = (text) => `'${text.replaceAll("'", `'\\''`)}'`

/**
 * The `tranchant-dev` command for the clone at `root`, run by `node`.
 * @param {string} root
 * @param {string} node
 */
export function commandText(root, node) {
  // Quoted, a path is one word; in the comment line, a line break would start a command.
  if (/[\r\n]/.test(root) || /[\r\n]/.test(node))
    throw new Error(
      `a path with a line break cannot go in a shell script: ${JSON.stringify(root)}`,
    )
  return [
    '#!/bin/sh',
    MARK,
    `# The app from the clone at ${root}; \`npm run app:unlink\` there removes it.`,
    `TRANCHANT_PLUGIN_ROOT=${quoted(root)} exec ${quoted(node)} ${quoted(path.join(root, 'cli', 'tranchant.mjs'))} "$@"`,
    '',
  ].join('\n')
}

/** @param {string} words @returns {never} */
function fail(words) {
  console.error(`app-link: ${words}`)
  process.exit(1)
}

/** Whether `dir` is one of PATH's folders. @param {string} dir */
const onPath = (dir) =>
  (process.env.PATH ?? '')
    .split(path.delimiter)
    .some((one) => one && path.resolve(one) === dir)

/** Whether `text` is a command this script wrote. @param {string} text */
const ours = (text) => text.split('\n')[1] === MARK

/** @param {unknown} error */
const codeOf = (error) =>
  error && typeof error === 'object' && 'code' in error ? error.code : undefined

/** The file's text; undefined when there is none. @param {string} file */
function textOf(file) {
  try {
    return readFileSync(file, 'utf8')
  } catch (error) {
    if (codeOf(error) === 'ENOENT') return undefined
    throw error
  }
}

/**
 * Writes `text` into `file` through the one descriptor it reads, so the file
 * checked is the file written: a new one, or one this script wrote. A link
 * in its place is refused, never followed.
 * @param {string} file
 * @param {string} text
 */
function writeOurs(file, text) {
  const fd = openSync(
    file,
    constants.O_RDWR | constants.O_CREAT | constants.O_NOFOLLOW,
    0o755,
  )
  try {
    const before = readFileSync(fd, 'utf8')
    if (before && !ours(before))
      fail(`${file} is there and was not written by npm run app:link: left as it is`)
    ftruncateSync(fd, 0)
    writeSync(fd, text, 0)
    fchmodSync(fd, 0o755)
  } finally {
    closeSync(fd)
  }
}

function main() {
  const { values } = parseArgs({
    options: {
      dir: { type: 'string' },
      remove: { type: 'boolean' },
      'no-build': { type: 'boolean' },
    },
  })
  if (process.platform === 'win32')
    fail(
      `${COMMAND} is a shell script: on Windows, run node cli/tranchant.mjs with TRANCHANT_PLUGIN_ROOT set to this clone`,
    )
  const dir = path.resolve(values.dir ?? path.join(os.homedir(), '.local', 'bin'))
  const file = path.join(dir, COMMAND)
  const found = textOf(file)
  if (values.remove) {
    if (found === undefined)
      return console.log(`No ${COMMAND} in ${dir}: nothing to remove.`)
    if (!ours(found)) fail(`${file} was not written by npm run app:link: left as it is`)
    rmSync(file)
    return console.log(`Removed ${file}.`)
  }
  // Said before the build; writeOurs checks again on the file it writes.
  if (found !== undefined && !ours(found))
    fail(`${file} is there and was not written by npm run app:link: left as it is`)
  if (!values['no-build']) {
    const built = spawnSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'inherit' })
    if (built.status !== 0) fail('the page did not build: run npm ci first')
  }
  mkdirSync(dir, { recursive: true })
  writeOurs(file, commandText(ROOT, process.execPath))
  console.log(`Wrote ${file}: \`${COMMAND}\` runs the app from ${ROOT}.`)
  console.log(
    `Run it in a folder of a project, or anywhere for your projects. \`npm run app:unlink\` removes it.`,
  )
  if (!onPath(dir)) console.log(`${dir} is not on your PATH: add it, or run ${file}.`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main()
