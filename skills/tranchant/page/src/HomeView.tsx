import { useCallback, useEffect, useState } from 'react'
import { useSettings } from './api'
import {
  ageOf,
  filesText,
  filtered,
  type Filters,
  type HomePayload,
  KINDS,
  linesText,
  matches,
  PIPELINE_LABELS,
  type Pipeline,
  type PickAction,
  type PickAnswer,
  refOf,
  relationOf,
  type Request,
  type RequestsPayload,
  REVIEW_LABELS,
  type ReviewStatus,
  sizeText,
  startedText,
} from './home'
import { categoryOf, isSettingsHash } from './settings'
import { SettingsView } from './SettingsView'
import { applyTheme } from './theme'
import { SettingsLink, ThemeToggle } from './ThemeToggle'

/** A refusal of the home's server, in its own words, with its status and body. */
class HomeError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(message)
  }
}

/** How long a pick holds its request, as the server holds it: then it can be picked again. */
const PICK_MS = 30_000
/** The standalone app stops once no page asks it anything for 30 minutes: an open page asks this often. */
const HEARTBEAT_MS = 60_000

/** The server's own words when it gave some, else the status. */
async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    // home.mjs refuses /api/home without it: a page of another site cannot set it.
    headers: { 'content-type': 'application/json', 'x-tranchant': 'home' },
  }).catch(() => undefined)
  if (!response)
    throw new Error('Tranchant does not answer: run tranchant, or /tranchant, again')
  const body: unknown = await response.json().catch(() => undefined)
  if (response.ok && body === undefined)
    throw new HomeError(
      'Tranchant answered something other than JSON',
      response.status,
      body,
    )
  if (!response.ok) {
    const said =
      body &&
      typeof body === 'object' &&
      'error' in body &&
      typeof body.error === 'string'
        ? body.error
        : `Request failed (${response.status})`
    throw new HomeError(said, response.status, body)
  }
  // The server is ours: its JSON has the shape the caller asks for.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return body as T
}

/** The command a refused pick gives to run by hand, when it gives one. */
function commandOf(error: unknown): string | undefined {
  if (!(error instanceof HomeError)) return undefined
  const { body } = error
  return body &&
    typeof body === 'object' &&
    'command' in body &&
    typeof body.command === 'string'
    ? body.command
    : undefined
}

const said = (error: unknown) => (error instanceof Error ? error.message : String(error))

const PIPELINE_CHIPS: Record<Pipeline, string> = {
  success: 'tr-chip--done',
  failed: 'tr-chip--danger',
  running: 'tr-chip--live',
  canceled: 'tr-chip--warn',
  skipped: '',
}

const REVIEW_CHIPS: Record<ReviewStatus, string> = {
  preparing: 'tr-chip--live',
  reviewing: 'tr-chip--live',
  complete: 'tr-chip--done',
  refused: 'tr-chip--danger',
}

type Started = Record<
  string,
  { action: PickAction; answer?: PickAnswer; error?: string; command?: string }
>

/** Asks the home to act on `request`: handed on at once, or refused in the server's words. */
async function pick(
  setStarted: (change: (all: Started) => Started) => void,
  request: Request,
  action: PickAction,
) {
  setStarted((all) => ({ ...all, [request.url]: { action } }))
  const forget = () =>
    setStarted((all) => {
      const { [request.url]: _done, ...rest } = all
      return rest
    })
  try {
    const answer = await call<PickAnswer>('/api/home/pick', {
      method: 'POST',
      body: JSON.stringify({ url: request.url, action }),
    })
    setStarted((all) => ({ ...all, [request.url]: { action, answer } }))
    // Whatever the session or the terminal made of it: the request can be picked again.
    setTimeout(forget, PICK_MS)
  } catch (error) {
    const command = commandOf(error)
    setStarted((all) => ({
      ...all,
      [request.url]: { action, error: said(error), ...(command && { command }) },
    }))
  }
}

/** The pipeline's state with its icon, as a chip. */
function PipelineChip({ pipeline, word }: { pipeline: Pipeline; word: string }) {
  return (
    <span
      className={`tr-chip ${PIPELINE_CHIPS[pipeline]}`}
      title={`${word} ${PIPELINE_LABELS[pipeline].toLowerCase()}`}
    >
      {pipeline === 'running' && <span className="tr-spinner" aria-hidden="true" />}
      {PIPELINE_LABELS[pipeline]}
    </span>
  )
}

