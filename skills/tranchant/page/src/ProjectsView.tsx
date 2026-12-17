import { useEffect } from 'react'
import {
  type Across,
  type AcrossPayload,
  acrossMatches,
  ageOf,
  countByProject,
  type Host,
  KINDS,
  onHost,
  type Project,
  projectMatches,
  type ProjectsPayload,
  refOf,
  relationOf,
  sectionsOf,
  type Which,
} from './home'
import { PipelineChip, ReviewChip, Star } from './HomeParts'

export type Tab = 'projects' | Which

/** A project to open the list of: its key, and what the header says until the list answers. */
export interface Target {
  key: string
  path: string
  host: string
}

/** A list as the page holds it: its answer, or why there is none; undefined while it is asked. */
export type Loaded<T> = { payload?: T; error?: string } | undefined

/** What the user set on the lists, kept while a project's list is open. */
export interface ListState {
  query: string
  host: string
  pickedKey?: string
  pickedUrl?: string
}

export const FRESH_LIST: ListState = { query: '', host: 'all' }

const TABS: { key: Tab; label: string; title: string }[] = [
  {
    key: 'projects',
    label: 'Projects',
    title: 'Every project the CLI reaches, favorites first',
  },
  {
    key: 'assigned',
    label: 'Assigned to me',
    title: 'Review requested from you, or assigned to you, on any project',
  },
  { key: 'mine', label: 'Mine', title: 'The ones you opened, on any project' },
]

/** The project a request across projects opens in. */
const targetOf = (request: Across): Target => ({
  key: request.project,
  path: request.path,
  host: request.host,
})

/** Whether a key press belongs to a field, not to the list's shortcuts. */
const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

/** One project of the list: its star, then a button that picks it. */
function ProjectRow({
  project,
  starred,
  showHost,
  waiting,
  current,
  busy,
  onStar,
  onPick,
  onOpen,
}: {
  project: Project
  starred: boolean
  showHost: boolean
  waiting: number
  current: boolean
  busy: boolean
  onStar: () => void
  onPick: () => void
  onOpen: () => void
}) {
  const slash = project.path.lastIndexOf('/')
  const pushed = project.pushedAt ? ageOf(project.pushedAt) : ''
  return (
    <li className="tr-pj-row" data-current={current}>
      <Star path={project.path} on={starred} busy={busy} onToggle={onStar} />
      <button
        type="button"
        className="tr-pj-open"
        aria-current={current ? 'true' : undefined}
        onClick={onPick}
        onDoubleClick={onOpen}
      >
        <span className="tr-pj-main">
          <span className="tr-pj-path">
            <span className="tr-pj-name" title={project.path}>
              <span className="tr-pj-ns">{project.path.slice(0, slash + 1)}</span>
              {project.path.slice(slash + 1)}
            </span>
            {showHost && <span className="tr-pj-host">{project.host}</span>}
          </span>
          <span className="tr-pj-sub">
            {project.description && (
              <span className="tr-pj-desc">{project.description}</span>
            )}
            {pushed && (
              <span>active {pushed === 'just now' ? pushed : `${pushed} ago`}</span>
            )}
          </span>
        </span>
        <span className={`tr-chip ${waiting ? 'tr-chip--theirs' : ''}`}>
          {waiting ? `${waiting} for you` : 'nothing for you'}
        </span>
        <span
          className={project.checkout ? 'tr-pj-co' : 'tr-pj-co tr-pj-co--none'}
          title={project.checkout ? `Checkout: ${project.checkout}` : undefined}
        >
          {project.checkout ?? 'no checkout yet'}
        </span>
      </button>
    </li>
  )
}

/** One request listed across projects: a button that picks it. */
function AcrossRow({
  request,
  showHost,
  showRelation,
  current,
  onPick,
  onOpen,
}: {
  request: Across
  showHost: boolean
  showRelation: boolean
  current: boolean
  onPick: () => void
  onOpen: () => void
}) {
  const relation = relationOf(request)
  const age = ageOf(request.updatedAt)
  return (
    <li className="tr-pj-row tr-pj-row--request" data-current={current}>
      <button
        type="button"
        className="tr-pj-open"
        aria-current={current ? 'true' : undefined}
        onClick={onPick}
        onDoubleClick={onOpen}
      >
        <span className="tr-pj-main">
          <span className="tr-pj-path">
            <span className="tr-hm-ref">{refOf(request.tool, request.number)}</span>{' '}
            <span className="tr-hm-title">{request.title}</span>
            {request.draft && <span className="tr-chip tr-chip--warn">Draft</span>}
          </span>
          <span className="tr-pj-sub">
            <span className="tr-pj-project">
              {showHost ? `${request.host}/${request.path}` : request.path}
            </span>
            {showRelation && relation && <span className="tr-hm-you">{relation}</span>}
            <span>{request.mine ? 'you' : `@${request.author}`}</span>
            {age && <span title={`Updated ${request.updatedAt}`}>{age} ago</span>}
          </span>
        </span>
        <span>
          {request.pipeline && (
            <PipelineChip pipeline={request.pipeline} word={KINDS[request.tool].checks} />
          )}
        </span>
        <span>
          <ReviewChip review={request.review} />
        </span>
      </button>
    </li>
  )
}

