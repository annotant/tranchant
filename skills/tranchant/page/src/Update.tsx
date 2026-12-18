// The app's own release: offered when npm has a newer one than the app that
// runs, and installed from here (`tranchant update`, run by the app). The new
// app takes the old one's port, so the page finds it by reloading.
import { useCallback, useEffect, useRef, useState } from 'react'
import { call, said } from './homeCall'

/** What `GET /api/home/update` answers. */
export interface UpdatePayload {
  version: string
  updating: boolean
  /** npm's latest release, when it is newer than the app. */
  latest?: string
  /** Why the last update the page asked for did not end well. */
  failed?: string
}

/** How often npm is asked again: the app keeps its answer an hour. */
const CHECK_MS = 30 * 60_000
/** How often the app is asked while it updates: it is replaced within seconds. */
const UPDATING_MS = 2000

export function Update() {
  const [payload, setPayload] = useState<UpdatePayload>()
  const [asked, setAsked] = useState(false)
  const [told, setTold] = useState<string>()
  const version = useRef<string>(undefined)
  const load = useCallback(() => {
    call<UpdatePayload>('/api/home/update').then(
      (answer) => {
        version.current ??= answer.version
        // Another app answers on this port: the new one, whose page this is not.
        if (answer.version !== version.current) return window.location.reload()
        if (answer.failed) setAsked(false)
        return setPayload(answer)
      },
      // Between the old app and the new: asked again.
      () => undefined,
    )
  }, [])
  const updating = asked || payload?.updating === true
  useEffect(() => {
    load()
    const timer = setInterval(load, updating ? UPDATING_MS : CHECK_MS)
    return () => clearInterval(timer)
  }, [load, updating])
  if (!payload || (!payload.latest && !updating && !payload.failed)) return null
  return (
    <p className="tr-notice" role="status">
      {updating
        ? `Updating Tranchant${payload.latest ? ` to ${payload.latest}` : ''}: this page reloads once the new app runs.`
        : payload.latest
          ? `Tranchant ${payload.latest} is out; this app is ${payload.version}.`
          : ''}{' '}
      {!updating && payload.failed && `${payload.failed}. `}
      {!updating && payload.latest && (
        <button
          type="button"
          className="tr-btn tr-btn--small"
          title="Runs tranchant update: installs the new app with npm, and restarts this one on it"
          onClick={() => {
            setAsked(true)
            setTold(undefined)
            call('/api/home/update', { method: 'POST' }).catch((error: unknown) => {
              setAsked(false)
              setTold(said(error))
            })
          }}
        >
          Update
        </button>
      )}
      {told && ` ${told}`}
    </p>
  )
}
