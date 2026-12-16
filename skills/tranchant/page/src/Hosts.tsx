// The app's hosts: the Claude Code sessions that run its reviews in the
// background, one per project. What each does, the reviews it serves, what it
// waits on from the user, and whether it runs another version than the app.
import { useCallback, useEffect, useRef, useState } from 'react'
import { type HostRow, type HostsPayload, hostWords, waitingWords } from './home'
import { call, commandOf, said } from './homeCall'
import { Command } from './Splash'

/** How often the app is asked what its hosts do: each answer runs `claude agents`. */
const HOSTS_MS = 10_000

function Host({
  host,
  app,
  onChange,
}: {
  host: HostRow
  app: string
  onChange: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [told, setTold] = useState<{ text: string; command?: string }>()
  const ask = async (route: string, done: (answer: { terminal?: string }) => string) => {
    setBusy(true)
    setTold(undefined)
    try {
      const answer = await call<{ terminal?: string }>(route, {
        method: 'POST',
        body: JSON.stringify({ checkout: host.checkout }),
      })
      setTold({ text: done(answer) })
      onChange()
    } catch (error) {
      const command = commandOf(error)
      setTold({ text: said(error), ...(command && { command }) })
    } finally {
      setBusy(false)
    }
  }
  const waiting = waitingWords(host)
  return (
    <li className="tr-hosts-row">
      <span className="tr-hosts-name" title={host.checkout}>
        {host.name}
      </span>
      <span className="tr-muted">{hostWords(host)}</span>
      {host.reviews.map((one) => (
        <a key={one.id} className="tr-chip" href={one.open} title="Open this review here">
          {one.title}
        </a>
      ))}
      {waiting && (
        <span className="tr-hosts-waiting">
          {waiting}
          <button
            type="button"
            className="tr-btn tr-btn--small"
            disabled={busy}
            onClick={() =>
              void ask('/api/home/host/attach', (answer) =>
                answer.terminal
                  ? `Its session opened in ${answer.terminal}.`
                  : 'Its session opened in a terminal.',
              )
            }
          >
            Open its session
          </button>
        </span>
      )}
      {host.outdated && (
        <span className="tr-hosts-waiting">
          It runs tranchant {host.version}, this app {app}: a review it serves may not
          show right here.
          <button
            type="button"
            className="tr-btn tr-btn--small"
            disabled={busy}
            title="Stops it, when none of its agents runs or waits: the next review starts one on this version"
            onClick={() =>
              void ask(
                '/api/home/host/restart',
                () => 'Stopped: the next review starts it again, on this version.',
              )
            }
          >
            Start the host again
          </button>
        </span>
      )}
      {busy && <span className="tr-spinner" role="img" aria-label="working" />}
      {told && (
        <span className="tr-hosts-told" role="status">
          {told.text}
          {told.command && <Command command={told.command} />}
        </span>
      )}
    </li>
  )
}

/** The hosts that run now; nothing while none does. */
export function Hosts() {
  const [payload, setPayload] = useState<HostsPayload>()
  const asking = useRef(false)
  const load = useCallback(() => {
    // One at a time: a slow answer is not asked for again under itself.
    if (asking.current) return
    asking.current = true
    call<HostsPayload>('/api/home/hosts')
      // Not answered: what was last said stays, and its buttons say what they find.
      .then(setPayload, () => undefined)
      .finally(() => {
        asking.current = false
      })
  }, [])
  useEffect(() => {
    load()
    const timer = setInterval(load, HOSTS_MS)
    return () => clearInterval(timer)
  }, [load])
  if (!payload?.hosts.length) return null
  return (
    <section className="tr-hosts" aria-label="Background sessions">
      <h2>In the background</h2>
      <ul>
        {payload.hosts.map((host) => (
          <Host key={host.checkout} host={host} app={payload.version} onChange={load} />
        ))}
      </ul>
    </section>
  )
}