/** The picked project, and opening its list. */
function ProjectPanel({
  project,
  starred,
  waiting,
  mine,
  busy,
  onStar,
  onOpen,
}: {
  project: Project
  starred: boolean
  waiting: number
  mine: number
  busy: boolean
  onStar: () => void
  onOpen: () => void
}) {
  const kind = KINDS[project.tool]
  return (
    <>
      <div className="tr-hm-panel-head">
        <span className="tr-hm-ref">{project.host}</span>
        <h2>{project.path}</h2>
        <div className="tr-hm-chips">
          {starred && <span className="tr-chip tr-chip--warn">★ favorite</span>}
          <span className={`tr-chip ${waiting ? 'tr-chip--theirs' : ''}`}>
            {waiting
              ? `${waiting} ${waiting === 1 ? 'waits' : 'wait'} for you`
              : 'Nothing waits for you'}
          </span>
        </div>
      </div>
      <dl className="tr-hm-facts">
        <dt>About</dt>
        <dd>{project.description ?? 'no description'}</dd>
        <dt>Activity</dt>
        <dd>
          {project.pushedAt && ageOf(project.pushedAt)
            ? `${ageOf(project.pushedAt)} ago`
            : 'not given'}
        </dd>
        <dt>Yours</dt>
        <dd>
          {mine ? `${mine} open ${mine === 1 ? kind.one : kind.many}` : 'none open'}
        </dd>
        <dt>Checkout</dt>
        <dd>
          {project.checkout
            ? `${project.checkout}, where a home last listed it`
            : 'none recorded on this machine: run tranchant once in a clone of it to review its requests here'}
        </dd>
      </dl>
      <a
        className="tr-btn tr-btn--link"
        href={project.web}
        target="_blank"
        rel="noreferrer noopener"
      >
        Open on {kind.site}
      </a>
      <section className="tr-hm-act tr-hm-act--primary" aria-label={`Its ${kind.many}`}>
        <h3>Its {kind.many}</h3>
        <p className="tr-hm-help">
          Every open {kind.one} of {project.path}, with the filters Assigned to me and
          Mine: the same list as in its checkout.
        </p>
        <div className="tr-actions">
          <button type="button" className="tr-btn tr-btn--primary" onClick={onOpen}>
            Open its {kind.many}
          </button>
          <button type="button" className="tr-btn" disabled={busy} onClick={onStar}>
            {starred ? 'Remove from favorites' : '★ Add to favorites'}
          </button>
        </div>
      </section>
      <section className="tr-hm-act" aria-label="Kept on this machine">
        <h3>Kept on this machine</h3>
        <p className="tr-hm-help">
          Favorites, the last project opened and the checkouts its lists came from live in{' '}
          <code>projects.json</code>, beside settings.json (in{' '}
          <code>~/.config/tranchant</code> by default): nothing in any repository, nothing
          on the forge.
        </p>
      </section>
    </>
  )
}

