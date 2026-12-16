#!/usr/bin/env node
// link.mjs --checkout <dir>
// link.mjs --checkout <dir> --answer <pick> (--served <review> --said <text> | --refused <text>)
// The host's inbox (lib/hosts.mjs), run by the session that hosts the
// checkout's reviews. Watching: each pick the app wrote is taken into
// `reading/` first and printed, `PICK <id> <line>`, only when that rename
// won, so a second watcher never runs it twice; a pick left in `reading/` by
// a reader that died is answered at once, lost. It ends with the session
// that spawned it. `--answer`: the pick's answer written into `done/`, its
// request's claim released.
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { errorCode } from './lib/errors.mjs'
import { oneLine } from './lib/format.mjs'
import {
  answerPick,
  cleanDone,
  hostDir,
  pickIds,
  readerOf,
  takePick,
} from './lib/hosts.mjs'

/** How often the inbox is looked at. */
const POLL_MS = Number(process.env.TRANCHANT_LINK_POLL_MS ?? 500)
/** How long answered picks are kept. */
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
  console.error('usage: link.mjs --checkout <absolute dir> [--answer <pick> ...]')
  process.exit(2)
}
const dir = hostDir(checkout)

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

/** @param {number} pid */
function alive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return errorCode(error) === 'EPERM'
  }
}

await cleanDone(dir, DONE_DAYS)
for (const id of await pickIds(dir, 'reading')) {
  const reader = await readerOf(dir, id)
  if (reader === undefined || !alive(reader))
    await answerPick(dir, id, { refused: true, said: 'lost: pick it again' })
}

const parent = process.ppid
for (;;) {
  // Spawned by the session: once it is gone, so is this.
  if (process.ppid !== parent) process.exit(0)
  for (const id of await pickIds(dir, 'inbox')) {
    const pick = await takePick(dir, id, process.pid).catch(() => undefined)
    if (!pick) continue
    const line = typeof pick.line === 'string' ? pick.line : ''
    if (line.includes('\n') || !PICK_LINE.test(line)) {
      await answerPick(dir, id, { refused: true, said: 'not a pick the app writes' })
      continue
    }
    console.log(`PICK ${id} ${line}`)
  }
  await sleep(POLL_MS)
}
