#!/usr/bin/env node
// report.mjs --review <dir> [--file <report.json>]   (or the report on stdin)
// The runner of a process review publishes one table of its process
// (lib/process.mjs): `{ title, columns, rows: [{ cells, status?, details? }],
// statuses?: { <word>: ok | broken | uncertain | none } }`, the status words
// the process's own. The same title again replaces it. Prints
// `REPORTED <slug>`; an unsound one, or any once the review is not
// `reviewing`, `REPORT_REFUSED <reason>`, exit 2.
import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { textOrStdin } from './lib/cli.mjs'
import { oneLine, statusOf } from './lib/format.mjs'
import { ProcessRefusal, checkReport, writeReport } from './lib/process.mjs'
import { findReview } from './lib/project.mjs'
import { StoreRefusal, createStore } from './lib/store.mjs'

/**
 * @param {string} reason
 * @returns {never}
 */
function refuse(reason) {
  console.log(`REPORT_REFUSED ${oneLine(reason)}`)
  process.exit(2)
}

let parsed
try {
  parsed = parseArgs({
    options: { review: { type: 'string' }, file: { type: 'string' } },
  })
} catch (error) {
  console.error(`report.mjs: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(2)
}
const dir = findReview(parsed.values.review ? ['--review', parsed.values.review] : [])
if (!dir) {
  console.error(
    'usage: report.mjs --review <dir> [--file <report.json>] (or the report on stdin)',
  )
  process.exit(2)
}

const { file } = parsed.values
const text = file
  ? await readFile(file, 'utf8').catch((error) =>
      refuse(
        `cannot read ${file}: ${error instanceof Error ? error.message : String(error)}`,
      ),
    )
  : await textOrStdin(undefined)
if (!text.trim()) refuse('no report given: --file <report.json>, or JSON on stdin')
let raw
try {
  raw = JSON.parse(text)
} catch {
  refuse(`${file ?? 'the report'} is not JSON`)
}

const review = await createStore(dir)
  .readReview()
  .catch((error) =>
    error instanceof StoreRefusal ? refuse(error.message) : Promise.reject(error),
  )
if (statusOf(review) !== 'reviewing')
  refuse(`the review is ${statusOf(review)}, not reviewing`)
try {
  console.log(`REPORTED ${await writeReport(dir, checkReport(raw))}`)
} catch (error) {
  if (!(error instanceof ProcessRefusal)) throw error
  refuse(error.message)
}
