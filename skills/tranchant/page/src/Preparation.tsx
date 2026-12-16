import type { LensesProgress, Review } from './domain'

type State = 'done' | 'running' | 'failed' | 'held' | 'waiting'

const MARKS: Record<Exclude<State, 'running'>, { mark: string; label: string }> = {
  done: { mark: '✓', label: 'done' },
  failed: { mark: '✕', label: 'failed' },
  held: { mark: '‖', label: 'held' },
  waiting: { mark: '○', label: 'not run yet' },
}

const LABELS = {
  read: { github: 'Read the pull request', gitlab: 'Read the merge request' },
  fetch: 'Fetch its head',
  worktree: 'Make its worktree',
} as const

/**
 * What `/tranchant review <url>` did before the reviewers, as ticked steps:
 * the request read, its head fetched and its worktree made (prepare.mjs),
 * then the lenses building, then the reviewers starting, or waiting for
 * Start the review. Shown while the review prepares, or once it was refused.
 */
export function Preparation({
  review,
  lenses,
}: {
  review: Pick<Review, 'preparation' | 'status' | 'mr' | 'project' | 'checkout'>
  lenses: LensesProgress | undefined
}) {
  const done = review.preparation ?? []
  if (!done.length) return null
  const refused = review.status === 'refused'
  const waiting = lenses?.state === 'waiting'
  const forge = review.mr?.forge === 'github' ? 'github' : 'gitlab'
  const steps: { key: string; label: string; detail?: string; state: State }[] = [
    ...done.map((one) => ({
      key: one.step,
      label: one.step === 'read' ? LABELS.read[forge] : LABELS[one.step],
      detail: one.detail,
      state: 'done' as const,
    })),
    {
      key: 'lenses',
      label: `Build the lenses${lenses?.group ? ` of group ${lenses.group}` : ''}`,
      state: refused ? 'failed' : waiting ? 'done' : 'running',
    },
    {
      key: 'start',
      label: waiting
        ? 'Start the reviewers: the review waits for Start the review'
        : 'Start the reviewers',
      state: waiting ? 'held' : 'waiting',
    },
  ]
  return (
    <section className="tr-prep" aria-label="Preparation">
      <ol className="tr-sp-steps" aria-live="polite">
        {steps.map((step) => (
          <li key={step.key} className={`tr-sp-step tr-sp-step--${step.state}`}>
            {step.state === 'running' ? (
              <span className="tr-spinner" role="img" aria-label="running" />
            ) : (
              <span
                className="tr-sp-step-mark"
                role="img"
                aria-label={MARKS[step.state].label}
              >
                {MARKS[step.state].mark}
              </span>
            )}
            <span className="tr-sp-step-label">{step.label}</span>
            {step.detail && <code className="tr-sp-step-detail">{step.detail}</code>}
          </li>
        ))}
      </ol>
      {review.checkout && (
        <p className="tr-muted tr-prep-note">
          The files of your checkout, {review.checkout}, are not touched: the head is
          reviewed, and fixed, in {review.project}. That worktree goes once its reviews
          are settled, unless it holds a fix not committed.
        </p>
      )}
    </section>
  )
}
