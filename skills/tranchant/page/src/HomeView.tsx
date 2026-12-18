import { useCallback, useEffect, useRef, useState } from 'react'
import { useSettings } from './api'
import {
  type AcrossPayload,
  aheadText,
  ageOf,
  choiceOf,
  filesText,
  filtered,
  type Filters,
  groupLabel,
  groupOfChoice,
  type HomePayload,
  headMoved,
  KINDS,
  type LensChoice,
  lensFlag,
  type LensesPayload,
  linesText,
  loginOfForge,
  matches,
  type PickAction,
  type HostAnswer,
  type PickAnswer,
  type PickStop,
  type ProjectsPayload,
  reasonAfter,
  refOf,
  relationOf,
  type Request,
  type RequestsPayload,
  sizeText,
  startedText,
  type Which,
  type WorktreeFlag,
} from './home'
import { CheckoutChoice } from './CheckoutChoice'
import { CheckoutsView } from './CheckoutsView'
import { call, commandOf, HomeError, said, settingsOf, trustOf } from './homeCall'
import { Hosts } from './Hosts'
import { PipelineChip, ReviewChip, Star } from './HomeParts'
import { openingOf } from './opening'
import {
  FRESH_LIST,
  type ListState,
  type Loaded,
  ProjectsView,
  type Tab,
  type Target,
} from './ProjectsView'
import { categoryOf, isSettingsHash } from './settings'
import { SettingsView } from './SettingsView'
import { Command, Splash } from './Splash'
import { applyTheme } from './theme'
import { SettingsLink, ThemeToggle } from './ThemeToggle'
import { formatTokens } from './tokens'
import { Update } from './Update'

/** How long a pick holds its request once handed on (to a host: once answered): then it can be picked again. */
const PICK_MS = 30_000
/** How often the panel asks what the host made of a pick. */
const HOST_POLL_MS = 1000
/** A host that said nothing of a pick in this long is not waited for any more. */
const HOST_ANSWER_MS = 10 * 60_000
/** The standalone app stops once no page asks it anything for 30 minutes: an open page asks this often. */
const HEARTBEAT_MS = 60_000

/** Whether something is being typed that a reload would throw away. */
function midTyping() {
  const at = document.activeElement
  return (
    (at instanceof HTMLInputElement || at instanceof HTMLTextAreaElement) &&
    at.value !== ''
  )
}
/** How long the opening shows every check passed before the list opens by itself. */
const OPEN_MS = 1200

type Started = Record<
  string,
  {
    action: PickAction
    answer?: PickAnswer
    error?: string
    command?: string
    /** The settings file, where a terminal that did not open can be named. */
    settings?: string
    stop?: PickStop
    /** A checkout Claude Code was never trusted in: the host cannot start there. */
    trust?: string
    /** What the host said once it served the pick. */
    served?: string
    /** The page is going to the review the host serves. */
    opening?: true
  }
>

/**
 * A review once more (`flag`), or the review a stop named to open; `group`
 * the lenses a review runs: a group, `null` every lens that is on.
 */
type PickMore = { flag?: WorktreeFlag; review?: string; group?: string | null }

/** Why the server would not take the review's worktree, when it said. */
function stopOf(error: unknown): PickStop | undefined {
  if (!(error instanceof HomeError)) return undefined
  const { body } = error
  if (!body || typeof body !== 'object' || !('stop' in body)) return undefined
  const { stop } = body
  return stop && typeof stop === 'object' && 'kind' in stop && 'worktree' in stop
    ? // The server is ours: its stop has the shape it documents.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      (stop as PickStop)
    : undefined
}

/** Asks until the host answered pick `id` of `url`, served or refused in its words, or until `until`. */
async function hostAnswer(
  url: string,
  id: string,
  until: number,
): Promise<Exclude<HostAnswer, { waiting: true }>> {
  const answer = await call<HostAnswer>(
    `/api/home/pick?url=${encodeURIComponent(url)}&id=${encodeURIComponent(id)}`,
  )
  if (!('waiting' in answer)) return answer
  if (Date.now() > until)
    return {
      refused: true,
      said: 'The background session said nothing of this pick in 10 minutes: pick it again.',
    }
  await new Promise((done) => setTimeout(done, HOST_POLL_MS))
  return hostAnswer(url, id, until)
}

/** Each pick's own mark, and each request's latest: an earlier pick's late write or forget leaves a later one's be. */
let picks = 0
const latest = new Map<string, number>()

