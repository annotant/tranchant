import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  DecisionInput,
  DecisionsResult,
  ReviewPayload,
  StartChoices,
  Step,
  Tracker,
} from './domain'
import type { Unfolded } from './diff'
import type { MetricsPayload } from './metrics'
import type { SettingsPayload, StoredSettings } from './settings'

/** Where the app serves this review (`/reviews/<id>`, its shell's `data-base`): '' on a review's own server. */
const BASE =
  typeof document === 'undefined'
    ? ''
    : (document.getElementById('root')?.dataset['base'] ?? '')

const REVIEW = '/api/review'
const EVENTS = '/api/events'
const DECISIONS = '/api/decisions'
const ANSWER = '/api/answer'
const STOP = '/api/stop'
const DISCUSS = '/api/discuss'
const RUNS = '/api/runs/'
const DIFF = '/api/diff'
const LINES = '/api/lines'
const CHANGES = '/api/changes/'
const ACCOUNT = '/api/account'
const TRACKER = '/api/tracker'
const LOGINS = '/api/logins'
const SETTINGS = '/api/settings'
const METRICS = '/api/metrics'

/** The app's home, when the app shows this review (its shell's `data-back`). */
export const BACK =
  typeof document === 'undefined'
    ? undefined
    : document.getElementById('root')?.dataset['back']

/** How often the page asks again once the server stopped answering. */
export const RETRY_MS = 5000
// The server pushes its changes: this reload only catches what a dropped stream missed.
const POLL_MS = 30_000

/** A request the server answered with an error status, in its own words. */
class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  if (!headers.has('content-type')) headers.set('content-type', 'application/json')
  // The app's server (home.mjs) answers its settings' routes only with it: a page of another site cannot set it.
  headers.set('x-tranchant', 'page')
  const response = await fetch(`${BASE}${url}`, { ...init, headers })
  if (!response.ok) throw new HttpError(await failure(response), response.status)
  // The server is ours: its JSON has the shape the caller asks for.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return response.status === 204 ? (undefined as T) : ((await response.json()) as T)
}

/** The server's own words for a refusal when it gave some, else the status. */
async function failure(response: Response): Promise<string> {
  const body: unknown = await response.json().catch(() => undefined)
  if (
    body &&
    typeof body === 'object' &&
    'error' in body &&
    typeof body.error === 'string'
  ) {
    return body.error
  }
  return `Request failed (${response.status})`
}

const fetchReview = () => request<ReviewPayload>(REVIEW)

/** One file of the change, as `/api/diff` counts it. */
export interface DiffStat {
  path: string
  oldPath?: string
  additions: number
  deletions: number
  binary: boolean
}

/** What `GET /api/diff` answers: the change's unified diff and its files. */
export interface DiffPayload {
  base: string
  head: string
  files: DiffStat[]
  diff: string
}

const fetchDiff = () => request<DiffPayload>(DIFF)

/** What `GET /api/lines` answers: lines `from` to `to` of a file at the diff's head. */
interface LinesPayload {
  from: number
  to: number
  total: number
  lines: string[]
}

const fetchLines = (path: string, from: number, to: number) =>
  request<LinesPayload>(
    `${LINES}?${new URLSearchParams({ path, from: String(from), to: String(to) }).toString()}`,
  )

/** What the reader unfolded in one file, and whether more can be. */
export interface FileUnfold extends Unfolded {
  pending: boolean
  /** Why the server refused to read the file (404, 409): its rows stay disabled. */
  error?: string
}

const NO_UNFOLDS: ReadonlyMap<string, FileUnfold> = new Map()

/**
 * The lines the reader unfolded around the diff's hunks, by path; forgotten
 * when the head changes. `unfold(path, from, to)` reads lines `from` to `to`
 * at the head; past the file's end, it learns where the file ends.
 */
