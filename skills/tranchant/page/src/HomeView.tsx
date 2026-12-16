import { useCallback, useEffect, useState } from 'react'
import {
  ACTION_LABELS,
  actionsOf,
  ageOf,
  CLIS,
  type Cli,
  type HomePayload,
  PIPELINE_LABELS,
  type PickAction,
  refOf,
  type Request,
  type RequestsPayload,
  REVIEW_LABELS,
  sizeText,
  STARTED,
  type Tab,
  TABS,
} from './home'

/** The server's own words when it gave some, else the status. */
async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { 'content-type': 'application/json' },
  }).catch(() => undefined)
  if (!response)
    throw new Error('Tranchant does not answer: /tranchant opens the home again')
  const body: unknown = await response.json().catch(() => undefined)
  if (!response.ok) {
    const said =
      body &&
      typeof body === 'object' &&
      'error' in body &&
      typeof body.error === 'string'
        ? body.error
        : `Request failed (${response.status})`
    throw new Error(said)
  }
  // The server is ours: its JSON has the shape the caller asks for.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return body as T
}

const PIPELINE_CHIPS = {
  success: 'tr-chip--done',
  failed: 'tr-chip--danger',
  running: 'tr-chip--live',
  skipped: '',
} as const

/** One request of the list, and what can be done with it. */
function Row({
  request,
  tab,
  tool,
  started,
  onPick,
}: {
  request: Request
  tab: Tab
  tool: 'gh' | 'glab'
  started: { action: PickAction; error?: string } | undefined
  onPick: (request: Request, action: PickAction) => void
}) {
  const size = sizeText(request)
  const age = ageOf(request.createdAt)
  return (
    <li className="tr-home-item">
      <div className="tr-home-item-main">
        <div className="tr-home-item-title">
          <a href={request.url} target="_blank" rel="noreferrer noopener">
            {request.title}
          </a>
          <span className="tr-muted">{refOf(tool, request.number)}</span>
          {request.draft && <span className="tr-chip tr-chip--warn">Draft</span>}
        </div>
        <div className="tr-home-item-meta">
          <span>@{request.author}</span>
          {(request.source || request.target) && (
            <span className="tr-home-branches">
              {request.source} → {request.target}
            </span>
          )}
          {age && <span title={request.createdAt}>opened {age} ago</span>}
          {size && <span>{size}</span>}
          {request.pipeline && (
            <span className={`tr-chip ${PIPELINE_CHIPS[request.pipeline]}`}>
              {PIPELINE_LABELS[request.pipeline]}
            </span>
          )}
          {request.review && (
            <span className="tr-chip tr-chip--ours" title={request.review.createdAt}>
              {REVIEW_LABELS[request.review.status]}
            </span>
          )}
        </div>
        {started && (
          <p className={started.error ? 'tr-error' : 'tr-muted'} role="status">
            {started.error ?? STARTED[started.action]}
          </p>
        )}
      </div>
      <div className="tr-home-item-actions">
        {actionsOf(request, tab).map((action, index) => (
          <button
            key={action}
            type="button"
            className={`tr-btn tr-btn--small${index === 0 ? ' tr-btn--primary' : ''}`}
            disabled={started !== undefined && !started.error}
            onClick={() => onPick(request, action)}
          >
            {ACTION_LABELS[action](!!request.review)}
          </button>
        ))}
      </div>
    </li>
  )
}

type Started = Record<string, { action: PickAction; error?: string }>

/** Asks the home to act on `request`: said started at once, or failed in the server's words. */
async function pick(
  setStarted: (change: (all: Started) => Started) => void,
  request: Request,
  action: PickAction,
) {
  setStarted((all) => ({ ...all, [request.url]: { action } }))
  try {
    await call('/api/home/pick', {
      method: 'POST',
      body: JSON.stringify({ url: request.url, action }),
    })
  } catch (error) {
    const said = error instanceof Error ? error.message : String(error)
    setStarted((all) => ({ ...all, [request.url]: { action, error: said } }))
  }
}

/**
 * Tranchant opened on no review: the project's open pull or merge requests,
 * listed with the CLI the settings name, once the user is logged in to it;
 * the one picked is reviewed from the session that opened the home.
 */