/** Asks the home to act on `request`: handed on at once, or refused in the server's words. */
async function pick(
  setStarted: (change: (all: Started) => Started) => void,
  request: Request,
  action: PickAction,
  { flag, review, group }: PickMore = {},
) {
  picks += 1
  const run = picks
  latest.set(request.url, run)
  const mine = () => latest.get(request.url) === run
  const set = (entry: Started[string]) => {
    if (mine()) setStarted((all) => ({ ...all, [request.url]: entry }))
  }
  set({ action })
  const forget = () => {
    if (!mine()) return
    latest.delete(request.url)
    setStarted((all) => {
      const { [request.url]: _done, ...rest } = all
      return rest
    })
  }
  try {
    const answer = await call<PickAnswer>('/api/home/pick', {
      method: 'POST',
      body: JSON.stringify({
        url: request.url,
        action,
        ...(flag && { [flag]: true }),
        ...(review && { review }),
        ...(group !== undefined && { group }),
      }),
    })
    set({ action, answer })
    // A host holds the request until it answers: its claim, on disk.
    if (answer.via === 'host' && answer.pick) {
      const outcome = await hostAnswer(
        request.url,
        answer.pick,
        Date.now() + HOST_ANSWER_MS,
      )
      if ('refused' in outcome) return set({ action, error: outcome.said })
      // The app shows the review itself; a pick another one replaced opens nothing.
      if (outcome.open && mine()) {
        set({ action, answer, served: outcome.said, opening: true })
        return location.assign(outcome.open)
      }
      set({ action, answer, served: outcome.said })
    }
    // Whatever the session, the host or the terminal made of it: the request can be picked again.
    setTimeout(forget, PICK_MS)
  } catch (error) {
    const command = commandOf(error)
    const settings = settingsOf(error)
    const stop = stopOf(error)
    const trust = trustOf(error)
    set({
      action,
      error: said(error),
      ...(command && { command }),
      ...(settings && { settings }),
      ...(stop && { stop }),
      ...(trust && { trust }),
    })
  }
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
          <ReviewChip review={request.review} />
        </span>
      </button>
    </li>
  )
}

/** A request's lenses, as the server read them for its project, or why it could not. */
type LensesRead = { url: string; payload?: LensesPayload; error?: string }

/** From this many reviewers at once, the panel says a group runs fewer. */
const MANY_REVIEWERS = 12

/**
 * The Lenses select before a review starts: every lens that is on, or one
 * of the project's groups; the lenses that run (a process's stages), and
 * what it should spend from the project's past reviews.
 */
function LensPick({
  read,
  choice,
  busy,
  onChoose,
}: {
  read: LensesRead | undefined
  choice: LensChoice | undefined
  busy: boolean
  onChoose: (choice: LensChoice) => void
}) {
  if (!read || (!read.payload && !read.error))
    return <p className="tr-muted tr-hm-help">Reading the lenses…</p>
  if (!read.payload)
    return (
      <p className="tr-muted tr-hm-help">
        The lenses cannot be read here ({read.error}): the review runs what the project
        sets.
      </p>
    )
  const { payload } = read
  const picked = choiceOf(payload, choice)
  const group = payload.groups.find((one) => one.name === picked)
  const lenses = group ? group.lenses : payload.every.lenses
  const estimate = group ? group.estimate : payload.every.estimate
  const process = !!group?.stages
  return (
    <div className="tr-hm-lenses">
      <label className="tr-field-label" htmlFor="tr-hm-lens-set">
        Lenses
      </label>
      <select
        id="tr-hm-lens-set"
        className="tr-input tr-select"
        value={picked}
        disabled={busy}
        aria-describedby="tr-hm-lens-what"
        onChange={(event) => onChoose(event.target.value)}
      >
        <option value="">Every lens that is on · {payload.every.lenses.length}</option>
        {payload.groups.length > 0 && (
          <optgroup label="Groups">
            {payload.groups.map((one) => (
              <option key={one.name} value={one.name}>
                {groupLabel(one, one.name === payload.default)}
              </option>
            ))}
          </optgroup>
        )}
      </select>
      <p id="tr-hm-lens-what" className="tr-muted tr-hm-help">
        {!group
          ? 'Every lens on for this project: the recipe’s and those you added.'
          : process
            ? 'Runs as written, its stages in turn; Tranchant’s summary and verification only where it has none.'
            : group.name === payload.default
              ? 'The project’s default group.'
              : `A group of this project’s${group.scope === 'global' ? ', from your global groups' : ''}.`}
      </p>
      {process ? (
        group?.stages?.length ? (
          <ol className="tr-hm-stages" aria-label="Its stages">
            {group.stages.map((stage) => (
              <li key={stage}>{stage}</li>
            ))}
          </ol>
        ) : null
      ) : lenses.length ? (
        <ul className="tr-hm-lens-list" aria-label="The lenses that run">
          {lenses.map((name) => (
            <li key={name}>{name}</li>
          ))}
        </ul>
      ) : (
        <p className="tr-hm-help">No lens runs: turn one on in Settings › Lenses.</p>
      )}
      {!group && lenses.length >= MANY_REVIEWERS && (
        <p className="tr-hm-help">
          {lenses.length} reviewers at once. A group runs fewer
          {payload.groups.length
            ? '.'
            : ': make one in Settings › Lenses › Groups, on a review’s page.'}
        </p>
      )}
      <div className="tr-hm-estimate" role="status">
        {estimate && <strong>≈ {formatTokens(estimate.tokens)} tokens</strong>}
        <span className="tr-muted tr-hm-help">
          {aheadText(estimate, process, payload.files !== undefined)}
        </span>
      </div>
      {payload.problems?.map((problem) => (
        <p key={problem} className="tr-notice tr-hm-said" role="alert">
          {problem}
        </p>
      ))}
    </div>
  )
}

