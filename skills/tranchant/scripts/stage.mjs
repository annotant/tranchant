#!/usr/bin/env node
// stage.mjs --review <dir> <start|end> <name> [--expect <n>]
// The runner of a process review says a stage of its process starts or
// ends (lib/process.mjs): the agents it starts meanwhile belong to that
// stage, and the page shows where the process stands. A stage started
// again runs again; `--expect`, on a start, how many agents it starts.
// Prints `STAGE_STARTED <name>` or `STAGE_ENDED <name>`; a stage ended
// unstarted or twice, an 81st, a name that is not one line of 160
// characters, a bad `--expect`, an unreadable stages.json, or any once the
// review is not `reviewing`, `STAGE_REFUSED <reason>`, exit 2.
import { parseArgs } from 'node:util'
import { oneLine, statusOf } from './lib/format.mjs'
import { ProcessRefusal, moveStage } from './lib/process.mjs'
import { findReview } from './lib/project.mjs'
import { StoreRefusal, createStore } from './lib/store.mjs'

const USAGE = 'usage: stage.mjs --review <dir> <start|end> <name> [--expect <n>]'

/**
 * @param {string} reason
 * @returns {never}
 */
function refuse(reason) {
  console.log(`STAGE_REFUSED ${oneLine(reason)}`)
  process.exit(2)
}

let parsed
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: { review: { type: 'string' }, expect: { type: 'string' } },
  })
} catch (error) {
  console.error(`stage.mjs: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(2)
}
const dir = findReview(parsed.values.review ? ['--review', parsed.values.review] : [])
const [how, ...words] = parsed.positionals
const name = words.join(' ').trim()
if (!dir || (how !== 'start' && how !== 'end') || !name) {
  console.error(USAGE)
  process.exit(2)
}
const expectWord = parsed.values.expect
const expect = expectWord === undefined ? undefined : Number(expectWord)
if (expectWord !== undefined && !/^\d+$/.test(expectWord.trim()))
  refuse('--expect: a whole number of agents')

const review = await createStore(dir)
  .readReview()
  .catch((error) =>
    error instanceof StoreRefusal ? refuse(error.message) : Promise.reject(error),
  )
if (statusOf(review) !== 'reviewing')
  refuse(`the review is ${statusOf(review)}, not reviewing`)
try {
  await moveStage(dir, how, name, expect)
  console.log(`${how === 'start' ? 'STAGE_STARTED' : 'STAGE_ENDED'} ${oneLine(name)}`)
} catch (error) {
  if (!(error instanceof ProcessRefusal)) throw error
  refuse(error.message)
}
