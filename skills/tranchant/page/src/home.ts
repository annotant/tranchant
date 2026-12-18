// The home's data (home.mjs's routes) and how a request reads on it.

type Cli = 'auto' | 'glab' | 'gh'
export type Pipeline = 'success' | 'failed' | 'running' | 'canceled' | 'skipped'
export type ReviewStatus = 'preparing' | 'reviewing' | 'complete' | 'refused'

/** Whether the user is logged in to a CLI on a host, and as whom. */
export interface CliLogin {
  tool: 'gh' | 'glab'
  host: string
  ok: boolean
  /** Not logged in: whether the CLI answered at all (false: not installed, or no answer). */
  ran?: boolean
  /** `auth status`'s words, when not logged in. */
  said?: string
  /** What logs in, again when logged in; none for a host that is no plain host name, or a CLI that did not run. */
  command?: string
  who?: string
}

/** What `GET /api/home` answers: the project, its forge or why there is none, and the user's logins, the project's CLI first. */
export interface HomePayload {
  project: string
  name: string
  postWith: Cli
  version: string
  /** Where the app's code is: with `version`, which Tranchant serves the page. */
  root?: string
  /** Opened by the `tranchant` command: no session reads its picks, a terminal opens for each. */
  standalone: boolean
  /** Standalone: the terminal a pick opens, by its name, or why none would. */
  terminal?: { name: string } | { none: string }
  settingsProblem?: string
  reason?: string
  /** `key`: `<host>/<path>`, as the favorites name it; `lists`: the command that lists its requests. */
  forge?: {
    key: string
    tool: 'gh' | 'glab'
    host: string
    path: string
    web: string
    lists: string
  }
  logins: CliLogin[]
  /** The starred projects' keys, kept in projects.json beside settings.json. */
  favorites: string[]
  projectsProblem?: string
}

/** The login the project's list needs: its CLI's, on its host. */
export const loginOfForge = (home: HomePayload): CliLogin | undefined =>
  home.forge &&
  home.logins.find((one) => one.tool === home.forge?.tool && one.host === home.forge.host)

/** One open pull or merge request, marked for the user, with its review when the project has one. */
export interface Request {
  url: string
  number: number
  title: string
  author: string
  source: string
  target: string
  createdAt: string
  updatedAt: string
  draft: boolean
  forMe?: 'requested' | 'assigned'
  mine: boolean
  files?: number
  moreFiles?: boolean
  additions?: number
  deletions?: number
  pipeline?: Pipeline
  /** Its head commit now, when the forge gives it. */
  head?: string
  /** Its newest review here: `headSha` the commit it read. */
  review?: { status: ReviewStatus; createdAt: string; headSha?: string }
}

/** A review of a request once more: a second one of a head under review, or the earlier one's worktree replaced. */
export type WorktreeFlag = 'again' | 'replace'

/**
 * Why a review of a request cannot take its worktree now, as the home's
 * server refuses the pick (lib/worktrees.mjs): a review of the same head not
 * settled (`held`), an earlier one not settled in its worktree (`taken`), it
 * or one of its fixes running (`running`), work the worktree holds (`work`),
 * or every try taken (`full`).
 */
export interface PickStop {
  kind: 'held' | 'taken' | 'running' | 'work' | 'full'
  worktree: string
  review?: string
  headSha?: string
  command?: string
}

/** Whether commits landed on the request since its review read it. */
export const headMoved = (request: Request) =>
  !!request.head &&
  !!request.review?.headSha &&
  !request.head.startsWith(request.review.headSha) &&
  !request.review.headSha.startsWith(request.head)

export interface RequestsPayload {
  tool: 'gh' | 'glab'
  /** The listed project's key, path, host and page. */
  project: string
  path: string
  host: string
  web: string
  /** The checkout a pick runs in; none: `noCheckout` says why, and nothing can be picked. */
  checkout?: string
  noCheckout?: string
  /** Its checkout is a clone of the cache. */
  cached?: boolean
  /** No checkout, in the app: the folder its clone would go to, and the clone this app is making. */
  cache?: string
  clone?: Clone
  /** projects.json could not note this list: its words. */
  projectsProblem?: string
  /** What listed them, said on the page. */
  command: string
  listedAt: string
  /** Listed without their size and checks: the forge did not give them. */
  unsized: number
  requests: Request[]
}

