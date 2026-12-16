#!/usr/bin/env node
// host.mjs record --token <token> --session <id> --auth <bearer | api-key | none>
// host.mjs again --session <id>
// The background session the app started (lib/hosts.mjs) records itself as
// its checkout's host, run by the hooks once they dropped the marker line.
// `record`: the host.json holding the token says which checkout; a session
// signed in otherwise than with claude.ai (`--auth`, what
// `$.session.authorize()` answered) is refused, as its agents would bill the
// API. Prints `HOSTING <checkout>`, `REFUSED <why>` or `ORPHAN <why>`: the
// last two make the session stop itself. `again`: a session that hosted
// before a reload or a restart, still named, prints `HOSTING <checkout>`.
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
    'this session would bill the API: it is signed in with an API key (an apiKeyHelper in its settings, or a Console login), not with claude.ai',
  none: 'this session is not signed in with claude.ai (a cloud provider, a gateway, or no login): the app runs reviews on your subscription only',
}

if (!session || (verb !== 'record' && verb !== 'again')) {
  console.error(
    'usage: host.mjs record --token <token> --session <id> --auth <kind> | again --session <id>',
  )
  process.exit(2)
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
const said = auth === 'bearer' ? undefined : (REFUSALS[auth] ?? REFUSALS.none)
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
