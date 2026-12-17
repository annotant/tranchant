#!/usr/bin/env node
// wait.mjs --review <dir> [<stage>] [--one] [--timeout-ms <n>]
// The runner of a process review waits for the agents it started, which run
// in the background whatever its call asked, and whose end does not wake
// it. Returns once every child of `stage` ended (no stage: every child; a
// stage run again: those of its last run),
// printing one `ANSWER <name> <file>` per child of it, its answer's file,
// then `SETTLED <n>`. With --one, once one of those running ended: an
// `ANSWER` line for each that ended meanwhile, then `STILL_RUNNING <n>
// <names>`, or `SETTLED <n>` when none runs any more; the hooks refuse a
// start past the cap, and this waits for one to end. Past --timeout-ms (9 minutes
// by default, under the Bash tool's 10), `STILL_RUNNING <n> <names>`, exit
// 0: call it again. An unknown stage, `WAIT_REFUSED <reason>`, exit 2.
import { existsSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { oneLine } from './lib/format.mjs'
import { ProcessRefusal, answerPath, readChildren, readStages } from './lib/process.mjs'
import { findReview } from './lib/project.mjs'

const POLL_MS = 2_000
const DEFAULT_TIMEOUT_MS = 9 * 60 * 1000

/**
 * @param {string} reason
 * @returns {never}
 */
function refuse(reason) {
  console.log(`WAIT_REFUSED ${oneLine(reason)}`)
  process.exit(2)
}

let parsed
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: {
      review: { type: 'string' },
      one: { type: 'boolean' },
      'timeout-ms': { type: 'string' },
    },
  })
} catch (error) {
  console.error(`wait.mjs: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(2)
}
const dir = findReview(parsed.values.review ? ['--review', parsed.values.review] : [])
if (!dir) {
  console.error('usage: wait.mjs --review <dir> [<stage>] [--one] [--timeout-ms <n>]')
  process.exit(2)
}
const stage = parsed.positionals.join(' ').trim() || undefined
const timeout = Number(parsed.values['timeout-ms'] ?? DEFAULT_TIMEOUT_MS)
if (!Number.isFinite(timeout) || timeout < 0)
  refuse('--timeout-ms: a number of milliseconds')
const stages = await readStages(dir).catch((error) =>
  error instanceof ProcessRefusal ? refuse(error.message) : Promise.reject(error),
)
const started = stage ? stages.find((one) => one.name === stage) : undefined
if (stage && !started) refuse(`no stage ${stage} started: stage.mjs start ${stage} first`)
// A stage run again waits for its last run's agents alone: an earlier run's are not this run's.
const since = started?.runs ? started.startedAt : 0

/** One `ANSWER` line per child. @param {import('./lib/process.mjs').Child[]} children */
const answers = (children) => {
  for (const child of children) {
    const file = answerPath(dir, child.agent)
    console.log(`ANSWER ${child.name} ${existsSync(file) ? file : '-'}`)
  }
}
const stageChildren = async () =>
  (
    await readChildren(dir).catch((error) =>
      refuse(`${path.join(dir, 'reviewers')} cannot be read: ${String(error)}`),
    )
  ).filter(
    (child) =>
      stage === undefined ||
      (child.stage === stage && (child.startedAt ?? since) >= since),
  )
const runningFirst = new Set(
  (await stageChildren()).filter((child) => child.running).map((child) => child.name),
)
const deadline = Date.now() + timeout
for (;;) {
  const children = await stageChildren()
  const running = children.filter((child) => child.running)
  const endedNow = children.filter(
    (child) => !child.running && runningFirst.has(child.name),
  )
  if (!running.length) {
    answers(parsed.values.one ? endedNow : children)
    console.log(`SETTLED ${children.length}`)
    process.exit(0)
  }
  if (parsed.values.one && endedNow.length) {
    answers(endedNow)
    console.log(
      `STILL_RUNNING ${running.length} ${running.map((child) => child.name).join(',')}`,
    )
    process.exit(0)
  }
  if (Date.now() >= deadline) {
    console.log(
      `STILL_RUNNING ${running.length} ${running.map((child) => child.name).join(',')}`,
    )
    process.exit(0)
  }
  await new Promise((resolve) => setTimeout(resolve, POLL_MS))
}