export type PickAction = 'review' | 'open' | 'comments'

/** What a set of lenses would spend on a request, from `reviews` past reviews of the project; `missing` the lenses with no past run that counts. */
export interface Ahead {
  tokens: number
  reviews: number
  missing: string[]
}

/** A group of the project's lenses, as the panel offers it: its lenses, and its process's stages when the process runs in their place. */
export interface LensGroupChoice {
  name: string
  scope: 'local' | 'global'
  lenses: string[]
  /** Its process runs as written (`runProcesses` on): its stages, in turn. */
  stages?: string[]
  estimate: Ahead | null
}

/** What `GET /api/home/lenses` answers: every lens that is on, the project's groups, and the group a review runs with no choice, one of `groups`. */
export interface LensesPayload {
  default: string | null
  every: { lenses: string[]; estimate: Ahead | null }
  groups: LensGroupChoice[]
  /** The request's changed files, when the forge gave them: what the estimate is scaled to. */
  files?: number
  problems?: string[]
}

/** The panel's Lenses select: `''`, every lens that is on; else a group's name. */
export type LensChoice = string

/** The choice the panel shows: the one picked while it names this project's, else its default group, else every lens that is on. */
export const choiceOf = (payload: LensesPayload, picked: LensChoice | undefined) =>
  picked !== undefined &&
  (picked === '' || payload.groups.some((one) => one.name === picked))
    ? picked
    : (payload.default ?? '')

/**
 * What a pick says of the lenses: a group's name, `null` for every lens
 * that is on when a default group would run in its place, none otherwise.
 */
export const groupOfChoice = (payload: LensesPayload, choice: LensChoice) =>
  choice !== '' ? choice : payload.default !== null ? null : undefined

/** The words the command takes for the choice. */
export function lensFlag(group: string | null | undefined): string {
  if (typeof group === 'string') return ` --group ${group}`
  return group === null ? ' --no-group' : ''
}

/** `1 lens`, `8 lenses`. */
const lensesText = (count: number) => `${count} ${count === 1 ? 'lens' : 'lenses'}`

/** A group's option in the select. */
export function groupLabel(group: LensGroupChoice, isDefault: boolean): string {
  const stages = group.stages?.length
  const what = group.stages
    ? stages
      ? `a process in ${stages} ${stages === 1 ? 'stage' : 'stages'}`
      : 'a process'
    : lensesText(group.lenses.length)
  return `${group.name} · ${what}${isDefault ? ', the default group' : ''}`
}

/** Why the estimate says what it says, or that there is none yet. */
export function aheadText(
  ahead: Ahead | null,
  process: boolean,
  scaled: boolean,
): string {
  if (!ahead)
    return `No estimate yet: this project has no past review ${process ? 'with this process' : 'with these lenses'}. The first one gives it.`
  const from = `From ${ahead.reviews} past ${ahead.reviews === 1 ? 'review' : 'reviews'} of this project ${process ? 'with this process' : 'with these lenses'}`
  const size = process ? '' : scaled ? ', scaled to this change’s size' : ''
  const left = ahead.missing.length
    ? ` Not counted, no past run of them here: ${ahead.missing.join(', ')}.`
    : ''
  return `${from}${size}.${left}`
}

/** What `POST /api/home/pick` answers: handed to the session, to the checkout's host, or to a terminal it opened; the command each way. */
export interface PickAnswer {
  started: PickAction
  via: 'session' | 'host' | 'terminal'
  /** With `terminal`: the one that opened, by its name. */
  terminal?: string
  /** With `host`: the pick in its inbox, whose answer `GET /api/home/pick` reads. */
  pick?: string
  command: string
}

/** What the host made of a pick, as `GET /api/home/pick` says. */
export type HostAnswer =
  | { waiting: true }
  | { served: true; review: string; said: string; open?: string }
  | { refused: true; said: string }

/** A review a host serves, where the app's page shows it. */
interface HostedReview {
  id: string
  title: string
  running: number
  queued: number
  open: string
}

