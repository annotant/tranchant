import { useEffect, useRef, useState } from 'react'
import type { Clone, FolderCheck } from './home'
import { call, said } from './homeCall'

/** How soon a folder typed is checked: once the typing pauses. */
const CHECK_MS = 400
/** How often a clone being made is asked where it is. */
const POLL_MS = 700

/** The check of a folder, as its line under the field says it. */
function CheckLine({
  check,
  checking,
}: {
  check: FolderCheck | undefined
  checking: boolean
}) {
  if (checking)
    return (
      <p id="tr-cc-check" className="tr-cc-check tr-muted" role="status">
        Checking…
      </p>
    )
  if (!check) return <p id="tr-cc-check" className="tr-cc-check" role="status" />
  return (
    <p
      id="tr-cc-check"
      className={
        check.ok ? 'tr-cc-check tr-cc-check--ok' : 'tr-cc-check tr-cc-check--bad'
      }
      role="status"
    >
      {check.ok
        ? `A clone of this project, at ${check.dir}. Tranchant reviews its requests there.`
        : check.said}
    </p>
  )
}

/** A clone being made: its phase, its percent once git says it, and its command. */
function Cloning({
  clone,
  path,
}: {
  clone: Extract<Clone, { state: 'cloning' }>
  path: string
}) {
  const percent = clone.percent ?? 0
  return (
    <div className="tr-cc-cloning">
      <span className="tr-cc-cloning-head">
        <span className="tr-spinner" aria-hidden="true" />
        <strong>Cloning {path}</strong>
        {clone.phase && (
          <span className="tr-hm-help">
            {clone.phase.toLowerCase()} · {percent}%
          </span>
        )}
      </span>
      <div
        className="tr-cc-progress"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-label="Clone"
      >
        <span style={{ width: `${percent}%` }} />
      </div>
      <code className="tr-hm-cmd">{clone.command}</code>
      <p className="tr-hm-help">
        Then the review starts. Back to the list, it keeps cloning, and is kept once made.
      </p>
    </div>
  )
}

/**
 * A project with no checkout here, in the app: asked once, a folder the
 * user names (checked as it is typed: its origin must be the project's) or
 * a partial clone into Tranchant's cache. `onKept` once one is kept, with
 * the request it was asked from (another may be picked meanwhile).
 */