export function useUnfold(head: string | undefined) {
  const [state, setState] = useState<{
    head: string | undefined
    files: ReadonlyMap<string, FileUnfold>
  }>({ head, files: NO_UNFOLDS })
  const files = state.head === head ? state.files : NO_UNFOLDS
  // The head a late answer must still be on to land.
  const current = useRef(head)
  useEffect(() => {
    current.current = head
  }, [head])

  const unfold = useCallback(
    async (path: string, from: number, to: number) => {
      const update = (change: (one: FileUnfold) => FileUnfold) =>
        setState((previous) => {
          const base = previous.head === head ? previous.files : NO_UNFOLDS
          const one = base.get(path) ?? { lines: new Map(), pending: false }
          return { head, files: new Map(base).set(path, change(one)) }
        })
      update((one) => ({ ...one, pending: true }))
      try {
        const answer = await fetchLines(path, from, to)
        if (current.current !== head) return
        update((one) => {
          const lines = new Map(one.lines)
          answer.lines.forEach((text, at) => lines.set(answer.from + at, text))
          return { lines, total: answer.total, pending: false }
        })
      } catch (error) {
        if (current.current !== head) return
        // Past the end: the file ends before `from`, and nothing is wrong.
        const past = error instanceof HttpError && error.status === 416
        // A 404 or 409 is final; a dropped request or a 5xx may pass, and leaves the buttons.
        const refused =
          error instanceof HttpError && (error.status === 404 || error.status === 409)
        update((one) => ({
          lines: one.lines,
          ...(past
            ? { total: from - 1 }
            : one.total !== undefined && { total: one.total }),
          pending: false,
          ...(refused && { error: error.message }),
        }))
      }
    },
    [head],
  )

  return { unfolds: files, unfold }
}

export const postDecisions = (decisions: DecisionInput[]) =>
  request<DecisionsResult>(DECISIONS, {
    method: 'POST',
    body: JSON.stringify({ decisions }),
  })

export const postAnswer = (id: string, text: string, choices?: string[]) =>
  request<unknown>(ANSWER, {
    method: 'POST',
    body: JSON.stringify(choices?.length ? { id, text, choices } : { id, text }),
  })

/** A question on the finding, or with `change`, a change to its code an agent makes. */
export const postDiscuss = (id: string, text: string, change = false) =>
  request<unknown>(DISCUSS, {
    method: 'POST',
    body: JSON.stringify({ id, text, ...(change && { change: true }) }),
  })

/** Start the review that waits, with the page's choices; or (`build`) build its lenses again, waiting still. */
export const postStart = (choices: StartChoices, build = false) =>
  request<{ ok: true }>(`/api/review/${build ? 'build' : 'start'}`, {
    method: 'POST',
    body: JSON.stringify(choices),
  })

/** A battle's pair split (Not the same), or paired again. */
export const postSplit = (pair: [string, string], split: boolean) =>
  request<{ splits: [string, string][] }>('/api/battle/split', {
    method: 'POST',
    body: JSON.stringify({ pair, split }),
  })

/** The review's controls: its agents, never its fixes, discussions or posts. */
export const postPause = (now = false) =>
  request<unknown>('/api/review/pause', { method: 'POST', body: JSON.stringify({ now }) })

export const postResume = () =>
  request<unknown>('/api/review/resume', { method: 'POST', body: '{}' })

/** Stop the review; with `reset`, Stop and reset. */
export const postHalt = (reset = false) =>
  request<unknown>('/api/review/halt', {
    method: 'POST',
    body: JSON.stringify({ reset }),
  })

export const postReset = () =>
  request<unknown>('/api/review/reset', { method: 'POST', body: '{}' })

export const postStop = (id: string) =>
  request<unknown>(STOP, { method: 'POST', body: JSON.stringify({ id }) })

const isStep = (value: unknown): value is Step =>
  !!value &&
  typeof value === 'object' &&
  'kind' in value &&
  'label' in value &&
  'state' in value

/**
 * The run in progress then the history, whether the server sends one array
 * or `{ steps, history }`.
 */
function stepsOf(body: unknown): Step[] {
  if (Array.isArray(body)) return body.filter(isStep)
  if (body && typeof body === 'object') {
    return Object.values(body).flatMap((part: unknown) =>
      Array.isArray(part) ? part.filter(isStep) : [],
    )
  }
  return []
}

/** A file a fix wrote; `since`, the other findings whose runs, ended or running, wrote it after this fix last did. */
interface ChangedFile {
  path: string
  since: string[]
}

/** What `GET /api/changes/<id>` answers: the files a fix wrote, and their diff against HEAD. */
export interface ChangesPayload {
  files: ChangedFile[]
  diff: string
}

