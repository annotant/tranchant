#!/usr/bin/env node
// host.mjs record --token <token> --session <id> --auth <bearer | api-key | none | unknown>
// host.mjs again --session <id>
// host.mjs log --session <id> <text>
// host.mjs state --session <id>   (what it does, as JSON on stdin)
// host.mjs retire --session <id>
// The background session the app started (lib/hosts.mjs) records itself as
// its checkout's host, run by the hooks once they dropped the marker line.
// `record`: the host.json holding the token says which checkout, and which
// Tranchant the app started it for: a session that loaded another is
// refused, and so is one not signed in with claude.ai (`--auth`, what
// `$.session.authorize()` answered: `unknown` when it threw), as its agents
// would not run on the subscription. Prints `HOSTING <checkout>`, `REFUSED <why>` or
// `ORPHAN <why>`: the hooks stop the session on anything but `HOSTING`.
// `again`: a session that hosted before a reload, still named, prints
// `HOSTING <checkout>`. `log`: a line in hosts.log, for what the hooks saw.
// `state`: what the host does (its session's state, its reviews, its agents
// at work and waiting), kept in state.json for the app's panel: `NOTED`, or
// `RETIRED` when it hosts no more. `retire`: the host, idle, stops itself:
// `STOPPED` once its state says so, `BUSY` while a pick waits for it.
import {
  activityOf,
  foreignWords,
  HOST_FORMAT,
  hostOfSession,
  hostOfToken,
  logHosts,
  noteActivity,
  retireHost,
  writeState,
} from './lib/hosts.mjs'
import { oneLine } from './lib/format.mjs'
import { IDENTITY, sameIdentity } from './lib/project.mjs'

const [verb, ...rest] = process.argv.slice(2)
/** @param {string} name */
const option = (name) => {
  const at = rest.indexOf(name)
  return at === -1 ? undefined : rest[at + 1]
}
const session = option('--session')

/** Why a session would not run on the user's subscription, by what authorize() answered. */
const REFUSALS = {
  'api-key':
    'this session would bill the API: it is signed in with an Anthropic Console account, not with claude.ai',
  none: 'this session is not signed in with claude.ai (an apiKeyHelper in its settings, a cloud provider, a gateway, or no login): the app runs reviews on your subscription only',
  unknown:
    'Tranchant could not tell how this session is signed in, so it would not risk billing the API',
}

if (!session || !['record', 'again', 'log', 'state', 'retire'].includes(verb ?? '')) {
  console.error(
    'usage: host.mjs record --token <token> --session <id> --auth <kind> | again --session <id> | log --session <id> <text> | state --session <id> | retire --session <id>',
  )
  process.exit(2)
}

if (verb === 'log') {
  await logHosts(`session ${session}: ${rest.slice(2).join(' ')}`)
  process.exit(0)
}

if (verb === 'state') {
  let raw = ''
  process.stdin.setEncoding('utf8')
  for await (const chunk of process.stdin) {
    raw += chunk
    if (raw.length > 100_000) break
  }
  let given
  try {
    given = JSON.parse(raw)
  } catch {
    given = undefined
  }
  const activity = activityOf(given)
  if (!activity) {
    console.error(
      'host.mjs state: { status, waitingFor?, agents, queued, reviews } on stdin',
    )
    process.exit(2)
  }
  console.log((await noteActivity(session, activity)) ? 'NOTED' : 'RETIRED')
  process.exit(0)
}

if (verb === 'retire') {
  const stopped = await retireHost(session)
  if (stopped) await logHosts(`session ${session} stopped itself: idle`)
  console.log(stopped ? 'STOPPED' : 'BUSY')
  process.exit(0)
}

if (verb === 'again') {
  const found = await hostOfSession(session)
  if (found) console.log(`HOSTING ${found.record.checkout}`)
  process.exit(0)
}

const token = option('--token') ?? ''
const auth = option('--auth') ?? 'none'
const found = /^[0-9a-f]{32}$/.test(token) ? await hostOfToken(token) : undefined
if (!found) {
  const why =
    'no host.json holds its token: the app that started it is gone, or started another since'
  await logHosts(`session ${session} stopped itself: ${why}`)
  console.log(`ORPHAN ${why}`)
  process.exit(0)
}
// Started for one Tranchant, this session loaded another: its picks are the app's to run, on the app's version.
const asked = found.record.plugin
const said =
  asked && !sameIdentity(asked, IDENTITY)
    ? foreignWords(IDENTITY, asked)
    : auth === 'bearer'
      ? undefined
      : auth === 'api-key' || auth === 'none' || auth === 'unknown'
        ? REFUSALS[auth]
        : `${REFUSALS.unknown} (${auth})`
const kept = await writeState(found.dir, {
  format: HOST_FORMAT,
  token,
  session,
  state: said ? 'refused' : 'hosting',
  ...(said && { said }),
  at: Date.now(),
  ...IDENTITY,
})
if (!kept) {
  const why = 'host.json names another host since it started'
  await logHosts(`session ${session} stopped itself: ${why}`)
  console.log(`ORPHAN ${why}`)
} else if (said) {
  await logHosts(`session ${session} for ${found.record.checkout} refused: ${said}`)
  console.log(`REFUSED ${oneLine(said)}`)
} else console.log(`HOSTING ${found.record.checkout}`)
