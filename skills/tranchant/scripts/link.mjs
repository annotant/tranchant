#!/usr/bin/env node
// link.mjs --checkout <dir> --session <id>
// link.mjs --checkout <dir> --answer <pick> (--served <review> --said <text> | --refused <text>)
// link.mjs --checkout <dir> --serving <review>
// The host's inbox (lib/hosts.mjs), run by the session that hosts the
// checkout's reviews. Watching: each pick the app wrote is taken into
// `reading/` first, the session's pid noted as its reader, and printed,
// `PICK <id> <line>`, only when that rename won, so a second watcher never
// runs it twice; a pick left in `reading/` by a session that is gone is
// answered at once, lost. Once the session is no longer the host (host.json
// holds another token, or its state another session) it prints `RETIRED
// <why>` and ends; it also ends with the session. `--answer`: the pick's
// answer written into `done/`, its request's claim released. `--serving`:
// whether a server answers for the review in that folder (lib/served.mjs),
// `SERVED <port>` or `UNSERVED`: a review another session serves is left to it.
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { alive } from './lib/filelock.mjs'
import { oneLine } from './lib/format.mjs'
import {
  answerPick,
  cleanDone,
  hostDir,
  logHosts,
  pickIds,
  readersOf,
  stillHost,
  takePick,
} from './lib/hosts.mjs'
import { reviewIn, servedAt } from './lib/served.mjs'

const POLL_MS = Number(process.env.TRANCHANT_LINK_POLL_MS ?? 500)
const DONE_DAYS = 7
/** What a pick may hold, as home.mjs writes it: one line, a word and its arguments. */
const PICK_LINE = /^(REVIEW|COMMENTS|OPEN) \S.*$/

const args = process.argv.slice(2)
/** @param {string} name */
const option = (name) => {
  const at = args.indexOf(name)
  return at === -1 ? undefined : args[at + 1]
}
const checkout = option('--checkout')
if (!checkout || !path.isAbsolute(checkout)) {
  console.error(
    'usage: link.mjs --checkout <absolute dir> (--session <id> | --answer <pick> ... | --serving <review>)',
  )
  process.exit(2)
}
const dir = hostDir(checkout)

const serving = option('--serving')
if (serving) {
  const review = path.isAbsolute(serving) ? await reviewIn(serving) : undefined
  const served = review && (await servedAt(serving, review.id))
  console.log(served ? `SERVED ${served.port}` : 'UNSERVED')
  process.exit(0)
}

const answering = option('--answer')
if (answering) {
  const review = option('--served')
  const refused = option('--refused')
  if (!review && refused === undefined) {
    console.error('link.mjs --answer: --served <review> or --refused <text>')
    process.exit(2)
  }
  await answerPick(
    dir,
    answering,
    review
      ? { served: true, review, said: oneLine(option('--said') ?? '') }
      : { refused: true, said: oneLine(refused ?? '') },
  )
  console.log(`ANSWERED ${answering}`)
  process.exit(0)
}

const session = option('--session')
if (!session) {
  console.error('link.mjs: --session <id>, the session that hosts')
  process.exit(2)
}

// Spawned by the session: its pid is the reader of what it takes.
const parent = process.ppid

await cleanDone(dir, DONE_DAYS)
for (const id of await pickIds(dir, 'reading')) {
  if (!(await readersOf(dir, id)).some(alive))
    await answerPick(dir, id, { refused: true, said: 'lost: pick it again' })
}

/** Picks this watcher could not take: answered once, never tried again. */
const failed = new Set()
for (;;) {
  if (process.ppid !== parent) {
    console.error(`link.mjs: the session (pid ${parent}) is gone`)
    process.exit(0)
  }
  if (!(await stillHost(dir, session))) {
    console.log(`RETIRED session ${session} is no longer the host of ${checkout}`)
    process.exit(0)
  }
  for (const id of await pickIds(dir, 'inbox')) {
    if (failed.has(id)) continue
    const taken = await takePick(dir, id, parent).catch(
      async (/** @type {unknown} */ error) => {
        failed.add(id)
        const why = `the host could not take it: ${oneLine(String(error))}`
        await logHosts(`pick ${id} of ${checkout}: ${why}`)
        await answerPick(dir, id, { refused: true, said: why }).catch(() => undefined)
        return undefined
      },
    )
    if (!taken) continue
    const line = typeof taken.pick?.line === 'string' ? taken.pick.line : ''
    if (line.includes('\n') || !PICK_LINE.test(line)) {
      await answerPick(dir, id, { refused: true, said: 'not a pick the app writes' })
      continue
    }
    console.log(`PICK ${id} ${line}`)
  }
  await sleep(POLL_MS)
}
