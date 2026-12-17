#!/usr/bin/env node
// brief.mjs --review <dir>   (the brief, Markdown, on stdin)
// The runner of a process review writes the brief its process shares with
// its agents to process/brief.md (lib/process.mjs), and names that file in
// each agent's prompt. Written again, it is replaced. Prints
// `BRIEF_WRITTEN <file>`; an empty or too long one, or any once the review
// is not `reviewing`, `BRIEF_REFUSED <reason>`, exit 2.
import { parseArgs } from 'node:util'
import { textOrStdin } from './lib/cli.mjs'
import { oneLine, statusOf } from './lib/format.mjs'
import { ProcessRefusal, writeBrief } from './lib/process.mjs'
import { findReview } from './lib/project.mjs'
import { StoreRefusal, createStore } from './lib/store.mjs'

/**
 * @param {string} reason
 * @returns {never}
 */
function refuse(reason) {
  console.log(`BRIEF_REFUSED ${oneLine(reason)}`)
  process.exit(2)
}

let parsed
try {
  parsed = parseArgs({ options: { review: { type: 'string' } } })
} catch (error) {
  console.error(`brief.mjs: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(2)
}
const dir = findReview(parsed.values.review ? ['--review', parsed.values.review] : [])
if (!dir) {
  console.error('usage: brief.mjs --review <dir> (the brief, Markdown, on stdin)')
  process.exit(2)
}

const text = await textOrStdin(undefined)
const review = await createStore(dir)
  .readReview()
  .catch((error) =>
    error instanceof StoreRefusal ? refuse(error.message) : Promise.reject(error),
  )
if (statusOf(review) !== 'reviewing')
  refuse(`the review is ${statusOf(review)}, not reviewing`)
try {
  console.log(`BRIEF_WRITTEN ${await writeBrief(dir, text)}`)
} catch (error) {
  if (!(error instanceof ProcessRefusal)) throw error
  refuse(error.message)
}