/** A host that runs now, as `GET /api/home/hosts` lists it. */
export interface HostRow {
  checkout: string
  name: string
  id: string
  version?: string
  /** Where the Tranchant it runs is, when it said so. */
  root?: string
  /**
   * How it stands to the app: its `own`; started for an`other` Tranchant (an
   * app updated since, a clone's); `foreign`, its Claude Code loaded another
   * plugin than the app's; `newer`, started by a Tranchant this app cannot read.
   */
  standing?: 'own' | 'other' | 'foreign' | 'newer'
  /** Not the app's own: it takes no pick. */
  outdated: boolean
  /** `claude agents` says it waits on the user. */
  blocked: boolean
  status: 'busy' | 'waiting' | 'idle'
  waitingFor?: string
  agents: number
  queued: number
  reviews: HostedReview[]
}

/** What `GET /api/home/hosts` answers: the app's version and its hosts. */
export interface HostsPayload {
  version: string
  hosts: HostRow[]
}

/**
 * Why a host that is not the app's own takes no pick, and whether stopping
 * it by hand helps: nothing for the app's own.
 */
export function standingWords(
  host: HostRow,
  app: string,
): { text: string; restart: boolean } | undefined {
  if (!host.outdated) return undefined
  const runs = `Tranchant ${host.version ?? 'of an older version'}`
  if (host.standing === 'newer')
    return {
      text: 'A newer Tranchant started it: update this app (tranchant update).',
      restart: false,
    }
  if (host.standing === 'foreign')
    return {
      text: `Its Claude Code loaded ${runs}${host.root ? ` from ${host.root}` : ''}, not this app’s ${app}: update Claude Code, or uninstall that plugin.`,
      restart: true,
    }
  return {
    text:
      host.agents || host.queued
        ? `It runs ${runs}, this app ${app}: the next review replaces it once its agents ended.`
        : `It runs ${runs}, this app ${app}: the next review replaces it.`,
    restart: true,
  }
}

/** What a host does, in a few words. */
export function hostWords(host: HostRow): string {
  const parts = [
    ...(host.agents
      ? [`${host.agents} ${host.agents === 1 ? 'agent' : 'agents'} at work`]
      : []),
    ...(host.queued ? [`${host.queued} waiting`] : []),
  ]
  if (parts.length) return parts.join(', ')
  return host.reviews.length ? 'no agent at work' : 'idle'
}

/** What a host waits on from the user, or nothing: a permission, an input. */
export function waitingWords(host: HostRow): string | undefined {
  if (host.status !== 'waiting' && !host.blocked) return undefined
  const what = host.waitingFor?.toLowerCase() ?? ''
  if (what.includes('permission')) return 'Waiting for you: a permission.'
  if (what.includes('input')) return 'Waiting for you: an input.'
  return 'Waiting for you in its session.'
}

/** The two filters; none on lists every request, both on lists either. */
export interface Filters {
  assigned: boolean
  mine: boolean
}

/** The requests the filters keep: for the user, theirs, or either. */
export function filtered(requests: Request[], filters: Filters): Request[] {
  if (!filters.assigned && !filters.mine) return requests
  return requests.filter(
    (one) => (filters.assigned && !!one.forMe) || (filters.mine && one.mine),
  )
}

/** Whether `query` is in its title, author, branch or number, case aside. */
export function matches(request: Request, query: string): boolean {
  const words = query.trim().toLowerCase()
  if (!words) return true
  return [request.title, request.author, request.source, String(request.number)].some(
    (one) => one.toLowerCase().includes(words),
  )
}

const MINUTE = 60_000

