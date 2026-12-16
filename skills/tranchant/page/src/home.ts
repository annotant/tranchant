// The home's data (home.mjs's routes) and how a request reads on it.

export type Tab = 'requested' | 'mine' | 'all'
export type Cli = 'auto' | 'glab' | 'gh'
export type Pipeline = 'success' | 'failed' | 'running' | 'canceled' | 'skipped'
export type ReviewStatus = 'preparing' | 'reviewing' | 'complete' | 'refused'

/** What `GET /api/home` answers: the project, its forge and the login to its CLI, or why there is none. */
export interface HomePayload {
  project: string
  name: string
  postWith: Cli
  version: string
  settingsProblem?: string
  reason?: string
  forge?: { tool: 'gh' | 'glab'; host: string; path: string; web: string }
  login?: { ok: true } | { ok: false; said: string; command?: string }
}

/** One open pull or merge request, with its review when the project has one. */
export interface Request {
  url: string
  number: number
  title: string
  author: string
  source: string
  target: string
  createdAt: string
  draft: boolean
  files?: number
  moreFiles?: boolean
  additions?: number
  deletions?: number
  pipeline?: Pipeline
  review?: { status: ReviewStatus; createdAt: string }
}

export interface RequestsPayload {
  tab: Tab
  tool: 'gh' | 'glab'
  /** Listed without their size and checks: the forge did not give them. */
  unsized: number
  requests: Request[]
}

export type PickAction = 'review' | 'open' | 'comments'

export const TABS: [Tab, string][] = [
  ['requested', 'Review requested'],
  ['mine', 'Mine'],
  ['all', 'All'],
]

export const CLIS: [Cli, string][] = [
  ['auto', 'From the remote'],
  ['glab', 'glab'],
  ['gh', 'gh'],
]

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

/** Its size as the forge gave it: files, then lines added and removed; '' when it gave none. */
export function sizeText(request: Request): string {
  const parts: string[] = []
  if (request.files !== undefined)
    parts.push(
      `${request.files}${request.moreFiles ? '+' : ''} ${request.files === 1 && !request.moreFiles ? 'file' : 'files'}`,
    )
  if (request.additions !== undefined || request.deletions !== undefined)
    parts.push(`+${request.additions ?? 0} −${request.deletions ?? 0}`)
  return parts.join(' · ')
}

export const PIPELINE_LABELS: Record<Pipeline, string> = {
  success: 'Checks passed',
  failed: 'Checks failed',
  running: 'Checks running',
  canceled: 'Checks canceled',
  skipped: 'Checks skipped',
}

export const REVIEW_LABELS: Record<ReviewStatus, string> = {
  preparing: 'Review preparing',
  reviewing: 'Reviewing',
  complete: 'Reviewed',
  refused: 'Review refused',
}

/** The request's reference as its forge writes it: `#12` on GitHub, `!12` on GitLab. */
export const refOf = (tool: 'gh' | 'glab', number: number) =>
  `${tool === 'gh' ? '#' : '!'}${number}`

/** The actions a request offers: review it (again), open its review, bring its threads in (the user's own). */
export function actionsOf(request: Request, tab: Tab): PickAction[] {
  return [
    ...(request.review ? (['open'] as const) : []),
    'review',
    ...(tab === 'mine' ? (['comments'] as const) : []),
  ]
}

export const ACTION_LABELS: Record<PickAction, (reviewed: boolean) => string> = {
  open: () => 'Open its review',
  review: (reviewed) => (reviewed ? 'Review again' : 'Review'),
  comments: () => 'Bring its threads in',
}

/** What the home says once a pick started. */
export const STARTED: Record<PickAction, string> = {
  review:
    'Sent to your Claude Code session: the review’s page opens in a new tab, or the session says why it could not.',
  open: 'Sent to your Claude Code session: its review opens in a new tab, or the session says where it is served.',
  comments:
    'Sent to your Claude Code session: its unresolved threads open in a new tab, one finding each, or the session says why not.',
}