export function CheckoutChoice({
  projectKey,
  path,
  cache,
  clone: given,
  requestUrl,
  onKept,
}: {
  projectKey: string
  path: string
  cache: string
  clone?: Clone
  requestUrl: string
  onKept: (url: string) => void
}) {
  // A clone made, or canceled, is no choice left to resume: the project asks afresh.
  const resumed =
    given?.state === 'cloning' || given?.state === 'failed' ? given : undefined
  const [mode, setMode] = useState<'folder' | 'clone'>(resumed ? 'clone' : 'folder')
  const [folder, setFolder] = useState('')
  const [check, setCheck] = useState<FolderCheck>()
  const [checking, setChecking] = useState(false)
  const [clone, setClone] = useState<Clone | undefined>(resumed)
  const [error, setError] = useState<string>()
  const [status, setStatus] = useState<string>()
  const [busy, setBusy] = useState(false)
  const cloning = clone?.state === 'cloning'
  // Read by the poll: a new callback each render must not restart it.
  const keptRef = useRef(onKept)
  useEffect(() => {
    keptRef.current = onKept
  }, [onKept])
  // The request the choice was made from: its review starts once the checkout is kept.
  const askedRef = useRef(requestUrl)
  const kept = () => keptRef.current(askedRef.current)

  // The folder is checked once the typing pauses; an older answer is dropped.
  useEffect(() => {
    if (mode !== 'folder' || !folder.trim()) return undefined
    let current = true
    const timer = setTimeout(() => {
      setChecking(true)
      call<FolderCheck>('/api/home/checkout', {
        method: 'POST',
        body: JSON.stringify({ key: projectKey, folder }),
      })
        .then((answer) => {
          if (current) setCheck(answer)
          return undefined
        })
        .catch((failure: unknown) => {
          if (current) setCheck({ ok: false, said: said(failure) })
        })
        .finally(() => {
          if (current) setChecking(false)
        })
    }, CHECK_MS)
    return () => {
      current = false
      clearTimeout(timer)
      setChecking(false)
    }
  }, [folder, mode, projectKey])

  // A clone being made is asked where it is until it ends: made, the list goes on.
  useEffect(() => {
    if (!cloning) return undefined
    const timer = setInterval(() => {
      call<{ clone: Clone | null }>(
        `/api/home/clone?project=${encodeURIComponent(projectKey)}`,
      )
        .then(({ clone: now }) => {
          setError(undefined)
          if (!now) {
            setClone(undefined)
            setStatus('Tranchant no longer knows this clone: start it again.')
            return undefined
          }
          setClone(now)
          if (now.state === 'done') keptRef.current(askedRef.current)
          if (now.state === 'canceled')
            setStatus('Clone canceled: nothing left in the cache.')
          return undefined
        })
        .catch((failure: unknown) => setError(said(failure)))
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [cloning, projectKey])

  const keepFolder = async () => {
    askedRef.current = requestUrl
    setBusy(true)
    setError(undefined)
    try {
      const answer = await call<FolderCheck>('/api/home/checkout', {
        method: 'POST',
        body: JSON.stringify({ key: projectKey, folder, keep: true }),
      })
      setCheck(answer)
      if (answer.ok) kept()
    } catch (failure) {
      setError(said(failure))
    } finally {
      setBusy(false)
    }
  }
  const startClone = async () => {
    askedRef.current = requestUrl
    setBusy(true)
    setError(undefined)
    setStatus(undefined)
    try {
      const answer = await call<{ clone: Clone }>('/api/home/clone', {
        method: 'POST',
        body: JSON.stringify({ key: projectKey }),
      })
      setClone(answer.clone)
      if (answer.clone.state === 'done') kept()
    } catch (failure) {
      setError(said(failure))
    } finally {
      setBusy(false)
    }
  }
  const cancel = async () => {
    try {
      const answer = await call<{ canceled: boolean }>('/api/home/clone/cancel', {
        method: 'POST',
        body: JSON.stringify({ key: projectKey }),
      })
      if (!answer.canceled) setStatus('Nothing to cancel: the clone has ended.')
    } catch (failure) {
      setError(said(failure))
    }
  }

  const failed = clone?.state === 'failed' ? clone : undefined
  const go =
    mode === 'folder'
      ? {
          text: 'Remember and continue',
          disabled: busy || checking || check?.ok !== true,
          run: keepFolder,
        }
      : {
          text: failed
            ? 'Try the clone again'
            : cloning
              ? 'Cloning…'
              : 'Clone and continue',
          disabled: busy || cloning,
          run: startClone,
        }
  return (
    <section className="tr-hm-act tr-hm-act--warn" aria-label="No checkout">
      <h3>No checkout of {path} on this machine</h3>
      <p className="tr-hm-help">
        The reviewers read the files around the change, and a fix is made in a working
        tree: Tranchant reviews in a checkout. Asked once per project.
      </p>
      <ul
        className="tr-options tr-cc-options"
        role="radiogroup"
        aria-label="Where to review it"
      >
        <li>
          <label className="tr-option">
            <input
              type="radio"
              name="tr-cc-where"
              checked={mode === 'folder'}
              disabled={cloning}
              onChange={() => setMode('folder')}
            />
            <span>
              <strong>Use a folder</strong>
              <span className="tr-hm-help tr-cc-sub">
                A clone you already have. Its origin must be {projectKey}.
              </span>
            </span>
          </label>
        </li>
        {mode === 'folder' && (
          <li className="tr-cc-folder">
            <label className="tr-sr" htmlFor="tr-cc-folder">
              Folder of the checkout
            </label>
            <input
              id="tr-cc-folder"
              className="tr-input"
              value={folder}
              placeholder="~/dev/its-clone"
              spellCheck={false}
              autoComplete="off"
              aria-invalid={check ? !check.ok : undefined}
              aria-describedby="tr-cc-check"
              onChange={(event) => {
                setFolder(event.target.value)
                setCheck(undefined)
              }}
            />
            <CheckLine check={check} checking={checking && folder.trim() !== ''} />
          </li>
        )}
        <li>
          <label className="tr-option">
            <input
              type="radio"
              name="tr-cc-where"
              checked={mode === 'clone'}
              disabled={cloning}
              onChange={() => setMode('clone')}
            />
            <span>
              <strong>Clone it into Tranchant’s cache</strong>
              <span className="tr-hm-help tr-cc-sub">
                <code>{cache}</code>: a partial clone, files fetched as the reviewers read
                them.
              </span>
            </span>
          </label>
        </li>
      </ul>

      {clone?.state === 'cloning' && <Cloning clone={clone} path={path} />}
      {failed && (
        <div className="tr-cc-fail" role="alert">
          <p>
            <strong>The clone failed:</strong> {failed.said}
          </p>
          {failed.hint && (
            <>
              <p>{failed.hint.said}</p>
              <code className="tr-hm-cmd">{failed.hint.command}</code>
            </>
          )}
        </div>
      )}
      {error && (
        <p className="tr-notice" role="alert">
          {error}
        </p>
      )}

      <div className="tr-actions">
        <button
          type="button"
          className="tr-btn tr-btn--primary"
          disabled={go.disabled}
          onClick={() => void go.run()}
        >
          {go.text}
        </button>
        {cloning && (
          <button type="button" className="tr-btn" onClick={() => void cancel()}>
            Cancel the clone
          </button>
        )}
      </div>
      <p className="tr-hm-help tr-muted">
        Kept in Checkouts and cache, on this machine only.
      </p>
      {status && (
        <p className="tr-hm-help" role="status">
          {status}
        </p>
      )}
    </section>
  )
}