/** How long ago `iso` was, short; '' when it is not a date. */
export function ageOf(iso: string, now = Date.now()): string {
  const at = Date.parse(iso)
  if (Number.isNaN(at)) return ''
  const minutes = Math.max(0, Math.floor((now - at) / MINUTE))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h`
  const days = Math.floor(hours / 24)
  if (days < 60) return `${days} d`
  return days < 730 ? `${Math.floor(days / 30)} mo` : `${Math.floor(days / 365)} y`
}

/** Why a folder is not a project, its path left out when the reason starts with it: the header shows it just before. */
export function reasonAfter(reason: string, folder: string): string {
  return reason.startsWith(`${folder} `) ? reason.slice(folder.length + 1) : reason
}

/** Its files as the forge counted them; '' when it gave none. */
export function filesText(request: Request): string {
  if (request.files === undefined) return ''
  const many = request.files !== 1 || request.moreFiles
  return `${request.files}${request.moreFiles ? '+' : ''} ${many ? 'files' : 'file'}`
}

/** Its lines added and removed; '' when the forge gave none. */
export function linesText(request: Request): string {
  if (request.additions === undefined && request.deletions === undefined) return ''
  return `+${request.additions ?? 0} −${request.deletions ?? 0}`
}

/** Its size in one line: files, then lines; '' when the forge gave none. */
export function sizeText(request: Request): string {
  return [filesText(request), linesText(request)].filter(Boolean).join(' · ')
}

export const PIPELINE_LABELS: Record<Pipeline, string> = {
  success: 'Passed',
  failed: 'Failed',
  running: 'Running',
  canceled: 'Canceled',
  skipped: 'Skipped',
}

export const REVIEW_LABELS: Record<ReviewStatus, string> = {
  preparing: 'Preparing',
  reviewing: 'Reviewing',
  complete: 'Reviewed',
  refused: 'Refused',
}

/** Who it is for, as its row says it. */
export function relationOf(request: Request): string {
  if (request.forMe === 'requested') return 'review requested from you'
  if (request.forMe === 'assigned') return 'assigned to you'
  return request.mine ? 'yours' : ''
}

/** Its number as its forge writes it: #12 on GitHub, !12 on GitLab. */
export function refOf(tool: 'gh' | 'glab', number: number): string {
  return `${tool === 'gh' ? '#' : '!'}${number}`
}

/** The words a forge uses, by its CLI. */
export const KINDS = {
  gh: {
    one: 'pull request',
    many: 'pull requests',
    site: 'GitHub',
    checks: 'Checks',
    heading: 'Open pull requests',
  },
  glab: {
    one: 'merge request',
    many: 'merge requests',
    site: 'GitLab',
    checks: 'Pipeline',
    heading: 'Open merge requests',
  },
} as const

/** What the home says once a pick is handed on, by where it went. */
export function startedText(answer: PickAnswer): string {
  const what =
    answer.started === 'review'
      ? 'the review starts, and its page opens in a new tab'
      : answer.started === 'comments'
        ? 'its threads come in, one finding each, on a page of their own'
        : 'its review opens in a new tab'
  if (answer.via === 'host') {
    // The app shows what its host serves in its own page.
    const here =
      answer.started === 'review'
        ? 'the review starts, and opens here'
        : answer.started === 'comments'
          ? 'its threads come in, one finding each, and open here'
          : 'its review opens here'
    return `Handed to the Claude Code session that runs this project’s reviews in the background: ${here} once it is ready.`
  }
  return answer.via === 'terminal'
    ? `${answer.terminal ? `Opened in ${answer.terminal}` : 'A terminal opened'}, running Claude Code in the project: ${what}. Claude Code may first ask you to trust the folder.`
    : `Sent to the Claude Code session that opened this app: ${what}, or the session says why not.`
}

/** A forge's refusal of one list, the others' standing. */
interface Refused {
  tool: 'gh' | 'glab'
  host: string
  said: string
}

/** A host listed, and the CLI logged in to it. */
export interface Host {
  tool: 'gh' | 'glab'
  host: string
}

/** A project the user reaches, as `GET /api/home/projects` lists it. */
export interface Project {
  key: string
  tool: 'gh' | 'glab'
  host: string
  path: string
  web: string
  description?: string
  pushedAt?: string
  /** The checkout a home last listed it from: a pick checks it again, and may refuse it. */
  checkout?: string
}

export interface ProjectsPayload {
  listedAt: string
  commands: string[]
  /** The hosts a CLI is logged in to, a refused one included: two, and the page filters by host. */
  hosts: Host[]
  favorites: string[]
  last?: string
  /** A host has more projects than the app asks for: the list may miss some. */
  partial?: boolean
  projects: Project[]
  refused: Refused[]
}

/** A request listed across projects, with its project's key and path. */
export interface Across extends Request {
  project: string
  path: string
  tool: 'gh' | 'glab'
  host: string
}

export type Which = 'assigned' | 'mine'

export interface AcrossPayload {
  which: Which
  listedAt: string
  commands: string[]
  /** A forge's search gave up, or filled its 100: some may be missing. */
  partial?: boolean
  requests: Across[]
  refused: Refused[]
}

/**
 * The project of `key` as a row shows it: listed, or a favorite the lists
 * left out, its key alone; none on a host no CLI logged in lists.
 */
export function projectOfKey(
  key: string,
  projects: Project[],
  hosts: Host[],
): Project | undefined {
  const listed = projects.find((one) => one.key === key)
  if (listed) return listed
  const host = hosts.find((one) => key.startsWith(`${one.host}/`))
  if (!host) return undefined
  return {
    key,
    tool: host.tool,
    host: host.host,
    path: key.slice(host.host.length + 1),
    web: `https://${key}`,
  }
}