/** The picked request of a list across projects, and opening it in its project. */
function AcrossPanel({
  request,
  checkout,
  canPick,
  onOpen,
}: {
  request: Across
  checkout: string | undefined
  /** Its list offers to review it: the folder's own project, or the app with its checkout. */
  canPick: boolean
  onOpen: () => void
}) {
  const kind = KINDS[request.tool]
  const age = ageOf(request.updatedAt)
  return (
    <>
      <div className="tr-hm-panel-head">
        <span className="tr-hm-ref">
          {refOf(request.tool, request.number)} · {request.host}
        </span>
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
        <dt>Project</dt>
        <dd>{request.path}</dd>
        <dt>Author</dt>
        <dd>{request.mine ? `${request.author} (you)` : request.author}</dd>
        <dt>Updated</dt>
        <dd>{age ? `${age} ago` : 'not given'}</dd>
        <dt>Checkout</dt>
        <dd>{checkout ?? 'none recorded on this machine'}</dd>
      </dl>
      <a
        className="tr-btn tr-btn--link"
        href={request.url}
        target="_blank"
        rel="noreferrer noopener"
      >
        Open on {kind.site}
      </a>
      <section className="tr-hm-act tr-hm-act--primary" aria-label="Review it">
        <h3>
          {request.review
            ? 'Its review'
            : request.mine
              ? 'Review it yourself'
              : 'Review it'}
        </h3>
        <p className="tr-hm-help">
          {canPick
            ? `Opens ${request.path}’s list on this ${kind.one}: review it, or open its review, from there.`
            : `Opens ${request.path}’s list on this ${kind.one}; reviewing it needs a checkout of it, and the list says how.`}
        </p>
        <div className="tr-actions">
          <button type="button" className="tr-btn tr-btn--primary" onClick={onOpen}>
            Open in {request.path.slice(request.path.lastIndexOf('/') + 1)}
          </button>
        </div>
      </section>
    </>
  )
}

/**
 * The user's projects, outside a project or back from one: three tabs, the
 * projects each CLI logged in reaches (favorites first, then what waits for
 * the user), and the requests assigned to them or theirs across projects;
 * a host filter when two hosts are listed. A pick opens its project's list.
 */