/** The picked request's number, title and chips. */
function PanelHead({ request, tool }: { request: Request; tool: 'gh' | 'glab' }) {
  return (
    <div className="tr-hm-panel-head">
      <span className="tr-hm-ref">{refOf(tool, request.number)}</span>
      <h2>{request.title}</h2>
      <div className="tr-hm-chips">
        {request.draft && <span className="tr-chip tr-chip--warn">Draft</span>}
        {request.pipeline && (
          <PipelineChip pipeline={request.pipeline} word={KINDS[tool].checks} />
        )}
        {request.mine && <span className="tr-chip tr-chip--ours">yours</span>}
        {request.forMe && (
          <span className="tr-chip tr-chip--theirs">{relationOf(request)}</span>
        )}
      </div>
    </div>
  )
}

/**
 * The picked request, and what Tranchant can do with it. With no checkout to
 * run in: in the app, the choice of one; in a session, nothing but look.
 */
function Panel({
  request,
  tool,
  path,
  standalone,
  terminal,
  list,
  started,
  onAct,
  onKept,
}: {
  request: Request
  tool: 'gh' | 'glab'
  path: string
  standalone: boolean
  terminal: HomePayload['terminal']
  list: RequestsPayload | undefined
  started: Started[string] | undefined
  onAct: (action: PickAction, more?: PickMore) => void
  onKept: (url: string) => void
}) {
  const noCheckout = list?.noCheckout
  const kind = KINDS[tool]
  const moved = headMoved(request)
  const busy = started !== undefined && !started.error
  const [read, setRead] = useState<LensesRead>()
  // Kept from one request to the next: the same project's groups, most often.
  const [chosen, setChosen] = useState<{
    project: string | undefined
    choice: LensChoice
  }>()
  // Another project's choice is none here: its groups are not these.
  const choice = chosen && chosen.project === list?.project ? chosen.choice : undefined
  useEffect(() => {
    if (noCheckout) return undefined
    let current = true
    call<LensesPayload>(`/api/home/lenses?url=${encodeURIComponent(request.url)}`)
      .then((payload) => {
        if (current) setRead({ url: request.url, payload })
        return undefined
      })
      .catch((failure: unknown) => {
        if (current) setRead({ url: request.url, error: said(failure) })
      })
    return () => {
      current = false
    }
  }, [request.url, noCheckout])
  const lenses = read?.url === request.url ? read : undefined
  const group = lenses?.payload
    ? groupOfChoice(lenses.payload, choiceOf(lenses.payload, choice))
    : undefined
  // Started before the lenses are read, a review would run the default group, not the choice shown.
  const reading = !noCheckout && !lenses?.payload && !lenses?.error
  const review = (more: PickMore = {}) =>
    onAct('review', { ...more, ...(group !== undefined && { group }) })
  const act = (action: PickAction, more?: PickMore) =>
    action === 'review' ? review(more) : onAct(action, more)
  const lensPick = (
    <LensPick
      read={lenses}
      choice={choice}
      busy={busy}
      onChoose={(next) => setChosen({ project: list?.project, choice: next })}
    />
  )
  const command = `Same as /tranchant review ${request.url}${lensFlag(group)}`
  const fallback =
    terminal && 'none' in terminal
      ? `a terminal instead, and none is found on this machine: ${terminal.none}`
      : terminal
        ? `a terminal instead: ${terminal.name}`
        : 'a terminal instead'
  const where = standalone
    ? `It runs in a Claude Code session in the background, in this project, on your subscription; a Claude Code with no background sessions opens ${fallback}.`
    : 'It runs in the Claude Code session that opened this app.'
  if (noCheckout && !list?.cache)
    return (
      <>
        <PanelHead request={request} tool={tool} />
        <a
          className="tr-btn tr-btn--link"
          href={request.url}
          target="_blank"
          rel="noreferrer noopener"
        >
          Open on {kind.site}
        </a>
        <section className="tr-hm-act tr-hm-act--warn" aria-label="No checkout">
          <h3>No checkout of {path} to review in</h3>
          <p className="tr-hm-help">
            The reviewers read the files around the change, and a fix is made in a working
            tree: Tranchant reviews in a checkout. Here, {noCheckout}.
          </p>
          <code className="tr-hm-cmd">Same as /tranchant review {request.url}</code>
        </section>
      </>
    )
  if (noCheckout && list?.cache)
    return (
      <>
        <PanelHead request={request} tool={tool} />
        <a
          className="tr-btn tr-btn--link"
          href={request.url}
          target="_blank"
          rel="noreferrer noopener"
        >
          Open on {kind.site}
        </a>
        <p className="tr-muted tr-hm-help">Here, {noCheckout}.</p>
        <CheckoutChoice
          // A choice of its own per project: another project's starts afresh.
          key={list.project}
          projectKey={list.project}
          path={path}
          cache={list.cache}
          {...(list.clone && { clone: list.clone })}
          requestUrl={request.url}
          onKept={onKept}
        />
      </>
    )
  return (
    <>
      <PanelHead request={request} tool={tool} />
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
            <ReviewChip review={request.review} />{' '}
            {ageOf(request.review.createdAt) &&
              `started ${ageOf(request.review.createdAt)} ago`}
          </p>
          {moved && (
            <p className="tr-hm-help">
              Commits landed since: its review read{' '}
              <code>{request.review.headSha?.slice(0, 7)}</code>, the head is now{' '}
              <code>{request.head?.slice(0, 7)}</code>.
            </p>
          )}
          {lensPick}
          <div className="tr-actions">
            <button
              type="button"
              className={moved ? 'tr-btn' : 'tr-btn tr-btn--primary'}
              disabled={busy}
              onClick={() => onAct('open')}
            >
              Open the review
            </button>
            <button
              type="button"
              className={moved ? 'tr-btn tr-btn--primary' : 'tr-btn'}
              disabled={busy || reading}
              onClick={() => review()}
            >
              {moved ? 'Review the new head' : 'Review it again'}
            </button>
          </div>
          <code className="tr-hm-cmd">{command}</code>
          <p className="tr-muted tr-hm-help">{where}</p>
        </section>
      ) : (
        <section className="tr-hm-act tr-hm-act--primary" aria-label="Review it">
          <h3>{request.mine ? 'Review it yourself' : 'Review it'}</h3>
          <p className="tr-hm-help">
            Fetches its head into a worktree of its own, builds the lenses, then the
            review opens {standalone ? 'here' : 'in a new tab'}: this checkout’s files are
            not touched. {where}
          </p>
          {lensPick}
          <div className="tr-actions">
            <button
              type="button"
              className="tr-btn tr-btn--primary tr-btn--big"
              disabled={busy || reading}
              onClick={() => review()}
            >
              Start the review
            </button>
          </div>
          <code className="tr-hm-cmd">{command}</code>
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

      {started?.stop ? (
        <StopBox
          stop={started.stop}
          said={started.error ?? ''}
          number={refOf(tool, request.number)}
          busy={busy}
          onAct={act}
        />
      ) : (
        started && (
          <div
            className={started.error ? 'tr-notice tr-hm-said' : 'tr-hm-said'}
            role="status"
          >
            {started.error ? (
              <>
                <span>{started.error}</span>
                {started.trust && (
                  <TrustBox key={request.url} url={request.url} dir={started.trust} />
                )}
                {started.command && (
                  <>
                    <span>Paste this in a terminal of your own:</span>
                    <Command command={started.command} />
                  </>
                )}
                {started.settings && (
                  <span>
                    Or name your terminal once: <a href="#settings/agents">Terminal</a>,
                    in Settings › Agents, or <code>terminal</code> in{' '}
                    <code>{started.settings}</code>.
                  </span>
                )}
              </>
            ) : started.served ? (
              started.opening ? (
                <span className="tr-hm-wait">
                  <span className="tr-spinner" aria-hidden="true" />
                  Ready: {started.served} Opening it…
                </span>
              ) : (
                <span>Ready: {started.served}</span>
              )
            ) : started.answer ? (
              // A host answers later, and the page waits for it; a session or a terminal says the rest itself.
              started.answer.via === 'host' ? (
                <span className="tr-hm-wait">
                  <span className="tr-spinner" aria-hidden="true" />
                  {startedText(started.answer)}
                </span>
              ) : (
                <span>{startedText(started.answer)}</span>
              )
            ) : (
              <span className="tr-hm-wait tr-muted">
                <span className="tr-spinner" aria-hidden="true" />
                Handing it on…
              </span>
            )}
          </div>
        )
      )}
    </>
  )
}

