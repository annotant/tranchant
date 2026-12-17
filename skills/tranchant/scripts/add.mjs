#!/usr/bin/env node
// add.mjs --review <dir> [--lens <name>] [--origin <px-n | pr>] [--file <finding.json>]   (or the finding on stdin)
// Adds one finding to a review still `reviewing`: checks it as open.mjs
// checks a review's (its id, unique in the review; its line within the
// excerpt or the hunk's new side; its comment, when the review is theirs),
// writes findings/<id>.json with the time it landed, and prints `ADDED <id>`.
// `--lens` names the lens that found it, whatever the finding says: a
// reviewer's hooks require its own. `--origin`, in a process review, the
// agent it comes from (`px-<n>`, or `pr` for the runner's own work): kept as
// `originAgent`, and `origin`, when the finding says none, worded from it
// (`<stage> · <what its Agent call said it does>`).
// The same finding again is accepted silently; another one under the same
// id, an unsound one, or any once the review is complete is refused:
// `ADD_REFUSED <reason>`, exit 2.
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
if (
  lens !== undefined &&
  finding &&
  typeof finding === 'object' &&
  !Array.isArray(finding)
)
  finding = { ...finding, lens }
if (
  origin !== undefined &&
  finding &&
  typeof finding === 'object' &&
  !Array.isArray(finding)
) {
  const label = await originLabel(dir, origin)
  finding = {
    ...finding,
    originAgent: origin,
    ...(finding.origin === undefined && { origin: label }),
  }
}

try {
  const { id } = await createStore(dir).addFinding(finding)
  console.log(`ADDED ${id}`)
} catch (error) {
  if (!(error instanceof StoreRefusal)) throw error
  refuse(error.message)
}

/**
 * The label the page shows for agent `name`'s finding: its stage and what its
 * Agent call said it does, as its run file has them. A name no agent of the
 * process's has is refused: a typo would file the finding under no stage.
 * @param {string} review
 * @param {string} name
 */
async function originLabel(review, name) {
  if (name === 'pr') return 'the runner'
  const children = await readChildren(review).catch((error) =>
    refuse(
      `--origin ${name}: the process's agents could not be read (${error instanceof Error ? error.message : String(error)})`,
    ),
  )
  const child = children.find((one) => one.name === name)
  if (!child)
    return refuse(`--origin ${name}: no agent of this review's process has that name`)
  const what = child.description ?? name
  return oneLine([child.stage, what].filter(Boolean).join(' · ')).slice(0, 120)
}