/** `runs`: those runs' changes, a change the discussion asked for; else the fix's. */
export const fetchChanges = (id: string, runs: readonly string[] = []) => {
  const query = new URLSearchParams(runs.map((run) => ['run', run])).toString()
  return request<ChangesPayload>(
    `${CHANGES}${encodeURIComponent(id)}${query ? `?${query}` : ''}`,
  )
}

/** What `GET /api/account` answers: the username null when the tool cannot say; `tool` absent from older servers. */
export interface AccountPayload {
  username: string | null
  tool?: 'glab' | 'gh'
}

/**
 * The account the server posts as, asked once while `wanted`: `tool`'s
 * (`glab`, the batch bar's: MR comments go through glab), else the issue
 * tool's. Undefined until known, or when the server cannot say.
 */
export function useAccount(wanted: boolean, tool?: 'glab' | 'gh') {
  const [account, setAccount] = useState<AccountPayload>()
  useEffect(() => {
    if (!wanted) return undefined
    let disposed = false
    async function load() {
      try {
        const answer = await request<AccountPayload>(
          tool ? `${ACCOUNT}?tool=${tool}` : ACCOUNT,
        )
        if (!disposed) setAccount(answer)
      } catch {
        // A server older than /api/account: the confirmation says "your glab account".
      }
    }
    void load()
    return () => {
      disposed = true
    }
  }, [wanted, tool])
  return account
}

/** One CLI's login, as `GET /api/logins` answers it (lib/forge.mjs). */
export interface Login {
  tool: 'gh' | 'glab'
  host: string
  ok: boolean
  /** Who the user is there, when the CLI says. */
  who?: string
  /** Not logged in: whether the CLI ran at all (false: not installed, or it would not start). */
  ran?: boolean
  /** Not logged in: the CLI's words, and the command that logs in, when one would. */
  said?: string
  command?: string
}

/** What `GET /api/logins` answers: each CLI's login, and the one `postWith` uses here (null when the origin names neither forge). */
export interface LoginsPayload {
  uses: 'gh' | 'glab' | null
  reason?: string
  logins: Login[]
}

/**
 * Whether the user is logged in to glab and gh, asked once `wanted` and on
 * each `reload` (Check again): `logins` undefined until known, `error` when
 * the server did not say (an older one, or down).
 */
export function useLogins(wanted: boolean) {
  const [state, setState] = useState<{ logins?: LoginsPayload; error?: string }>({})
  // Only the last ask's answer shows: an earlier one arriving late is dropped.
  const asked = useRef(0)
  const load = useCallback(async () => {
    const ask = ++asked.current
    try {
      const logins = await request<LoginsPayload>(LOGINS)
      if (ask === asked.current) setState({ logins })
    } catch (error) {
      if (ask === asked.current)
        setState({
          error: error instanceof HttpError ? error.message : 'Tranchant does not answer',
        })
    }
  }, [])
  const known = state.logins !== undefined || state.error !== undefined
  useEffect(() => {
    // Not awaited: the state is set once the server answers, never during the effect.
    if (wanted && !known) void Promise.resolve().then(load)
  }, [wanted, known, load])
  // Forgotten, the logins are asked again by the effect, while still wanted.
  const reload = useCallback(() => setState({}), [])
  return { ...state, reload }
}

/**
 * The project's reviews, read each time the Metrics screen opens and when the
 * server answers again: `metrics` undefined until they come, `error` the
 * server's words when it refused, or that it does not answer.
 */
export function useMetrics(open: boolean) {
  const [state, setState] = useState<{ metrics?: MetricsPayload; error?: string }>({})
  useEffect(() => {
    if (!open) return undefined
    let disposed = false
    async function load() {
      setState({})
      try {
        const metrics = await request<MetricsPayload>(METRICS)
        if (!disposed) setState({ metrics })
      } catch (error) {
        if (disposed) return
        if (error instanceof HttpError) setState({ error: error.message })
        else setState({ error: 'Tranchant does not answer' })
      }
    }
    void load()
    return () => {
      disposed = true
    }
  }, [open])
  return state
}

const fetchSettings = () => request<SettingsPayload>(SETTINGS)

