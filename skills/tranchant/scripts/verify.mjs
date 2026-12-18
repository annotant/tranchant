#!/usr/bin/env node
// verify.mjs <id> --review <dir> [--file <finding.json> | --amend] [--by <stage · agent>]
// verify.mjs <id> <id>… --review <dir> [--by <stage · agent>]
// verify.mjs --pending --review <dir>
// A verifier's verdict on a finding that landed: confirmed, it gets
// `verified: true` and prints `VERIFIED <id>`; amended (the finding whole,
// same id, from the file or, with --amend, stdin), it is replaced, verified,
// and prints `AMENDED <id>`. Amending a finding the person decided on is
// refused. `--pending`: the hooks' check before they complete the review, one
// `UNVERIFIED <id>` per finding not verified yet. A refusal prints
// `VERIFY_REFUSED <reason>` and exits 2. `--by`: the runner of a process
// review gives the verdict of its process's own step, which is recorded as
// the finding's `verifiedBy`. Several ids confirm each in turn: one
// `VERIFIED <id>` or `VERIFY_REFUSED <id>: <reason>` line each, exit 2 when
// any was refused; an amendment names one id alone.
import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { textOrStdin } from './lib/cli.mjs'
import { oneLine } from './lib/format.mjs'
import { StoreRefusal, createStore } from './lib/store.mjs'

const USAGE =
  'usage: verify.mjs <id> --review <dir> [--file <finding.json> | --amend] [--by <stage · agent>], verify.mjs <id> <id>… --review <dir> [--by <stage · agent>], or verify.mjs --pending --review <dir>'

/**
 * @param {string} reason
 * @returns {never}
 */
function refuse(reason) {
  console.log(`VERIFY_REFUSED ${oneLine(reason)}`)
  process.exit(2)
}

let parsed
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: {
      review: { type: 'string' },
      file: { type: 'string' },
      amend: { type: 'boolean' },
      pending: { type: 'boolean' },
      by: { type: 'string' },
    },
  })
} catch (error) {
  console.error(`verify.mjs: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(2)
}
const { values, positionals } = parsed
const [id] = positionals
if (!values.review || (!id && !values.pending)) {
  console.error(USAGE)
  process.exit(2)
}
const store = createStore(values.review)

if (values.pending) {
  const review = await store.readReview().catch((error) => {
    if (!(error instanceof StoreRefusal)) throw error
    return refuse(error.message)
  })
  for (const finding of review.findings) {
    if (finding.verified !== true) console.log(`UNVERIFIED ${finding.id}`)
  }
  process.exit(0)
}

/** The amended finding, when one is given. */
async function amended() {
  if (values.file) {
    const text = await readFile(values.file, 'utf8').catch((error) =>
      refuse(
        `cannot read ${values.file}: ${error instanceof Error ? error.message : String(error)}`,
      ),
    )
    return parse(text)
  }
  if (values.amend) {
    const text = await textOrStdin(undefined)
    if (!text) refuse('--amend: the amended finding is expected as JSON on stdin')
    return parse(text)
  }
  return undefined
}

/** @param {string} text */
function parse(text) {
  try {
    return JSON.parse(text)
  } catch {
    return refuse('the amended finding is not JSON')
  }
}

const by = values.by?.trim()
if (values.by !== undefined && (!by || by.length > 120 || oneLine(by) !== by))
  refuse('--by: one line of 120 characters at most, `<stage> · <agent>`')
if (positionals.length > 1) {
  if (values.file || values.amend) refuse('an amendment names one finding alone')
  for (const one of positionals) {
    try {
      await store.verify(one, undefined, by)
      console.log(`VERIFIED ${one}`)
    } catch (error) {
      // Any other error refuses this one alone: the others still get their line.
      if (!(error instanceof StoreRefusal)) console.error(error)
      const reason = error instanceof Error ? error.message : String(error)
      console.log(`VERIFY_REFUSED ${oneLine(one)}: ${oneLine(reason)}`)
      process.exitCode = 2
    }
  }
} else {
  const finding = await amended()
  try {
    await store.verify(String(id), finding, by)
    console.log(`${finding === undefined ? 'VERIFIED' : 'AMENDED'} ${id}`)
  } catch (error) {
    if (!(error instanceof StoreRefusal)) throw error
    refuse(error.message)
  }
}