export function ProjectsView({
  tab,
  onTab,
  projects,
  across,
  favorites,
  starring,
  onStar,
  onRefresh,
  onOpenProject,
  here,
  standalone,
  now,
  state,
  onState,
}: {
  tab: Tab
  onTab: (tab: Tab) => void
  projects: Loaded<ProjectsPayload>
  across: Record<Which, Loaded<AcrossPayload>>
  favorites: string[]
  starring: string | undefined
  onStar: (key: string, on: boolean) => void
  onRefresh: () => void
  onOpenProject: (target: Target, select?: string) => void
  /** The folder's own project, whose requests a session reviews. */
  here: string | undefined
  standalone: boolean
  now: number
  state: ListState
  onState: (change: Partial<ListState>) => void
}) {
  const { query, host: hostFilter, pickedKey, pickedUrl } = state
  const setQuery = (next: string) => onState({ query: next })
  const setPickedKey = (next: string) => onState({ pickedKey: next })
  const setPickedUrl = (next: string) => onState({ pickedUrl: next })

  const hosts: Host[] = projects?.payload?.hosts ?? []
  const both = hosts.length > 1
  const host = both ? hostFilter : 'all'
  const listed = (projects?.payload?.projects ?? []).filter((one) =>
    onHost(one.host, host),
  )
  const assigned = (across.assigned?.payload?.requests ?? []).filter((one) =>
    onHost(one.host, host),
  )
  const mine = (across.mine?.payload?.requests ?? []).filter((one) =>
    onHost(one.host, host),
  )
  const waiting = countByProject(assigned)
  const yours = countByProject(mine)
  const sections = sectionsOf(
    listed,
    hosts.filter((one) => onHost(one.host, host)),
    favorites,
    waiting,
  )
  const favoritesShown = sections.favorites.filter((one) => projectMatches(one, query))
  const restShown = sections.rest.filter((one) => projectMatches(one, query))
  const projectRows = [...favoritesShown, ...restShown]
  const requests = (tab === 'mine' ? mine : assigned).filter((one) =>
    acrossMatches(one, query),
  )
  const checkoutOf = (key: string) =>
    projects?.payload?.projects.find((one) => one.key === key)?.checkout
  // A session reviews in its own folder only; the app in a checkout a home listed the project from.
  const canPick = (key: string) => key === here || (standalone && !!checkoutOf(key))
  const unlisted = favorites.filter(
    (key) => !hosts.some((one) => key.startsWith(`${one.host}/`)),
  ).length
  const partial = (tab === 'projects' ? projects : across[tab])?.payload?.partial === true
  const last = projects?.payload?.last
  const currentProject =
    projectRows.find((one) => one.key === pickedKey) ??
    projectRows.find((one) => one.key === last) ??
    projectRows[0]
  const currentRequest = requests.find((one) => one.url === pickedUrl) ?? requests[0]
  const starred = new Set(favorites)
  const loaded = tab === 'projects' ? projects : across[tab]
  const counts: Record<Tab, number | undefined> = {
    projects: projects?.payload ? listed.length : undefined,
    assigned: across.assigned?.payload ? assigned.length : undefined,
    mine: across.mine?.payload ? mine.length : undefined,
  }
  const listedAt = loaded?.payload?.listedAt
  const ago = listedAt ? ageOf(listedAt, now) : ''
  const commands = loaded?.payload?.commands ?? []
  const refused = loaded?.payload?.refused ?? []

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || typing(event.target)) return
      const switched = TABS[Number(event.key) - 1]
      if (switched) {
        onTab(switched.key)
        return
      }
      if (tab === 'projects') {
        if (event.key === 'f' && currentProject)
          onStar(currentProject.key, !starred.has(currentProject.key))
        else if (
          event.key === 'Enter' &&
          currentProject &&
          event.target === document.body
        )
          onOpenProject(currentProject)
        else if (event.key === 'j' || event.key === 'k') {
          const at = currentProject ? projectRows.indexOf(currentProject) : -1
          const next =
            projectRows[
              Math.min(
                projectRows.length - 1,
                Math.max(0, at + (event.key === 'j' ? 1 : -1)),
              )
            ]
          if (next) setPickedKey(next.key)
        }
        return
      }
      if (event.key === 'Enter' && currentRequest && event.target === document.body)
        onOpenProject(targetOf(currentRequest), currentRequest.url)
      else if (event.key === 'j' || event.key === 'k') {
        const at = currentRequest ? requests.indexOf(currentRequest) : -1
        const next =
          requests[
            Math.min(requests.length - 1, Math.max(0, at + (event.key === 'j' ? 1 : -1)))
          ]
        if (next) setPickedUrl(next.url)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const currentKey = tab === 'projects' ? currentProject?.key : currentRequest?.url
  useEffect(() => {
    if (!currentKey) return
    // happy-dom lays nothing out and has no scrollIntoView.
    document
      .querySelector('.tr-pj-row[data-current="true"]')
      ?.scrollIntoView?.({ block: 'nearest' })
  }, [currentKey])

  const projectRow = (one: Project) => (
    <ProjectRow
      key={one.key}
      project={one}
      starred={starred.has(one.key)}
      showHost={both}
      waiting={waiting.get(one.key) ?? 0}
      current={one.key === currentProject?.key}
      busy={starring === one.key}
      onStar={() => onStar(one.key, !starred.has(one.key))}
      onPick={() => setPickedKey(one.key)}
      onOpen={() => onOpenProject(one)}
    />
  )
  const nothing = tab === 'projects' ? projectRows.length === 0 : requests.length === 0
  return (
    <div className="tr-hm-main">
      <section className="tr-hm-list tr-pj-list" aria-label="Your projects">
        <div className="tr-tabs" role="tablist" aria-label="What to list">
          {TABS.map((one) => (
            <button
              key={one.key}
              type="button"
              role="tab"
              className="tr-tab"
              aria-selected={tab === one.key}
              title={one.title}
              onClick={() => onTab(one.key)}
            >
              {one.label}
              {counts[one.key] !== undefined && (
                <span className="tr-tab-count">{counts[one.key]}</span>
              )}
            </button>
          ))}
        </div>
        <div className="tr-hm-search">
          <label className="tr-sr" htmlFor="tr-pj-q">
            {tab === 'projects'
              ? 'Filter by name or group'
              : 'Filter by title, project or author'}
          </label>
          <input
            id="tr-pj-q"
            className="tr-input"
            type="search"
            value={query}
            placeholder={
              tab === 'projects'
                ? 'Filter by name or group'
                : 'Filter by title, project or author'
            }
            onChange={(event) => setQuery(event.target.value)}
          />
          {both && (
            <div className="tr-segment" role="group" aria-label="Host">
              {['all', ...hosts.map((one) => one.host)].map((one) => (
                <button
                  key={one}
                  type="button"
                  className={`tr-btn tr-btn--small${host === one ? ' tr-btn--primary' : ''}`}
                  aria-pressed={host === one}
                  onClick={() => onState({ host: one })}
                >
                  {one === 'all' ? 'Every host' : one}
                </button>
              ))}
            </div>
          )}
          <span className="tr-hm-source" role="status">
            {commands.length > 0 && (
              <span>
                Listed by <code>{commands.join(' + ')}</code> ·{' '}
                {ago === 'just now' ? ago : `${ago} ago`}
              </span>
            )}
            <button type="button" className="tr-btn tr-btn--small" onClick={onRefresh}>
              Refresh
            </button>
          </span>
        </div>
        {loaded?.error && (
          <p className="tr-notice" role="alert">
            {loaded.error}
          </p>
        )}
        {refused.map((one) => (
          <p key={`${one.tool} ${one.host}`} className="tr-notice" role="alert">
            {one.host} left out: {one.said}
          </p>
        ))}
        {!loaded && <p className="tr-loading">Listing…</p>}
        {partial && (
          <p className="tr-muted tr-hm-help">
            {tab === 'projects'
              ? 'A host has more projects than the 500 asked of it: the ones active longest ago may be missing here.'
              : 'A search gave up before the end, or reached its 100: some may be missing here.'}
          </p>
        )}

        {tab === 'projects' && projects?.payload && (
          <>
            <h2 className="tr-pj-section">
              Favorites <span className="tr-hm-count">{favoritesShown.length}</span>
            </h2>
            {unlisted > 0 && (
              <p className="tr-muted tr-hm-help">
                {unlisted} {unlisted === 1 ? 'favorite is' : 'favorites are'} on a host no
                CLI is logged in to now: they come back once it is.
              </p>
            )}
            {favorites.length === 0 && !query.trim() && (
              <p className="tr-pj-hint">
                ★ Star a project to keep it here, on top, the next time Tranchant opens
                outside a project.
              </p>
            )}
            {favoritesShown.length > 0 && (
              <ul className="tr-pj-rows" aria-label="Favorites">
                {favoritesShown.map(projectRow)}
              </ul>
            )}
            <h2 className="tr-pj-section">
              Every project you can reach{' '}
              <span className="tr-hm-count">{restShown.length}</span>
            </h2>
            {restShown.length > 0 && (
              <ul className="tr-pj-rows" aria-label="Every project you can reach">
                {restShown.map(projectRow)}
              </ul>
            )}
          </>
        )}
        {tab !== 'projects' && across[tab]?.payload && (
          <>
            <h2 className="tr-pj-section">
              {tab === 'mine'
                ? 'Yours, on every project'
                : 'Waiting for you, on every project'}{' '}
              <span className="tr-hm-count">{requests.length}</span>
            </h2>
            {requests.length > 0 && (
              <ul
                className="tr-pj-rows"
                aria-label={tab === 'mine' ? 'Yours' : 'Waiting for you'}
              >
                {requests.map((one) => (
                  <AcrossRow
                    key={one.url}
                    request={one}
                    showHost={both}
                    showRelation={tab === 'assigned'}
                    current={one.url === currentRequest?.url}
                    onPick={() => setPickedUrl(one.url)}
                    onOpen={() => onOpenProject(targetOf(one), one.url)}
                  />
                ))}
              </ul>
            )}
          </>
        )}
        {loaded?.payload && nothing && (
          <div className="tr-hm-empty" role="status">
            <strong>
              {query.trim()
                ? `Nothing matches “${query.trim()}”.`
                : tab === 'assigned'
                  ? 'Nothing waits for you, on any project.'
                  : tab === 'mine'
                    ? 'None of yours is open, on any project.'
                    : 'No project listed.'}
            </strong>
            {query.trim() && (
              <button
                type="button"
                className="tr-btn tr-btn--link"
                onClick={() => setQuery('')}
              >
                Clear the filter
              </button>
            )}
          </div>
        )}
        <p className="tr-hm-foot tr-muted">
          {standalone
            ? 'Each review runs in a Claude Code session in the background, one per project’s checkout.'
            : 'The agents run in the Claude Code session that opened this app.'}{' '}
          j/k move · Enter opens · f stars · 1 2 3 switch the tabs
        </p>
      </section>

      <aside
        className="tr-hm-panel"
        aria-label={
          tab === 'projects'
            ? (currentProject?.path ?? 'Nothing picked')
            : (currentRequest?.title ?? 'Nothing picked')
        }
      >
        {tab === 'projects' && currentProject ? (
          <ProjectPanel
            project={currentProject}
            starred={starred.has(currentProject.key)}
            waiting={waiting.get(currentProject.key) ?? 0}
            mine={yours.get(currentProject.key) ?? 0}
            busy={starring === currentProject.key}
            onStar={() => onStar(currentProject.key, !starred.has(currentProject.key))}
            onOpen={() => onOpenProject(currentProject)}
          />
        ) : tab !== 'projects' && currentRequest ? (
          <AcrossPanel
            request={currentRequest}
            checkout={checkoutOf(currentRequest.project)}
            canPick={canPick(currentRequest.project)}
            onOpen={() => onOpenProject(targetOf(currentRequest), currentRequest.url)}
          />
        ) : (
          <p className="tr-muted">
            {tab === 'projects'
              ? 'Pick a project: its list opens from here.'
              : 'Nothing listed here.'}
          </p>
        )}
      </aside>
    </div>
  )
}