/** The changes to the lenses the server takes, by route. */
export type LensRoute =
  | 'import'
  | 'reviewers'
  | 'add'
  | 'process'
  | 'discard'
  | 'save'
  | 'remove'
  | 'clean'
  | 'group/save'
  | 'group/remove'
  | 'group/default'
  | 'group/clean'

/** What a source is, from where it lies: a command is never a lens. */
type LensKind = 'agent' | 'skill' | 'command'

/** One file a glob typed in Add a lens matches, or one reviewer a command starts: its source, the lens name it gets, why it reads as no reviewer. */
export interface LensMatch {
  source: string
  name: string
  kind?: LensKind
  notReviewer?: string
  /** The lenses made from this same file, and those being added from it. */
  already?: { scope: 'local' | 'global'; name: string; adding?: true }[]
  /** A command's, or a file's that starts agents: the reviewers it starts. It is never a lens itself. */
  starts?: LensMatch[]
  /** With `starts`: how many more it names, left out. */
  more?: number
}

/** What `GET /api/lens/inside` answers: the reviewers a source names, or null for a single one; the lens name its source gives when none is typed. */
export type LensInside = {
  inside: { kind: LensKind; label: string; starts: LensMatch[]; more?: number } | null
  name: string
}

/** The reviewers a command, or a source that starts agents, holds, read from its file with no agent. */
export const fetchLensInside = (source: string) =>
  request<LensInside>(`/api/lens/inside?${new URLSearchParams({ source }).toString()}`)

/** What `GET /api/lens/matches` answers: the matches, how many more were left out, or the folder of a glob that matched nothing. */
export interface LensMatches {
  matches: LensMatch[]
  more?: number
  /** The skills it matched, left out: a skill is imported alone. */
  skills?: number
  folder?: {
    label: string
    files: string[]
    count: number
    missing?: true
    /** The error code of a folder that is there but cannot be read. */
    unreadable?: string
  }
}

/** The files a glob matches, as the server finds them from the project's root. */
export const fetchLensMatches = (source: string) =>
  request<LensMatches>(`/api/lens/matches?${new URLSearchParams({ source }).toString()}`)

/** One skill, agent or command the source's picker offers, written as Source takes it. */
export interface PickerItem {
  kind: LensKind
  name: string
  source: string
  already?: LensMatch['already']
}

/** A `.claude` folder's skills, agents and commands, as the picker lists them. */
interface DotClaude {
  folder: string
  items: PickerItem[]
  problem?: string
  more?: number
}

/** What `GET /api/lens/catalog` answers: the installed plugins', the project's and the user's skills, agents and commands, names only. */
export interface LensCatalog {
  plugins: {
    name: string
    version?: string
    folder: string
    /** False when a settings file turns it off for this project: a lens made from it would not build. */
    enabled: boolean
    items: PickerItem[]
    /** Why some of its items cannot be listed: its folder missing, or unreadable. */
    problem?: string
    /** Items past the most listed. */
    more?: number
  }[]
  /** Claude Code's register of plugins cannot be read. */
  pluginsError?: string
  project: DotClaude
  user: DotClaude
  /** The folders the Files tab may list. */
  roots: string[]
}

/** What the source's picker lists in a tab. */
export const fetchLensCatalog = () => request<LensCatalog>('/api/lens/catalog')

/** Where the Files tab browses: the project, Claude Code's folder, the plugins' folders. */
export type PickerRoot = 'project' | 'user' | 'plugins'

/** One entry of a folder: one to open, a Markdown file to pick, or one shown and never opened, `reason` saying why. */
export interface FolderEntry {
  name: string
  kind: 'folder' | 'file' | 'hidden' | 'link' | 'unreadable' | 'other'
  source?: string
  reason?: string
  already?: LensMatch['already']
}

/** What `GET /api/lens/folder` answers: a folder under one of the roots, names only. */
export interface LensFolder {
  root: PickerRoot
  /** Inside its root, `/`-separated; '' for the root itself. */
  path: string
  label: string
  entries: FolderEntry[]
  more?: number
}

/** A folder of a root, or one typed (`go`), placed in the root it lies in; refused outside them. */
export const fetchLensFolder = (
  where: { root: PickerRoot; path: string } | { go: string },
) => request<LensFolder>(`/api/lens/folder?${new URLSearchParams(where).toString()}`)

