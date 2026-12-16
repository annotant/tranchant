#!/usr/bin/env node
// host.mjs record --token <token> --session <id> --auth <bearer | api-key | none | unknown>
// host.mjs again --session <id>
// host.mjs log --session <id> <text>
// The background session the app started (lib/hosts.mjs) records itself as
// its checkout's host, run by the hooks once they dropped the marker line.
// `record`: the host.json holding the token says which checkout; a session
// not signed in with claude.ai (`--auth`, what `$.session.authorize()`
// answered: `unknown` when it threw) is refused, as its agents would not run
// on the subscription. Prints `HOSTING <checkout>`, `REFUSED <why>` or
// `ORPHAN <why>`: the hooks stop the session on anything but `HOSTING`.
// `again`: a session that hosted before a reload, still named, prints
// `HOSTING <checkout>`. `log`: a line in hosts.log, for what the hooks saw.
import { hostOfSession, hostOfToken, logHosts, writeState } from './lib/hosts.mjs'
import { oneLine } from './lib/format.mjs'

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

if (!session || !['record', 'again', 'log'].includes(verb ?? '')) {
  console.error(
    'usage: host.mjs record --token <token> --session <id> --auth <kind> | again --session <id> | log --session <id> <text>',
  )
  process.exit(2)
}

if (verb === 'log') {
  await logHosts(`session ${session}: ${rest.slice(2).join(' ')}`)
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
const said =
  auth === 'bearer'
    ? undefined
    : auth === 'api-key' || auth === 'none' || auth === 'unknown'
      ? REFUSALS[auth]
      : `${REFUSALS.unknown} (${auth})`
const kept = await writeState(found.dir, {
  token,
  session,
  state: said ? 'refused' : 'hosting',
  ...(said && { said }),
  at: Date.now(),
})
if (!kept) {
  const why = 'host.json names another host since it started'
  await logHosts(`session ${session} stopped itself: ${why}`)
  console.log(`ORPHAN ${why}`)
} else if (said) {
  await logHosts(`session ${session} for ${found.record.checkout} refused: ${said}`)
  console.log(`REFUSED ${oneLine(said)}`)
} else console.log(`HOSTING ${found.record.checkout}`)