export function HomeView() {
  const [home, setHome] = useState<HomePayload>()
  const [homeError, setHomeError] = useState<string>()
  const [tab, setTab] = useState<Tab>('requested')
  // Keyed by what it lists: another tab or CLI reads as not listed yet.
  const [list, setList] = useState<{
    key: string
    payload?: RequestsPayload
    error?: string
  }>()
  const [started, setStarted] = useState<Started>({})
  const [saving, setSaving] = useState(false)

  // Set once the answer is there: the effects below never set state before it.
  const loadHome = useCallback(async () => {
    try {
      const payload = await call<HomePayload>('/api/home')
      setHome(payload)
      setHomeError(undefined)
    } catch (error) {
      setHomeError(error instanceof Error ? error.message : String(error))
    }
  }, [])
  useEffect(() => {
    void Promise.resolve().then(loadHome)
  }, [loadHome])

  const ready = home?.login?.ok === true
  const listKey = `${home?.forge?.tool ?? ''} ${tab}`
  const loadList = useCallback(async (key: string, which: Tab) => {
    try {
      const payload = await call<RequestsPayload>(`/api/home/requests?tab=${which}`)
      setList({ key, payload })
    } catch (error) {
      setList({ key, error: error instanceof Error ? error.message : String(error) })
    }
  }, [])
  useEffect(() => {
    if (ready) void Promise.resolve().then(() => loadList(listKey, tab))
  }, [ready, listKey, tab, loadList])
  // An answer for another tab or CLI, come late, is never shown.
  const shown = list?.key === listKey ? list : undefined

  async function setCli(postWith: Cli) {
    setSaving(true)
    try {
      setHome(
        await call<HomePayload>('/api/home/cli', {
          method: 'PUT',
          body: JSON.stringify({ postWith }),
        }),
      )
    } catch (error) {
      setHomeError(error instanceof Error ? error.message : String(error))
    } finally {
      setSaving(false)
    }
  }

  const requests = shown?.payload?.requests
  return (
    <div className="tr-app tr-home">
      <header className="tr-header">
        <div className="tr-header-main">
          <h1>Tranchant · {home?.name ?? 'home'}</h1>
          <div className="tr-header-meta">
            {home?.forge && (
              <a
                className="tr-chip"
                href={home.forge.web}
                target="_blank"
                rel="noreferrer noopener"
              >
                {home.forge.host}/{home.forge.path}
              </a>
            )}
            <span className="tr-muted">
              The pull or merge requests to review. A review picked runs from the Claude
              Code session that opened this page.
            </span>
          </div>
        </div>
        <div className="tr-header-end">
          <span className="tr-version">tranchant {TRANCHANT_VERSION}</span>
        </div>
      </header>
      <main className="tr-home-body">
        {homeError && (
          <p className="tr-notice" role="alert">
            {homeError}
          </p>
        )}
        {home?.settingsProblem && (
          <p className="tr-notice" role="alert">
            The settings file cannot be read, so the defaults apply and nothing is written
            until it is mended or removed: {home.settingsProblem}
          </p>
        )}
        <div className="tr-home-cli">
          <span className="tr-setting-label" id="tr-home-cli">
            Lists with
          </span>
          <div className="tr-segment" role="group" aria-labelledby="tr-home-cli">
            {CLIS.map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={`tr-btn tr-btn--small${home?.postWith === value ? ' tr-btn--on' : ''}`}
                aria-pressed={home?.postWith === value}
                disabled={!home || saving || !!home.settingsProblem}
                onClick={() => void setCli(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="tr-muted">
            {home?.forge
              ? `${home.forge.tool} on ${home.forge.host}. The same CLI posts and opens issues (Settings › Posts with).`
              : 'The same CLI posts and opens issues (Settings › Posts with).'}
          </span>
        </div>
        {home?.reason && (
          <p className="tr-notice" role="alert">
            Nothing to list: {home.reason}
          </p>
        )}
        {home?.login && !home.login.ok && (
          <div className="tr-notice tr-home-login" role="alert">
            <span>
              You are not logged in to {home.forge?.tool} on {home.forge?.host}:{' '}
              {home.login.said}. Run <code className="tr-code">{home.login.command}</code>{' '}
              in a terminal, then check again. Tranchant never asks for a token: the CLI’s
              own login is the only one it uses.
            </span>
            <button
              type="button"
              className="tr-btn tr-btn--small"
              onClick={() => void loadHome()}
            >
              Check again
            </button>
          </div>
        )}
        {!home && !homeError && <p className="tr-loading">Reading the project…</p>}
        {ready && (
          <>
            <div className="tr-home-tabs" role="tablist" aria-label="Requests">
              {TABS.map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={tab === value}
                  className={`tr-btn tr-btn--small${tab === value ? ' tr-btn--on' : ''}`}
                  onClick={() => setTab(value)}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                className="tr-btn tr-btn--small tr-btn--link"
                onClick={() => {
                  setList(undefined)
                  void loadList(listKey, tab)
                }}
              >
                Refresh
              </button>
            </div>
            <section role="tabpanel" aria-label={TABS.find(([v]) => v === tab)?.[1]}>
              {shown?.error && (
                <p className="tr-notice" role="alert">
                  {shown.error}
                </p>
              )}
              {!shown && <p className="tr-loading">Listing…</p>}
              {requests && !requests.length && (
                <p className="tr-empty tr-muted">
                  {tab === 'requested'
                    ? 'No open request waits for your review.'
                    : tab === 'mine'
                      ? 'You have no open request.'
                      : 'The project has no open request.'}
                </p>
              )}
              {requests && requests.length > 0 && shown?.payload && (
                <ul className="tr-home-list">
                  {requests.map((request) => (
                    <Row
                      key={request.url}
                      request={request}
                      tab={tab}
                      tool={shown.payload?.tool ?? 'gh'}
                      started={started[request.url]}
                      onPick={(one, action) => void pick(setStarted, one, action)}
                    />
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  )
}