/** What a change to the lenses answers: the settings, the cleanings it made, the matches it refused. */
export interface LensDone {
  settings?: SettingsPayload
  cleaning?: string
  cleanings?: string[]
  refused?: { source: string; reason: string }[]
  /** A lens removed: the groups it left. */
  removedFrom?: string[]
  /** The lens changed, but its groups could not follow: why. */
  groupsProblem?: string
}

/** The prompt a lens's reviewer reads, built as a review builds it. */
export const fetchLensPrompt = (scope: string, name: string) =>
  request<{ prompt: string }>(
    `/api/lens/prompt?${new URLSearchParams({ scope, name }).toString()}`,
  )

const putSettings = (settings: StoredSettings) =>
  request<SettingsPayload>(SETTINGS, { method: 'PUT', body: JSON.stringify(settings) })

/** A change to the settings: the file as it will be, from the file as it stands. */
export type SettingsChange = (stored: StoredSettings) => StoredSettings

/**
 * The settings at `/api/settings`, read at start and on each `reload` (the
 * review's stream calls it on the server's `settings` event, and when it
 * opens again). `save` applies a change to the file as last read (`fresh`:
 * read again first, where no event follows a change), one save after the other, writes it whole and keeps the server's refusal in `error`.
 * `unavailable`: the server did not answer them (older, or down).
 */
export function useSettings({ fresh = false }: { fresh?: boolean } = {}) {
  const [payload, setPayload] = useState<SettingsPayload>()
  const [loaded, setLoaded] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const [error, setError] = useState<string>()
  // What the next save builds on: the last answer, not the render that asked.
  const latest = useRef<SettingsPayload>(undefined)
  const saving = useRef<Promise<void>>(Promise.resolve())
  const reload = useCallback(async () => {
    try {
      const next = await fetchSettings()
      latest.current = next
      setPayload(next)
      setUnavailable(false)
    } catch {
      // A server older than /api/settings, or down: the defaults show, read-only.
      setUnavailable(true)
    } finally {
      setLoaded(true)
    }
  }, [])
  useEffect(() => {
    // Not awaited: the state is set once the server answers, never during the effect.
    void Promise.resolve().then(reload)
  }, [reload])
  const save = useCallback(
    (change: SettingsChange) => {
      const before = saving.current
      async function turn() {
        await before
        // No event says another server wrote the file: read it again, so a save never undoes theirs.
        if (fresh)
          await fetchSettings().then(
            (next) => (latest.current = next),
            () => undefined,
          )
        const stored = latest.current?.settings
        if (!stored) {
          setError('The settings could not be read from the server: nothing was changed.')
          return
        }
        try {
          const next = await putSettings(change(stored))
          latest.current = next
          setPayload(next)
          setError(undefined)
        } catch (refusal) {
          setError(
            refusal instanceof Error ? refusal.message : 'The settings were not saved.',
          )
        }
      }
      saving.current = turn()
      return saving.current
    },
    [fresh],
  )
  const dismiss = useCallback(() => setError(undefined), [])
  /**
   * A change to the lenses (`/api/lens/<route>`): the settings it answers
   * shown; a refusal kept in `error`, and thrown for the caller to keep its form.
   */
  const lens = useCallback(
    async (route: LensRoute, body: Record<string, unknown>) => {
      try {
        const done = await request<LensDone>(`/api/lens/${route}`, {
          method: 'POST',
          body: JSON.stringify(body),
        })
        setError(undefined)
        if (!done.settings) await reload()
        else {
          latest.current = done.settings
          setPayload(done.settings)
        }
        return done
      } catch (refusal) {
        setError(refusal instanceof Error ? refusal.message : 'The lens was not changed.')
        throw refusal
      }
    },
    [reload],
  )
  return { payload, loaded, unavailable, error, save, dismiss, reload, lens }
}

/**
 * Where the project's issues go, asked at start and on each `reload` (the
 * settings' `postWith` changes it); undefined until known, or when the
 * request fails.
 */
