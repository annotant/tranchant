#!/usr/bin/env node
// add.mjs --review <dir> [--lens <name>] [--origin <px-n | pr>] [--file <finding.json>]   (or the finding on stdin)
// Adds one finding to a review still `reviewing`: checks it as open.mjs
// checks a review's (its id, unique in the review; its line within the
// excerpt or the hunk's new side; its comment, when the review is theirs),
// writes findings/<id>.json with the time it landed, and prints `ADDED <id>`.
// `--lens` names the lens that found it, whatever the finding says: a
// reviewer's hooks require its own. `--origin`, in a process review, the
// agent it comes from (`px-<n>`, or `pr` for the runner's own work), for each
// finding that names no `originAgent` of its own: kept as `originAgent`, and
// `origin`, when the finding says none, worded from it (`<stage> · <what its
// Agent call said it does>`); an agent the process never started is refused.
// The same finding again is accepted silently; another one under the same
// id, an unsound one, or any once the review is complete is refused:
// `ADD_REFUSED <reason>`, exit 2.
// A JSON array adds each of its findings in turn: one `ADDED <id>` or
// `ADD_REFUSED <id>: <reason>` line each (`#<n>`, from 1, for one with no
// id), the sound ones added; exit 2 when any was refused.
import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { textOrStdin } from './lib/cli.mjs'
import { ORIGIN, oneLine } from './lib/format.mjs'
import { readChildren } from './lib/process.mjs'
import { findReview } from './lib/project.mjs'
import { StoreRefusal, createStore } from './lib/store.mjs'

/**
 * @param {string} reason
 * @returns {never}
 */
function refuse(reason) {
  console.log(`ADD_REFUSED ${oneLine(reason)}`)
  process.exit(2)
}

let parsed
try {
  parsed = parseArgs({
    options: {
      review: { type: 'string' },
      file: { type: 'string' },
      lens: { type: 'string' },
      origin: { type: 'string' },
    },
  })
} catch (error) {
  console.error(`add.mjs: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(2)
}
const dir = findReview(parsed.values.review ? ['--review', parsed.values.review] : [])
if (!dir) {
  console.error(
    'usage: add.mjs --review <dir> [--lens <name>] [--origin <px-n | pr>] [--file <finding.json>] (or the finding on stdin)',
  )
  process.exit(2)
}

const review = dir
const { file, lens, origin } = parsed.values
if (origin !== undefined && !ORIGIN.test(origin))
  refuse(`--origin: px-<n>, the agent the finding comes from, or pr for your own work`)
if (origin !== undefined && lens !== 'process')
  refuse(
    '--origin goes with --lens process: a process review names where its findings come from',
  )
const text = file
  ? await readFile(file, 'utf8').catch((error) =>
      refuse(
        `cannot read ${file}: ${error instanceof Error ? error.message : String(error)}`,
      ),
    )
  : await textOrStdin(undefined)
if (!text.trim()) refuse('no finding given: --file <finding.json>, or JSON on stdin')
let finding
try {
  finding = JSON.parse(text)
} catch {
  refuse(`${file ?? 'the finding'} is not JSON`)
}
/** A refusal of one finding: in an array, the others still get their line. */
class OriginRefusal extends Error {}

/** @type {Promise<import('./lib/process.mjs').Child[]> | undefined} */
let children

/**
 * Finding `one` with its lens, and in a process review the agent it comes
 * from: its own `originAgent`, else `--origin`, kept, and `origin`, when it
 * says none, worded from that agent's run file.
 * @param {unknown} one
 */
async function named(one) {
  if (!one || typeof one !== 'object' || Array.isArray(one)) return one
  /** @type {Record<string, unknown>} */
  const given = { ...one, ...(lens !== undefined && { lens }) }
  const agent = given.originAgent ?? origin
  if (agent === undefined) return given
  if (typeof agent !== 'string' || !ORIGIN.test(agent))
    throw new OriginRefusal(
      'originAgent: px-<n>, the agent the finding comes from, or pr for your own work',
    )
  if (lens !== 'process')
    throw new OriginRefusal(
      'an origin goes with --lens process: a process review names where its findings come from',
    )
  const label = await originLabel(agent)
  return {
    ...given,
    originAgent: agent,
    ...(given.origin === undefined && { origin: label }),
  }
}
const store = createStore(review)

if (!Array.isArray(finding)) {
  try {
    const { id } = await store.addFinding(await named(finding))
    console.log(`ADDED ${id}`)
  } catch (error) {
    if (!(error instanceof StoreRefusal || error instanceof OriginRefusal)) throw error
    refuse(error.message)
  }
} else {
  if (!finding.length) refuse('no finding given: the array is empty')
  let refused = false
  for (const [at, one] of finding.entries()) {
    const id = one && typeof one === 'object' && 'id' in one ? one.id : undefined
    const which = typeof id === 'string' && id ? oneLine(id) : `#${at + 1}`
    try {
      const { id: added } = await store.addFinding(await named(one))
      console.log(`ADDED ${added}`)
    } catch (error) {
      // Any other error refuses this one alone: the others still get their line.
      if (!(error instanceof StoreRefusal)) console.error(error)
      const reason = error instanceof Error ? error.message : String(error)
      console.log(`ADD_REFUSED ${which}: ${oneLine(reason)}`)
      refused = true
    }
  }
  if (refused) process.exitCode = 2
}

/**
 * The label the page shows for agent `name`'s finding: its stage and what its
 * Agent call said it does, as its run file has them. A name no agent of the
 * process's has is refused: a typo would file the finding under no stage.
 * @param {string} name
 */
async function originLabel(name) {
  if (name === 'pr') return 'the runner'
  children ??= readChildren(review)
  const all = await children.catch((error) => {
    throw new OriginRefusal(
      `origin ${name}: the process's agents could not be read (${error instanceof Error ? error.message : String(error)})`,
    )
  })
  const child = all.find((one) => one.name === name)
  if (!child)
    throw new OriginRefusal(
      `origin ${name}: no agent of this review's process has that name`,
    )
  const what = child.description ?? name
  return oneLine([child.stage, what].filter(Boolean).join(' · ')).slice(0, 120)
}