/** One request of the list: a button that picks it. */
function Row({
  request,
  tool,
  current,
  onPick,
}: {
  request: Request
  tool: 'gh' | 'glab'
  current: boolean
  onPick: () => void
}) {
  const relation = relationOf(request)
  const age = ageOf(request.updatedAt)
  const files = filesText(request)
  const lines = linesText(request)
  return (
    <li>
      <button
        type="button"
        className="tr-hm-row"
        aria-current={current ? 'true' : undefined}
        onClick={onPick}
      >
        <span className="tr-hm-row-main">
          <span className="tr-hm-row-title">
            <span className="tr-hm-ref">{refOf(tool, request.number)}</span>
            <span className="tr-hm-title">{request.title}</span>
            {request.draft && <span className="tr-chip tr-chip--warn">Draft</span>}
          </span>
          <span className="tr-hm-row-sub">
            {relation && <span className="tr-hm-you">{relation}</span>}
            <span>{request.mine ? 'you' : `@${request.author}`}</span>
            {(request.source || request.target) && (
              <code className="tr-hm-branches">
                {request.source} → {request.target}
              </code>
            )}
            {age && <span title={`Updated ${request.updatedAt}`}>{age} ago</span>}
          </span>
        </span>
        <span className="tr-hm-cell tr-hm-size">
          {files && <span>{files}</span>}
          {lines && <span className="tr-stat">{lines}</span>}
        </span>
        <span className="tr-hm-cell">
          {request.pipeline && (
            <PipelineChip pipeline={request.pipeline} word={KINDS[tool].checks} />
          )}
        </span>
        <span className="tr-hm-cell">
          {request.review ? (
            <span className={`tr-chip ${REVIEW_CHIPS[request.review.status]}`}>
              {REVIEW_LABELS[request.review.status]}
            </span>
          ) : (
            <span className="tr-muted">Not reviewed</span>
          )}
        </span>
      </button>
    </li>
  )
}

/** The picked request, and what Tranchant can do with it. */
function Panel({
  request,
  tool,
  standalone,
  started,
  onAct,
}: {
  request: Request
  tool: 'gh' | 'glab'
  standalone: boolean
  started: Started[string] | undefined
  onAct: (action: PickAction) => void
}) {
  const kind = KINDS[tool]
  const busy = started !== undefined && !started.error
  const where = standalone
    ? 'A terminal opens, running Claude Code in this project.'
    : 'It runs in the Claude Code session that opened this app.'
  return (
    <>
      <div className="tr-hm-panel-head">
        <span className="tr-hm-ref">{refOf(tool, request.number)}</span>
        <h2>{request.title}</h2>
        <div className="tr-hm-chips">
          {request.draft && <span className="tr-chip tr-chip--warn">Draft</span>}
          {request.pipeline && (
            <PipelineChip pipeline={request.pipeline} word={kind.checks} />
          )}
          {request.mine && <span className="tr-chip tr-chip--ours">yours</span>}
          {request.forMe && (
            <span className="tr-chip tr-chip--theirs">{relationOf(request)}</span>
          )}
        </div>
      </div>
      <dl className="tr-hm-facts">
        <dt>Author</dt>
        <dd>{request.mine ? `${request.author} (you)` : request.author}</dd>
        <dt>Branches</dt>
        <dd>
          <code>
            {request.source} → {request.target}
          </code>
        </dd>
        <dt>Size</dt>
        <dd>{sizeText(request) || 'not given'}</dd>
        <dt>Updated</dt>
        <dd>
          {ageOf(request.updatedAt) ? `${ageOf(request.updatedAt)} ago` : 'not given'}
        </dd>
        <dt>Opened</dt>
        <dd>
          {ageOf(request.createdAt) ? `${ageOf(request.createdAt)} ago` : 'not given'}
        </dd>
      </dl>
      <a
        className="tr-btn tr-btn--link"
        href={request.url}
        target="_blank"
        rel="noreferrer noopener"
      >
        Open on {kind.site}
      </a>
      {request.draft && (
        <p className="tr-muted tr-hm-help">
          A draft: its author may still push. Tranchant reviews its head as it is now.
        </p>
      )}

      {request.review ? (
        <section className="tr-hm-act tr-hm-act--primary" aria-label="Its review">
          <h3>Its review</h3>
          <p className="tr-hm-help">
            <span className={`tr-chip ${REVIEW_CHIPS[request.review.status]}`}>
              {REVIEW_LABELS[request.review.status]}
            </span>{' '}
            {ageOf(request.review.createdAt) &&
              `started ${ageOf(request.review.createdAt)} ago`}
          </p>
          <div className="tr-actions">
            <button
              type="button"
              className="tr-btn tr-btn--primary"
              disabled={busy}
              onClick={() => onAct('open')}
            >
              Open the review
            </button>
            <button
              type="button"
              className="tr-btn"
              disabled={busy}
              onClick={() => onAct('review')}
            >
              Review it again
            </button>
          </div>
          <p className="tr-muted tr-hm-help">{where}</p>
        </section>
      ) : (
        <section className="tr-hm-act tr-hm-act--primary" aria-label="Review it">
          <h3>{request.mine ? 'Review it yourself' : 'Review it'}</h3>
          <p className="tr-hm-help">
            Fetches its head into this checkout, builds the lenses, then the review opens
            in a new tab. {where}
          </p>
          <div className="tr-actions">
            <button
              type="button"
              className="tr-btn tr-btn--primary tr-btn--big"
              disabled={busy}
              onClick={() => onAct('review')}
            >
              Start the review
            </button>
          </div>
          <code className="tr-hm-cmd">Same as /tranchant review {request.url}</code>
        </section>
      )}

      {request.mine && (
        <section className="tr-hm-act" aria-label="Its threads">
          <h3>Its threads</h3>
          <p className="tr-hm-help">
            The open threads on your {kind.one}: one finding each, to fix, answer or
            resolve.
          </p>
          <button
            type="button"
            className="tr-btn tr-btn--secondary"
            disabled={busy}
            onClick={() => onAct('comments')}
          >
            Bring its threads in
          </button>
          <code className="tr-hm-cmd">Same as /tranchant comments {request.url}</code>
        </section>
      )}

      {started && (
        <div
          className={started.error ? 'tr-notice tr-hm-said' : 'tr-hm-said'}
          role="status"
        >
          {started.error ? (
            <>
              <span>{started.error}</span>
              {started.command && (
                <>
                  <span>Run it in a terminal instead:</span>
                  <code className="tr-hm-cmd">{started.command}</code>
                </>
              )}
            </>
          ) : started.answer ? (
            <span>{startedText(started.answer)}</span>
          ) : (
            <span className="tr-muted">Handing it on…</span>
          )}
        </div>
      )}
    </>
  )
}