/**
 * Trust this folder: a terminal running Claude Code in the checkout, where it
 * asks once whether to trust it; then the review can start in the background.
 */
function TrustBox({ url, dir }: { url: string; dir: string }) {
  const [state, setState] = useState<
    { busy: true } | { opened: string } | { error: string; command?: string }
  >()
  const open = async () => {
    setState({ busy: true })
    try {
      const opened = await call<{ terminal: string }>('/api/home/trust', {
        method: 'POST',
        body: JSON.stringify({ url }),
      })
      setState({ opened: opened.terminal })
    } catch (error) {
      const command = commandOf(error)
      setState({ error: said(error), ...(command && { command }) })
    }
  }
  return (
    <>
      <button
        type="button"
        className="tr-btn tr-btn--secondary"
        disabled={state !== undefined && 'busy' in state}
        onClick={() => void open()}
      >
        Trust this folder
      </button>
      {state && 'opened' in state && (
        <span>
          Claude Code opened in {state.opened}, in {dir}: accept its trust prompt, then
          start the review again.
        </span>
      )}
      {state && 'error' in state && (
        <>
          <span>{state.error}</span>
          {state.command && <Command command={state.command} />}
        </>
      )}
    </>
  )
}

/**
 * Why the review's worktree cannot be taken now, and what can be done: open
 * the review there, or review once more (a second worktree, or, when the
 * earlier review read another head, that one's replaced).
 */