/** By project key, how many of `requests` there are. */
export function countByProject(requests: Across[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const one of requests) counts.set(one.project, (counts.get(one.project) ?? 0) + 1)
  return counts
}

/**
 * The Projects tab's two sections: the favorites in the order they were
 * starred (one the lists left out still there, to unstar), then the rest,
 * what waits for the user first, else as the forge listed them.
 */
export function sectionsOf(
  projects: Project[],
  hosts: Host[],
  favorites: string[],
  waiting: Map<string, number>,
): { favorites: Project[]; rest: Project[] } {
  const starred = new Set(favorites)
  return {
    favorites: favorites.flatMap((key) => projectOfKey(key, projects, hosts) ?? []),
    rest: projects
      .filter((one) => !starred.has(one.key))
      .map((one, at) => ({ one, at, waits: waiting.get(one.key) ?? 0 }))
      .toSorted((a, b) => b.waits - a.waits || a.at - b.at)
      .map(({ one }) => one),
  }
}

/** Whether `query` is in the project's path or description, case aside. */
export function projectMatches(project: Project, query: string): boolean {
  const words = query.trim().toLowerCase()
  if (!words) return true
  return [project.path, project.description ?? ''].some((one) =>
    one.toLowerCase().includes(words),
  )
}

/** Whether `query` is in the request's title, project, author or number, case aside. */
export function acrossMatches(request: Across, query: string): boolean {
  return (
    matches(request, query) ||
    request.path.toLowerCase().includes(query.trim().toLowerCase())
  )
}

/** The host filter: every host, or one. */
export const onHost = (host: string, filter: string) =>
  filter === 'all' || host === filter

/** A clone into the cache, as the app makes it. */
export type Clone =
  | { state: 'cloning'; command: string; phase?: string; percent?: number }
  | { state: 'done'; dir: string }
  | {
      state: 'failed'
      command: string
      said: string
      /** How to mend it, when git's words say: a command to run. */
      hint?: { said: string; command: string }
    }
  | { state: 'canceled' }

/** What `POST /api/home/checkout` answers: the folder checked, and kept when asked. */
export type FolderCheck =
  { ok: true; dir: string; kept?: boolean } | { ok: false; said: string }

/** A clone of the cache, as `GET /api/home/checkouts` lists it. */
interface Cached {
  key: string
  dir: string
  bytes: number
  usedAt: string
  /** Unused past the rule: the next cleanup removes it, unless it holds work. */
  stale: boolean
}

export interface CheckoutsPayload {
  clonesDir: string
  unusedDays: number
  standalone: boolean
  checkouts: { key: string; dir: string; cached: boolean }[]
  cache: Cached[]
  projectsProblem?: string
}

/** What `POST /api/home/cache/clean` answers. */
export interface CleanAnswer {
  removed: { key: string; dir: string; bytes: number }[]
  /** Left in the cache, with why: holding work, being cloned, or not removable. */
  failed: { key: string; said: string }[]
  /** Removed, but projects.json still names it as the checkout. */
  unforgotten: { key: string; said: string }[]
}

/** A size on disk, short. */
export function bytesText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let size = bytes / 1024
  let unit = 0
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024
    unit += 1
  }
  return `${size >= 10 ? Math.round(size) : size.toFixed(1)} ${units[unit]}`
}
