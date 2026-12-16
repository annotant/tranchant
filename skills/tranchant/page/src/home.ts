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
  /** Opened by the `tranchant` command: no session reads its picks, a terminal opens for each. */
  standalone: boolean
  settingsProblem?: string
  reason?: string
  /** `lists`: the command that lists its requests. */
  forge?: { tool: 'gh' | 'glab'; host: string; path: string; web: string; lists: string }
  logins: CliLogin[]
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
  review?: { status: ReviewStatus; createdAt: string }
}

export interface RequestsPayload {
  tool: 'gh' | 'glab'
  /** What listed them, said on the page. */
  command: string
  listedAt: string
  /** Listed without their size and checks: the forge did not give them. */
  unsized: number
  requests: Request[]
}

export type PickAction = 'review' | 'open' | 'comments'

/** What `POST /api/home/pick` answers: handed to the session, or to a terminal it opened; the command either way. */
export interface PickAnswer {
  started: PickAction
  via: 'session' | 'terminal'
  command: string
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
  return days < 60 ? `${days} d` : `${Math.floor(days / 30)} mo`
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
  return answer.via === 'terminal'
    ? `A terminal opened, running Claude Code in the project: ${what}. Claude Code may first ask you to trust the folder.`
    : `Sent to the Claude Code session that opened this app: ${what}, or the session says why not.`
}