/** The filter chips' texts, each with its count. */
const FILTERS: { key: keyof Filters; label: string; title: (many: string) => string }[] =
  [
    {
      key: 'assigned',
      label: 'Assigned to me',
      title: () => 'Its review is requested from you, or it is assigned to you',
    },
    { key: 'mine', label: 'Mine', title: (many) => `The ${many} you opened` },
  ]

/** Whether a key press belongs to a field, not to the list's shortcuts. */
const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

/** The URL's hash, following the gear and the browser's back: `#settings` and `#settings/<category>` show the Settings. */
function useHash() {
  const [hash, setHash] = useState(() => location.hash)
  useEffect(() => {
    const onChange = () => setHash(location.hash)
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return hash
}

/**
 * Tranchant opened on no review, the app: the project's open pull or merge
 * requests, listed with its CLI once the user is logged in to it, two
 * filters and a search over them, and the one picked shown beside the list
 * with what Tranchant can do with it. The gear opens the Settings, the same
 * page as a review's.
 */
export function HomeView() {
  const hash = useHash()
  const onSettings = isSettingsHash(hash)
  const settings = useSettings({ fresh: true })
  const theme = settings.payload?.values.theme
  // The server put the pick on <html> before the page loaded; this follows a change.
  useEffect(() => {
    if (theme) applyTheme(theme)
  }, [theme])
  const [home, setHome] = useState<HomePayload>()
  const [homeError, setHomeError] = useState<string>()
  const [list, setList] = useState<{ payload?: RequestsPayload; error?: string }>()
  const [filters, setFilters] = useState<Filters>({ assigned: false, mine: false })
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string>()
  const [started, setStarted] = useState<Started>({})
  const [now, setNow] = useState(() => Date.now())

  // Set once the answer is there: the effects below never set state before it.
  const loadHome = useCallback(async () => {
    try {
      setHome(await call<HomePayload>('/api/home'))
      setHomeError(undefined)
    } catch (error) {
      setHomeError(said(error))
    }
  }, [])
  useEffect(() => {
    void Promise.resolve().then(loadHome)
  }, [loadHome])

  const loadList = useCallback(async () => {
    try {
      setList({ payload: await call<RequestsPayload>('/api/home/requests') })
    } catch (error) {
      setList({ error: said(error) })
      // Logged out since the home was read: the home says what to do.
      if (error instanceof HomeError && error.status === 409) void loadHome()
    }
  }, [loadHome])
  const ready = home?.login?.ok === true
  useEffect(() => {
    if (ready) void Promise.resolve().then(loadList)
  }, [ready, loadList])

  // An open page keeps the standalone app running, and its "listed … ago" fresh.
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now())
      void fetch('/api/health').catch(() => undefined)
    }, HEARTBEAT_MS)
    return () => clearInterval(timer)
  }, [])

  const payload = list?.payload
  const tool = payload?.tool ?? home?.forge?.tool ?? 'gh'
  const kind = KINDS[tool]
  const all = payload?.requests ?? []
  const kept = filtered(all, filters)
  const shown = kept.filter((one) => matches(one, query))
  const current = shown.find((one) => one.url === selected) ?? shown[0]
  const filtersOn = filters.assigned || filters.mine
  const counts = {
    assigned: all.filter((one) => !!one.forMe).length,
    mine: all.filter((one) => one.mine).length,
  }

  // j and k move through the list, a and m switch the filters.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || typing(event.target)) return
      if (isSettingsHash(location.hash)) return
      if (event.key === 'a' || event.key === 'm') {
        const key = event.key === 'a' ? 'assigned' : 'mine'
        setFilters((was) => ({ ...was, [key]: !was[key] }))
        return
      }
      if (event.key !== 'j' && event.key !== 'k') return
      const at = current ? shown.indexOf(current) : -1
      const next =
        shown[Math.min(shown.length - 1, Math.max(0, at + (event.key === 'j' ? 1 : -1)))]
      if (next) setSelected(next.url)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [current, shown])

  const login = home?.login
  const listed = payload ? ageOf(payload.listedAt, now) : ''
  const header = (
    <header className="tr-header">
      <div className="tr-header-main">
        <h1>{home?.forge?.path ?? home?.name ?? 'Tranchant'}</h1>
        <div className="tr-header-meta">
          {home && (
            <code className="tr-branch" title="The checkout it reviews in">
              {home.project}
            </code>
          )}
          {home?.forge && (
            <a
              className="tr-chip"
              href={home.forge.web}
              target="_blank"
              rel="noreferrer noopener"
            >
              {home.forge.host}
            </a>
          )}
          {home?.forge && login?.ok && (
            <span
              className="tr-hm-who"
              title={`Logged in to ${home.forge.host} with ${home.forge.tool} (${home.forge.tool} auth status)`}
            >
              ✓ {home.forge.tool}
              {home.who ? ` · ${home.who}` : ''}
            </span>
          )}
        </div>
      </div>
      <div className="tr-header-end">
        <div className="tr-header-tools">
          <SettingsLink open={onSettings} from="app" />
          <ThemeToggle
            onPick={(next) => {
              // No settings read (an older app): the switch holds for this visit.
              if (!settings.payload) applyTheme(next)
              else void settings.save((stored) => ({ ...stored, theme: next }))
            }}
          />
        </div>
        <span className="tr-version">tranchant {TRANCHANT_VERSION}</span>
      </div>
    </header>
  )
  if (onSettings)
    return (
      <div className="tr-app tr-home">
        {header}
        <SettingsView
          from="app"
          category={categoryOf(hash)}
          settings={settings.payload}
          offline={false}
          unavailable={settings.unavailable}
          error={settings.error}
          onDismiss={settings.dismiss}
          onSave={(change) => void settings.save(change)}
        />
      </div>
    )
  return (
    <div className="tr-app tr-home">
      {header}

      {settings.error && (
        <p className="tr-notice" role="status">
          The change was not kept: {settings.error}
          <button
            type="button"
            className="tr-btn tr-btn--link"
            onClick={settings.dismiss}
          >
            dismiss
          </button>
        </p>
      )}
      {homeError && (
        <p className="tr-notice" role="alert">
          {homeError}
        </p>
      )}
      {home?.settingsProblem && (
        <p className="tr-notice" role="alert">
          The settings file cannot be read, so the defaults apply: {home.settingsProblem}
        </p>
      )}
      {home?.reason && (
        <p className="tr-notice" role="alert">
          Nothing to list: {home.reason}
        </p>
      )}
      {home?.forge && login && !login.ok && (
        <div className="tr-notice tr-hm-login" role="alert">
          <span>
            You are not logged in to {home.forge.tool} on {home.forge.host}: {login.said}.{' '}
            {login.command ? (
              <>
                Run <code className="tr-code">{login.command}</code> in a terminal, then
                check again.
              </>
            ) : (
              <>Install it, or check that it answers, then check again.</>
            )}{' '}
            Tranchant never asks for a token: the CLI’s own login is the only one it uses.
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
        <div className="tr-hm-main">
          <section
            className="tr-hm-list"
            aria-label={`${kind.heading} of ${home.forge?.path ?? home.name}`}
          >
            <div className="tr-hm-bar">
              <h2 className="tr-hm-heading">
                {kind.heading}{' '}
                <span>
                  {payload
                    ? filtersOn
                      ? `${kept.length} of ${all.length}`
                      : String(all.length)
                    : ''}
                </span>
              </h2>
              <div className="tr-hm-filters" role="group" aria-label="Filters">
                <span className="tr-muted">Only</span>
                {FILTERS.map((one) => (
                  <button
                    key={one.key}
                    type="button"
                    className="tr-hm-chip"
                    aria-pressed={filters[one.key]}
                    title={one.title(kind.many)}
                    onClick={() =>
                      setFilters((was) => ({ ...was, [one.key]: !was[one.key] }))
                    }
                  >
                    {filters[one.key] && '✓ '}
                    {one.label} <span className="tr-hm-count">{counts[one.key]}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="tr-hm-search">
              <label className="tr-sr" htmlFor="tr-hm-q">
                Filter by title, author or branch
              </label>
              <input
                id="tr-hm-q"
                className="tr-input"
                type="search"
                value={query}
                placeholder="Filter by title, author or branch"
                onChange={(event) => setQuery(event.target.value)}
              />
              <span className="tr-hm-source" role="status">
                {payload && (
                  <span>
                    Listed by <code>{payload.command}</code> ·{' '}
                    {listed === 'just now' ? listed : `${listed} ago`}
                  </span>
                )}
                <button
                  type="button"
                  className="tr-btn tr-btn--small"
                  onClick={() => {
                    setList(undefined)
                    void loadList()
                  }}
                >
                  Refresh
                </button>
              </span>
            </div>
            {list?.error && (
              <p className="tr-notice" role="alert">
                {list.error}
              </p>
            )}
            {!list && <p className="tr-loading">Listing…</p>}
            {!!payload?.unsized && (
              <p className="tr-muted tr-hm-help">
                {payload.unsized} of them without their size and checks: the forge did not
                give them.
              </p>
            )}
            {payload && shown.length > 0 && (
              <ul className="tr-hm-rows" aria-label={kind.heading}>
                {shown.map((request) => (
                  <Row
                    key={request.url}
                    request={request}
                    tool={tool}
                    current={request.url === current?.url}
                    onPick={() => setSelected(request.url)}
                  />
                ))}
              </ul>
            )}
            {payload && shown.length === 0 && (
              <div className="tr-hm-empty" role="status">
                <strong>
                  {query.trim() && kept.length
                    ? `No ${kind.one} matches “${query.trim()}”.`
                    : filters.assigned && !filters.mine
                      ? 'Nothing waits for you here.'
                      : filtersOn
                        ? `No open ${kind.one} of yours here.`
                        : `No open ${kind.one} here.`}
                </strong>
                <span className="tr-muted">
                  One opened or assigned later shows on Refresh.
                </span>
                <div className="tr-actions">
                  {filtersOn && all.length > 0 && (
                    <button
                      type="button"
                      className="tr-btn tr-btn--link"
                      onClick={() => setFilters({ assigned: false, mine: false })}
                    >
                      Show all {all.length}
                    </button>
                  )}
                  {query.trim() && (
                    <button
                      type="button"
                      className="tr-btn tr-btn--link"
                      onClick={() => setQuery('')}
                    >
                      Clear the search
                    </button>
                  )}
                </div>
              </div>
            )}
            <p className="tr-hm-foot tr-muted">
              {home.standalone
                ? 'Each review opens in a terminal of its own, a Claude Code session in this project.'
                : 'The agents run in the Claude Code session that opened this app.'}{' '}
              j/k move · a Assigned to me · m Mine
            </p>
          </section>

          <aside
            className="tr-hm-panel"
            aria-label={
              current
                ? `${refOf(tool, current.number)} ${current.title}`
                : 'Nothing picked'
            }
          >
            {current ? (
              <Panel
                request={current}
                tool={tool}
                standalone={home.standalone}
                started={started[current.url]}
                onAct={(action) => void pick(setStarted, current, action)}
              />
            ) : (
              <p className="tr-muted">
                Pick a {kind.one}: what Tranchant can do with it shows here.
              </p>
            )}
          </aside>
        </div>
      )}
    </div>
  )
}