function StopBox({
  stop,
  said: why,
  number,
  busy,
  onAct,
}: {
  stop: PickStop
  said: string
  number: string
  busy: boolean
  onAct: (action: PickAction, more?: PickMore) => void
}) {
  const held = stop.kind === 'held'
  const taken = stop.kind === 'taken'
  const sha = stop.headSha?.slice(0, 7)
  return (
    <section
      className={held ? 'tr-hm-act tr-hm-stop tr-hm-stop--held' : 'tr-hm-act tr-hm-stop'}
      role={held ? 'status' : 'alert'}
      aria-label="Its worktree"
    >
      <h3>
        {held
          ? `${number}${sha ? ` at ${sha}` : ''} is already under review`
          : taken
            ? `A worktree of ${number} is still there`
            : stop.kind === 'work'
              ? `The worktree of ${number} holds work`
              : `${number} could not be prepared`}
      </h3>
      <p className="tr-hm-help">{why}</p>
      {stop.command && <code className="tr-hm-cmd">{stop.command}</code>}
      {(held || taken) && (
        <div className="tr-actions">
          <button
            type="button"
            className="tr-btn tr-btn--primary"
            disabled={busy}
            onClick={() => onAct('open', stop.review ? { review: stop.review } : {})}
          >
            {held ? 'Open that review' : 'Open the earlier review'}
          </button>
          <button
            type="button"
            className="tr-btn"
            disabled={busy}
            onClick={() => onAct('review', { flag: held ? 'again' : 'replace' })}
          >
            {held ? 'Review it again anyway' : 'Replace its worktree and continue'}
          </button>
          {taken && (
            <button
              type="button"
              className="tr-btn"
              disabled={busy}
              onClick={() => onAct('review', { flag: 'again' })}
            >
              Review it in a worktree of its own
            </button>
          )}
        </div>
      )}
      <p className="tr-muted tr-hm-help">
        {held
          ? 'A second review of the same head runs its own reviewers in a worktree of its own: it spends as much again.'
          : taken
            ? 'Replacing keeps the earlier review’s findings and decisions, but its worktree then holds the new head: a fix of it would run on those files. Refused while it or one of its fixes runs, or while its worktree holds changes. A worktree of its own keeps both reviews: the new one runs its own reviewers and spends as much again.'
            : stop.kind === 'work'
              ? 'A fix left uncommitted, or a commit made there, keeps the worktree: commit and push it, or discard it, then review again.'
              : 'Nothing was started: your checkout’s files were not touched.'}
      </p>
    </section>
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

/** Where the home is: a project's list (the folder's, or `key`), the user's projects, or the checkouts and cache. */
type Place =
  | { kind: 'project'; key?: string; path?: string; host?: string }
  | { kind: 'projects' }
  | { kind: 'checkouts'; from: Place }

/**
 * Tranchant opened on no review, the app: it opens on its checks (Splash),
 * then the project's open pull or merge requests, listed with its CLI once
 * the user is logged in to it, two filters and a search over them, and the
 * one picked shown beside the list with what Tranchant can do with it.
 * Outside a project, or back from one, the user's projects (ProjectsView),
 * each a list of its own. The gear opens the Settings, the same page as a
 * review's.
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
  const [replacedBy, setReplacedBy] = useState<string>()
  const [opened, setOpened] = useState(false)
  const [place, setPlace] = useState<Place>()
  const [tab, setTab] = useState<Tab>('projects')
  const [listState, setListState] = useState<ListState>(FRESH_LIST)
  const [projects, setProjects] = useState<Loaded<ProjectsPayload>>()
  const [across, setAcross] = useState<Record<Which, Loaded<AcrossPayload>>>({
    assigned: undefined,
    mine: undefined,
  })
  const [favorites, setFavorites] = useState<string[]>()
  const [starring, setStarring] = useState<string>()
  const [starError, setStarError] = useState<string>()
  // Read by loadList: a 409 runs the opening again once the list is open, never in a loop.
  const openedRef = useRef(false)
  useEffect(() => {
    openedRef.current = opened
  }, [opened])
  // The project whose list was asked last ('' the folder's): an older answer arriving later is dropped.
  const askedRef = useRef('')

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

  const reopen = useCallback(() => {
    setOpened(false)
    setPlace(undefined)
    setHome(undefined)
    setHomeError(undefined)
    setList(undefined)
    setProjects(undefined)
    setAcross({ assigned: undefined, mine: undefined })
    void loadHome()
  }, [loadHome])

  const loadList = useCallback(
    async (key?: string) => {
      const route = key
        ? `/api/home/requests?project=${encodeURIComponent(key)}`
        : '/api/home/requests'
      askedRef.current = key ?? ''
      try {
        const payload = await call<RequestsPayload>(route)
        if (askedRef.current !== (key ?? '')) return undefined
        setList({ payload })
        return payload
      } catch (error) {
        if (askedRef.current !== (key ?? '')) return undefined
        // Logged out since the list opened: the opening says what to do.
        if (
          !key &&
          error instanceof HomeError &&
          error.status === 409 &&
          openedRef.current
        )
          reopen()
        else setList({ error: said(error) })
        return undefined
      }
    },
    [reopen],
  )
  // The projects and both lists across them: the tabs' counts, and what waits in each project.
  const loadProjects = useCallback(async () => {
    const one = async <T,>(route: string, set: (loaded: Loaded<T>) => void) => {
      try {
        set({ payload: await call<T>(route) })
      } catch (error) {
        set({ error: said(error) })
      }
    }
    await Promise.all([
      one<ProjectsPayload>('/api/home/projects', (loaded) => {
        setProjects(loaded)
        if (loaded?.payload) setFavorites(loaded.payload.favorites)
      }),
      ...(['assigned', 'mine'] as const).map((which) =>
        one<AcrossPayload>(`/api/home/across?which=${which}`, (loaded) =>
          setAcross((was) => ({ ...was, [which]: loaded })),
        ),
      ),
    ])
  }, [])

  const login = home && loginOfForge(home)
  const ready = login?.ok === true
  // Outside a project, either CLI logged in lists the user's projects.
  const elsewhere = !!home && !home.forge && home.logins.some((one) => one.ok)
  useEffect(() => {
    if (ready) void Promise.resolve().then(() => loadList())
  }, [ready, loadList])
  useEffect(() => {
    if (elsewhere) void Promise.resolve().then(loadProjects)
  }, [elsewhere, loadProjects])

  const opening = openingOf({ home, homeError, list, projects })
  useEffect(() => {
    if (!opening.ready || opened) return undefined
    const timer = setTimeout(() => setOpened(true), OPEN_MS)
    return () => clearTimeout(timer)
  }, [opening.ready, opened])

  // An open page keeps the standalone app running, and its "listed … ago" fresh.
  // Another Tranchant answering there since (an update took the app's port) serves another page than this one.
  const served = home && { version: home.version, root: home.root }
  const servedBy = useRef(served)
  useEffect(() => {
    servedBy.current = served
  })
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now())
      fetch('/api/health')
        .then((response) => response.json())
        .then((health: { version?: string; root?: string }) => {
          const mine = servedBy.current
          if (!mine || typeof health.version !== 'string') return undefined
          if (health.version === mine.version && health.root === mine.root)
            return undefined
          // What is being typed is not thrown away: the page says so, and waits.
          if (midTyping()) return setReplacedBy(health.version)
          return window.location.reload()
        })
        .catch(() => undefined)
    }, HEARTBEAT_MS)
    return () => clearInterval(timer)
  }, [])

  const where: Place = place ?? (home?.forge ? { kind: 'project' } : { kind: 'projects' })
  const inProject = where.kind === 'project'
  const inCheckouts = where.kind === 'checkouts'

  const toProjects = (to: Tab = tab) => {
    setTab(to)
    setPlace({ kind: 'projects' })
    if (!projects?.payload) void loadProjects()
  }
  const toProject = ({ key, path, host }: Target, select?: string) => {
    const here = home?.forge?.key === key
    setPlace({ kind: 'project', ...(!here && { key, path, host }) })
    setFilters({ assigned: false, mine: false })
    setQuery('')
    setSelected(select)
    setList(undefined)
    void loadList(here ? undefined : key)
  }
  // A checkout kept for the listed project: the list again, then its review starts, unless it has one there.
  const keep = async (url: string) => {
    const again = await loadList(where.kind === 'project' ? where.key : undefined)
    const found = again?.requests.find((one) => one.url === url)
    if (again?.checkout && found && !found.review) await pick(setStarted, found, 'review')
  }
  const star = async (key: string, on: boolean) => {
    setStarring(key)
    try {
      const answer = await call<{ favorites: string[] }>('/api/home/favorite', {
        method: 'POST',
        body: JSON.stringify({ key, on }),
      })
      setFavorites(answer.favorites)
      setStarError(undefined)
    } catch (error) {
      setStarError(said(error))
    } finally {
      setStarring(undefined)
    }
  }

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
    if (!inProject) return undefined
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
  }, [current, shown, inProject])

  const listed = payload ? ageOf(payload.listedAt, now) : ''
  if (!opened || !home)
    return (
      <div className="tr-app tr-home">
        <Splash
          opening={opening}
          home={home}
          onAgain={reopen}
          onOpen={() => setOpened(true)}
          onProjects={() => {
            setOpened(true)
            toProjects('projects')
          }}
        />
      </div>
    )

  const starred = new Set(favorites ?? home.favorites)
  // Until another project's list answers, the header names it from where it was opened.
  const other = where.kind === 'project' && where.key ? where : undefined
  const listKey = payload?.project ?? other?.key ?? home.forge?.key
  const listPath = payload?.path ?? other?.path ?? home.forge?.path ?? home.name
  const listHost = payload?.host ?? other?.host ?? home.forge?.host
  const listWeb = payload?.web ?? (other ? `https://${other.key}` : home.forge?.web)
  const listLogin = home.logins.find((one) => one.ok && one.host === listHost)
  const checkout = payload ? payload.checkout : other ? undefined : home.project
  const projectsProblem = starError ?? payload?.projectsProblem ?? home.projectsProblem
  const anyLogin = home.logins.some((one) => one.ok)
  const header = (
    <header className="tr-header">
      <div className="tr-header-main">
        {inProject && anyLogin && (
          <button
            type="button"
            className="tr-btn tr-btn--link tr-hm-back"
            onClick={() => toProjects()}
          >
            ‹ Your projects
          </button>
        )}
        {where.kind === 'checkouts' && (
          <button
            type="button"
            className="tr-btn tr-btn--link tr-hm-back"
            onClick={() => setPlace(where.from)}
          >
            ‹ Back
          </button>
        )}
        <div className="tr-hm-title-row">
          <h1>
            {inProject ? listPath : inCheckouts ? 'Checkouts and cache' : 'Your projects'}
          </h1>
          {inProject && listKey && (
            <Star
              className="tr-pj-star tr-pj-star--head"
              path={listPath}
              on={starred.has(listKey)}
              busy={starring === listKey}
              onToggle={() => void star(listKey, !starred.has(listKey))}
            />
          )}
        </div>
        <div className="tr-header-meta">
          {inProject ? (
            <>
              {(payload || !other) && (
                <code
                  className={checkout ? 'tr-branch' : 'tr-branch tr-hm-nocheckout'}
                  title="The checkout it reviews in"
                >
                  {checkout ?? 'no checkout to review in'}
                </code>
              )}
              {listHost && (
                <a
                  className="tr-chip"
                  href={listWeb}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  {listHost}
                </a>
              )}
              {listLogin && (
                <span
                  className="tr-hm-who"
                  title={`Logged in to ${listLogin.host} with ${listLogin.tool} (${listLogin.tool} auth status)`}
                >
                  ✓ {listLogin.tool}
                  {listLogin.who ? ` · ${listLogin.who}` : ''}
                </span>
              )}
            </>
          ) : inCheckouts ? null : (
            <>
              <code
                className="tr-branch"
                title={
                  home.reason ? `Not a project: ${home.reason}` : 'Where the app opened'
                }
              >
                {home.project}
                {home.forge || home.reason ? '' : ' · not a project'}
              </code>
              {home.reason && (
                <span className="tr-muted tr-hm-reason">
                  {reasonAfter(home.reason, home.project)}
                </span>
              )}
              {home.logins
                .filter((one) => one.ok)
                .map((one) => (
                  <span
                    key={`${one.tool} ${one.host}`}
                    className="tr-hm-who"
                    title={`Logged in to ${one.host} with ${one.tool} (${one.tool} auth status)`}
                  >
                    ✓ {one.tool} · {one.who ?? one.host}
                  </span>
                ))}
            </>
          )}
        </div>
      </div>
      <div className="tr-header-end">
        {!inCheckouts && home.standalone && (
          <button
            type="button"
            className="tr-btn tr-btn--small"
            title="Where Tranchant reviews each project, and its cache of clones"
            onClick={() => setPlace({ kind: 'checkouts', from: where })}
          >
            Checkouts and cache
          </button>
        )}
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

      {replacedBy && (
        <p className="tr-notice" role="status">
          Tranchant was updated to {replacedBy}: this page is the old one.{' '}
          <button
            type="button"
            className="tr-btn tr-btn--small"
            onClick={() => window.location.reload()}
          >
            Reload
          </button>
        </p>
      )}
      {home.standalone && <Update />}
      {home.standalone && <Hosts />}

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
      {home.settingsProblem && (
        <p className="tr-notice" role="alert">
          The settings file cannot be read, so the defaults apply: {home.settingsProblem}
        </p>
      )}
      {projectsProblem && (
        <p className="tr-notice" role="alert">
          The favorites and checkouts cannot be kept: {projectsProblem}
        </p>
      )}
      {inCheckouts && <CheckoutsView now={now} />}
      {where.kind === 'projects' && (
        <ProjectsView
          tab={tab}
          onTab={setTab}
          projects={projects}
          across={across}
          favorites={favorites ?? home.favorites}
          starring={starring}
          onStar={(key, on) => void star(key, on)}
          onRefresh={() => {
            setProjects(undefined)
            setAcross({ assigned: undefined, mine: undefined })
            void loadProjects()
          }}
          onOpenProject={toProject}
          here={home.forge?.key}
          standalone={home.standalone}
          now={now}
          state={listState}
          onState={(change) => setListState((before) => ({ ...before, ...change }))}
        />
      )}
      {inProject && (ready || list || other) && (
        <div className="tr-hm-main">
          <section className="tr-hm-list" aria-label={`${kind.heading} of ${listPath}`}>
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
                    void loadList(where.kind === 'project' ? where.key : undefined)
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
                  {filters.assigned && !query.trim() && anyLogin && (
                    <button
                      type="button"
                      className="tr-btn tr-btn--secondary tr-btn--small"
                      onClick={() => toProjects('assigned')}
                    >
                      See what waits for you on other projects
                    </button>
                  )}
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
                ? 'Each review runs in a Claude Code session in the background, one per project.'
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
                path={listPath}
                standalone={home.standalone}
                terminal={home.terminal}
                list={payload}
                started={started[current.url]}
                onAct={(action, more) => void pick(setStarted, current, action, more)}
                onKept={(url) => void keep(url)}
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