export function useTracker() {
  const [tracker, setTracker] = useState<Tracker>()
  const reload = useCallback(async () => {
    try {
      setTracker(await request<Tracker>(TRACKER))
    } catch {
      // The issue still opens, its anchor in plain text; issue.mjs reads the tracker itself.
    }
  }, [])
  useEffect(() => {
    void Promise.resolve().then(reload)
  }, [reload])
  return { tracker, reload }
}

export const fetchRuns = async (id: string) =>
  stepsOf(await request<unknown>(`${RUNS}${encodeURIComponent(id)}`))

/**
 * The review at `/api/review`, reloaded on each `changed` event of the
 * server's stream. `reachable` turns false when a request fails or the stream
 * closes; the page then asks again every RETRY_MS until the server answers.
 * `onSettings` runs on the stream's `settings` event, and each time it opens:
 * the settings may have changed while no stream listened.
 */
export function useReview(onSettings: () => Promise<void> | void = () => undefined) {
  const [payload, setPayload] = useState<ReviewPayload>()
  const [reachable, setReachable] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const reachableRef = useRef(true)

  const load = useCallback(async () => {
    try {
      const next = await fetchReview()
      setPayload((current) =>
        JSON.stringify(current) === JSON.stringify(next) ? current : next,
      )
      reachableRef.current = true
      setReachable(true)
    } catch {
      reachableRef.current = false
      setReachable(false)
    } finally {
      setLoaded(true)
    }
  }, [])

  useEffect(() => {
    let disposed = false
    let source: EventSource | undefined
    let retry: ReturnType<typeof setTimeout> | undefined
    // load() never rejects: it records failures as `reachable: false`.
    const reload = () => void load()

    function connect() {
      if (disposed || typeof EventSource === 'undefined') return
      const stream = new EventSource(`${BASE}${EVENTS}`)
      source = stream
      stream.addEventListener('changed', reload)
      stream.addEventListener('settings', () => void onSettings())
      stream.addEventListener('open', () => {
        reload()
        void onSettings()
      })
      stream.addEventListener('error', () => {
        reload()
        // The browser retries a dropped stream itself; a closed one is ours to reopen.
        if (stream.readyState !== EventSource.CLOSED) return
        stream.close()
        if (source === stream) source = undefined
        clearTimeout(retry)
        retry = setTimeout(connect, RETRY_MS)
      })
    }

    reload()
    connect()
    const poll = setInterval(reload, POLL_MS)
    const probe = setInterval(() => {
      if (reachableRef.current) return
      reload()
      if (!source && !retry) connect()
    }, RETRY_MS)
    return () => {
      disposed = true
      clearInterval(poll)
      clearInterval(probe)
      clearTimeout(retry)
      source?.close()
    }
  }, [load, onSettings])

  return { payload, reachable, loaded, reload: load }
}

export type DiffState =
  | { status: 'loading' }
  | { status: 'ready'; payload: DiffPayload }
  /** `retrying`: the server did not answer, or failed; else it refused (409) and says why. */
  | { status: 'unavailable'; reason: string; retrying: boolean }

/**
 * The change's diff at `/api/diff`, read once per head the review shows. A
 * refusal (409: no repository, a commit not fetched) is final until `retry`;
 * any other failure is asked again every RETRY_MS while the server answers,
 * and once it answers again.
 */
export function useDiff(head: string | undefined, reachable: boolean) {
  const [state, setState] = useState<DiffState>({ status: 'loading' })
  // The head the state holds the final word on: its diff, or its refusal.
  const [settled, setSettled] = useState<string>()

  useEffect(() => {
    if (!head || !reachable || settled === head) return undefined
    let disposed = false
    let again: ReturnType<typeof setTimeout> | undefined
    async function load() {
      try {
        const payload = await fetchDiff()
        if (disposed) return
        setState({ status: 'ready', payload })
        setSettled(head)
      } catch (error) {
        if (disposed) return
        const refused = error instanceof HttpError && error.status === 409
        setState({
          status: 'unavailable',
          reason: error instanceof Error ? error.message : 'the diff could not be read',
          retrying: !refused,
        })
        if (refused) setSettled(head)
        else again = setTimeout(() => void load(), RETRY_MS)
      }
    }
    void load()
    return () => {
      disposed = true
      clearTimeout(again)
    }
  }, [head, reachable, settled])

  const retry = useCallback(() => setSettled(undefined), [])

  return { diff: state, retry }
}
