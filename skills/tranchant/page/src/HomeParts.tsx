// What the home's two places share: a project's list (HomeView) and the
// user's projects (ProjectsView).
import { PIPELINE_LABELS, type Pipeline, type ReviewStatus, REVIEW_LABELS } from './home'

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

/** The pipeline's state with its icon, as a chip. */
export function PipelineChip({ pipeline, word }: { pipeline: Pipeline; word: string }) {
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

/** Its review's state as a chip, or that there is none. */
export function ReviewChip({ review }: { review: { status: ReviewStatus } | undefined }) {
  return review ? (
    <span className={`tr-chip ${REVIEW_CHIPS[review.status]}`}>
      {REVIEW_LABELS[review.status]}
    </span>
  ) : (
    <span className="tr-muted">Not reviewed</span>
  )
}

/** The star that adds a project to the favorites, or removes it. */
export function Star({
  path,
  on,
  busy,
  onToggle,
  className = 'tr-pj-star',
}: {
  path: string
  on: boolean
  busy?: boolean
  onToggle: () => void
  className?: string
}) {
  const label = on ? `Remove ${path} from favorites` : `Add ${path} to favorites`
  return (
    <button
      type="button"
      className={className}
      aria-pressed={on}
      aria-label={label}
      title={label}
      disabled={busy}
      onClick={onToggle}
    >
      <svg
        width="17"
        height="17"
        viewBox="0 0 24 24"
        fill={on ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth={on ? 0 : 1.8}
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12 3.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.8l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z" />
      </svg>
    </button>
  )
}
