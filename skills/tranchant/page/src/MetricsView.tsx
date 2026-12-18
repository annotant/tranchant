import { type ReactNode, useState } from 'react'
import { plural } from './domain'
import {
  type Bar,
  barsOf,
  cellTokens,
  FLAG_RUNS,
  type GroupKey,
  groupOptions,
  type LensSort,
  lensRowsOf,
  type MetricsPayload,
  overviewOf,
  pickReviews,
  SERIES,
  sortLensRows,
  sparkPoints,
  stageAveragesOf,
  verificationOf,
} from './metrics'

const STAGE_FOOT =
  "Each figure is the mean over the reviews that ran the stage, in the period. The runner's tokens are split by its figure as it started and ended each stage, else by its turns, its agents' by the stage they were started in. Kept: the findings of the stage's agents still standing, confirmed and not dropped. Last runs: its tokens in each review, the oldest first."

const CHART = (
  <svg
    width="12"
    height="12"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
  </svg>
)

/** The header's link to the Metrics screen, beside the Tokens chip; on it, back to the review. */
export function MetricsLink({ open }: { open: boolean }) {
  return (
    <a
      className="tr-chip tr-tk-chip"
      href={open ? '#' : '#metrics'}
      aria-current={open ? 'page' : undefined}
      title={
        open
          ? 'Back to the review'
          : "The project's reviews: what they spent and what it bought"
      }
    >
      {CHART}
      Metrics
    </a>
  )
}

const PERIODS = [10, 20, 30] as const

const LENS_COLUMNS: [LensSort, string, string][] = [
  ['runs', 'Runs', 'The reviews it ran in'],
  ['perRun', 'Tokens / run', "Its reviewer's and its verifiers' tokens, a run"],
  ['perFile', 'Per file', "Its reviewer's tokens per changed file it read, the median"],
  ['landed', 'Landed', 'Its findings, those its verifier removed included'],
  [
    'confirmed',
    'Confirmed',
    'Confirmed by its verifier, of the findings a verifier checked',
  ],
  ['kept', 'Kept', 'Fixed, posted or moved to an issue, of those confirmed'],
  ['perKept', 'Tokens / kept', 'What a kept finding cost, its verifications included'],
]

const LENS_FOOT =
  'A run: a review its reviewer or a verifier started in, or it landed a finding. Per file: whole figures only. Kept: fixed, posted or moved to an issue; a review still being settled keeps fewer. A figure with a part not reported reads “at least”.'

function Meter({ value }: { value: number | null }) {
  if (value === null) return <span className="tr-muted">—</span>
  return (
    <span className="tr-mx-meter">
      <span className="tr-mx-meter-bar" aria-hidden="true">
        <span style={{ width: `${Math.min(value, 100)}%` }} />
      </span>
      {value} %
    </span>
  )
}

function BarDetail({ bar }: { bar: Bar }) {
  return (
    <aside className="tr-mx-pick" aria-live="polite" aria-label="The review picked">
      <h4>
        {bar.date} · {bar.group}
      </h4>
      <div className="tr-muted tr-mx-pick-title">
        {bar.title}
        {bar.current && ' (this review)'}
      </div>
      <dl>
        {SERIES.map((series, i) => (
          <div key={series.key}>
            <dt>
              <i className={`tr-mx-swatch tr-mx-s${i + 1}`} aria-hidden="true" />
              {series.label}
            </dt>
            <dd>{bar.parts[i]?.text ?? '—'}</dd>
          </div>
        ))}
        <div className="tr-mx-pick-total">
          <dt>Total</dt>
          <dd>{bar.total}</dd>
        </div>
      </dl>
    </aside>
  )
}

/** The Metrics screen (`#metrics`): the project's reviews, what they spent and what it bought. */
export function MetricsView({
  metrics,
  error,
}: {
  metrics: MetricsPayload | undefined
  error: string | undefined
}) {
  const [last, setLast] = useState<number>(PERIODS[0])
  const [group, setGroup] = useState<GroupKey>('all')
  const [picked, setPicked] = useState<string>()
  const [sort, setSort] = useState<{ key: LensSort; descending: boolean }>({
    key: 'perKept',
    descending: true,
  })
  const options = metrics ? groupOptions(metrics.reviews) : []
  const active = options.some((one) => one.key === group) ? group : 'all'
  const head = (controls: boolean) => (
    <div className="tr-settings-head tr-mx-head">
      <a className="tr-btn tr-btn--link tr-settings-back" href="#">
        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
          <path
            d="M15 6l-6 6 6 6"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        Back to the review
      </a>
      <div className="tr-mx-title">
        <h2 id="tr-mx-title">Metrics</h2>
        <span className="tr-muted">
          This project&apos;s reviews: what they spent, and what it bought
        </span>
        {controls && metrics && (
          <span className="tr-mx-controls">
            <label>
              Group
              <select
                className="tr-select"
                value={active}
                onChange={(event) =>
                  setGroup(
                    options.find((one) => one.key === event.target.value)?.key ?? 'all',
                  )
                }
              >
                {options.map((one) => (
                  <option key={one.key} value={one.key}>
                    {one.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Period
              <select
                className="tr-select"
                value={last}
                onChange={(event) => setLast(Number(event.target.value))}
              >
                {PERIODS.map((count) => (
                  <option key={count} value={count}>
                    Last {count} reviews
                  </option>
                ))}
              </select>
            </label>
          </span>
        )}
      </div>
    </div>
  )
  const screen = (body: ReactNode, controls = false) => (
    <main
      className="tr-settings tr-settings--wide tr-tk-screen tr-mx"
      aria-labelledby="tr-mx-title"
    >
      {head(controls)}
      {body}
    </main>
  )
  if (error)
    return screen(
      <p className="tr-muted" role="alert">
        The project&apos;s reviews cannot be read: {error}
      </p>,
    )
  if (!metrics)
    return screen(<p className="tr-muted">Reading the project&apos;s reviews…</p>)
  const reviews = pickReviews(metrics.reviews, { group: active, last })
  const footer = (
    <p className="tr-tk-foot">
      Read from the last {plural(metrics.scanned, 'review folder')} written
      {metrics.skipped > 0 &&
        `; ${metrics.skipped} could not be read (the server's log says why)`}
      .
    </p>
  )
  if (!reviews.length)
    return screen(
      <>
        <p className="tr-muted">
          No review of this project reported its tokens yet
          {active === 'all' ? '' : ' in this group'}.
        </p>
        {footer}
      </>,
      true,
    )
  const tiles = overviewOf(reviews)
  const bars = barsOf(reviews)
  const shown =
    bars.find((one) => one.id === picked) ??
    bars.find((one) => one.current) ??
    bars.at(-1)
  const rows = lensRowsOf(reviews)
  const sorted = sortLensRows(rows, sort.key, sort.descending)
  const verification = verificationOf(reviews, rows)
  const stages = stageAveragesOf(reviews)
  const sortBy = (key: LensSort) =>
    setSort((now) => ({ key, descending: now.key === key ? !now.descending : true }))
  return screen(
    <>
      <section className="tr-mx-tiles" aria-label="The period at a glance">
        <div className="tr-mx-tile">
          <div className="tr-mx-k">Reviews</div>
          <div className="tr-mx-v">{tiles.reviews}</div>
          <div className="tr-mx-d">{tiles.reviewsNote}</div>
        </div>
        <div className="tr-mx-tile">
          <div className="tr-mx-k">Tokens</div>
          <div className="tr-mx-v">{tiles.tokens}</div>
          <div className="tr-mx-d">{tiles.usd ?? 'no price for every model'}</div>
        </div>
        <div className="tr-mx-tile">
          <div className="tr-mx-k">Median per review</div>
          <div className="tr-mx-v">{tiles.median}</div>
          <div className="tr-mx-d">tokens</div>
        </div>
        <div className="tr-mx-tile">
          <div className="tr-mx-k">Cache share</div>
          <div className="tr-mx-v">{tiles.cache}</div>
          <div className="tr-mx-d">of the input read from the cache</div>
        </div>
        <div className="tr-mx-tile">
          <div className="tr-mx-k">Per kept finding</div>
          <div className="tr-mx-v">{tiles.perKept}</div>
          <div className="tr-mx-d">{tiles.perKeptNote}</div>
        </div>
      </section>

      <section className="tr-mx-card" aria-labelledby="tr-mx-spend">
        <div className="tr-mx-card-head">
          <h3 id="tr-mx-spend">Spend per review</h3>
          <span className="tr-mx-hint">
            Tokens, stacked by kind of agent, the oldest first. A bar shows its review.
          </span>
        </div>
        <div className="tr-mx-body">
          <div className="tr-mx-legend" aria-label="Kinds">
            {SERIES.map((series, i) => (
              <span key={series.key}>
                <i className={`tr-mx-swatch tr-mx-s${i + 1}`} aria-hidden="true" />
                {series.label}
              </span>
            ))}
          </div>
          <div className="tr-mx-chart">
            <div className="tr-mx-plot-wrap">
              <div className="tr-mx-plot" role="group" aria-label="Tokens per review">
                {bars.map((bar) => (
                  <button
                    key={bar.id}
                    type="button"
                    className="tr-mx-col"
                    aria-pressed={bar.id === shown?.id}
                    aria-label={`${bar.date} · ${bar.group} · ${bar.total} tokens`}
                    title={`${bar.date} · ${bar.title} · ${bar.total} tokens`}
                    onClick={() => setPicked(bar.id)}
                  >
                    <span className="tr-mx-total">{bar.total}</span>
                    <span
                      className={`tr-mx-stack${bar.current ? ' tr-mx-stack--current' : ''}`}
                      style={{
                        height: `calc((100% - 18px) * ${Math.max(bar.height, 0.01)})`,
                      }}
                    >
                      {bar.parts.map((part, i) =>
                        part.tokens ? (
                          <span
                            key={part.key}
                            className={`tr-mx-seg tr-mx-s${i + 1}`}
                            style={{ flexGrow: part.share }}
                          />
                        ) : null,
                      )}
                    </span>
                  </button>
                ))}
              </div>
              <div className="tr-mx-dates" aria-hidden="true">
                {bars.map((bar) => (
                  <span key={bar.id}>{bar.date}</span>
                ))}
              </div>
            </div>
            {shown && <BarDetail bar={shown} />}
          </div>
        </div>
      </section>

      <section className="tr-mx-card" aria-labelledby="tr-mx-lenses">
        <div className="tr-mx-card-head">
          <h3 id="tr-mx-lenses">What each lens buys</h3>
          <span className="tr-mx-hint">Over its runs in these reviews</span>
        </div>
        <div className="tr-tk-scroll">
          <table className="tr-tk-table tr-mx-table">
            <thead>
              <tr>
                <th scope="col">Lens</th>
                {LENS_COLUMNS.map(([key, label, title]) => (
                  <th
                    key={key}
                    scope="col"
                    className="tr-tk-num"
                    title={title}
                    aria-sort={
                      sort.key === key
                        ? sort.descending
                          ? 'descending'
                          : 'ascending'
                        : undefined
                    }
                  >
                    <button
                      type="button"
                      className="tr-mx-sort"
                      onClick={() => sortBy(key)}
                    >
                      {label}
                      {sort.key === key && (
                        <span aria-hidden="true">{sort.descending ? ' ▾' : ' ▴'}</span>
                      )}
                    </button>
                  </th>
                ))}
                <th scope="col">Kept, last runs</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((row) => (
                <tr
                  key={row.lens}
                  className={row.keptNothing ? 'tr-tk-row--flag' : undefined}
                >
                  <th scope="row">
                    <span className="tr-tk-name">{row.lens}</span>
                    {row.keptNothing && (
                      <span className="tr-tk-flag tr-mx-flag">
                        kept nothing in its last {FLAG_RUNS} runs
                      </span>
                    )}
                  </th>
                  <td className="tr-tk-num">{row.runs}</td>
                  <td className="tr-tk-num">{cellTokens(row.perRun, row.floor)}</td>
                  <td className="tr-tk-num">{cellTokens(row.perFile)}</td>
                  <td className="tr-tk-num">{row.landed}</td>
                  <td className="tr-tk-num">
                    <Meter value={row.confirmed} />
                  </td>
                  <td className="tr-tk-num">
                    <Meter value={row.kept} />
                  </td>
                  <td className="tr-tk-num">
                    <strong>{cellTokens(row.perKept, row.floor)}</strong>
                  </td>
                  <td>
                    <svg
                      width="96"
                      height="22"
                      role="img"
                      aria-label={`Kept per run, its last ${plural(row.spark.length, 'run')}: ${row.spark.join(', ')}`}
                    >
                      <polyline
                        points={sparkPoints(row.spark, 96, 22)}
                        fill="none"
                        stroke="var(--tr-accent)"
                        strokeWidth="2"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                    </svg>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="tr-tk-foot tr-mx-foot">{LENS_FOOT}</p>
      </section>

      {stages.length > 0 && (
        <section className="tr-mx-card" aria-labelledby="tr-mx-stages">
          <div className="tr-mx-card-head">
            <h3 id="tr-mx-stages">Process by stage</h3>
            <span className="tr-mx-hint">
              Over {plural(reviews.filter((one) => one.process).length, 'process review')}
            </span>
          </div>
          <div className="tr-tk-scroll">
            <table className="tr-tk-table tr-mx-table">
              <thead>
                <tr>
                  <th scope="col">Stage</th>
                  <th scope="col" className="tr-tk-num">
                    Reviews
                  </th>
                  <th scope="col" className="tr-tk-num" title="The runner's tokens in it">
                    Runner
                  </th>
                  <th
                    scope="col"
                    className="tr-tk-num"
                    title="Its agents' tokens, and how many"
                  >
                    Agents
                  </th>
                  <th scope="col" className="tr-tk-num">
                    Tokens
                  </th>
                  <th scope="col" className="tr-tk-num">
                    Candidates
                  </th>
                  <th scope="col" className="tr-tk-num">
                    Kept
                  </th>
                  <th scope="col" className="tr-tk-num">
                    Per kept
                  </th>
                  <th scope="col">Last runs</th>
                </tr>
              </thead>
              <tbody>
                {stages.map((row) => (
                  <tr key={row.key}>
                    <th scope="row">
                      <span className="tr-tk-name">{row.name}</span>
                    </th>
                    <td className="tr-tk-num">{row.reviews}</td>
                    <td className="tr-tk-num">
                      {row.runner === null ? '—' : cellTokens(row.runner)}
                    </td>
                    <td className="tr-tk-num">
                      {row.children
                        ? `${cellTokens(row.agents)} · ${row.children.toFixed(row.children % 1 ? 1 : 0)}`
                        : '—'}
                    </td>
                    <td className="tr-tk-num">
                      <strong>{cellTokens(row.tokens)}</strong>
                    </td>
                    <td className="tr-tk-num">
                      {row.candidates === null ? '—' : row.candidates.toFixed(1)}
                    </td>
                    <td className="tr-tk-num">
                      {row.kept === null ? '—' : row.kept.toFixed(1)}
                    </td>
                    <td className="tr-tk-num">
                      {row.perKept === null ? '—' : cellTokens(row.perKept)}
                    </td>
                    <td>
                      <svg
                        width="96"
                        height="22"
                        role="img"
                        aria-label={`Tokens per review, its last ${plural(row.trend.length, 'run')}`}
                      >
                        <polyline
                          points={sparkPoints(row.trend, 96, 22)}
                          fill="none"
                          stroke="var(--tr-accent)"
                          strokeWidth="2"
                          strokeLinejoin="round"
                          strokeLinecap="round"
                        />
                      </svg>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="tr-tk-foot tr-mx-foot">{STAGE_FOOT}</p>
        </section>
      )}

      <section className="tr-mx-card" aria-labelledby="tr-mx-verify">
        <div className="tr-mx-card-head">
          <h3 id="tr-mx-verify">Verification</h3>
          <span className="tr-mx-hint">One verifier per finding</span>
        </div>
        <div className="tr-mx-body">
          <div className="tr-mx-stats">
            <div>
              <div className="tr-mx-k">Verifiers</div>
              <div className="tr-mx-v">{verification.tokens}</div>
            </div>
            <div>
              <div className="tr-mx-k">Share of the reviews</div>
              <div className="tr-mx-v">{verification.share}</div>
            </div>
            <div>
              <div className="tr-mx-k">Per finding checked</div>
              <div className="tr-mx-v">{verification.perFinding}</div>
            </div>
            <div>
              <div className="tr-mx-k">Not confirmed</div>
              <div className="tr-mx-v">
                {verification.notConfirmed} of {verification.checked}
              </div>
            </div>
          </div>
          <div className="tr-tk-scroll">
            <table className="tr-tk-table tr-mx-table">
              <thead>
                <tr>
                  <th scope="col">Lens</th>
                  <th scope="col" className="tr-tk-num">
                    Checked
                  </th>
                  <th
                    scope="col"
                    className="tr-tk-num"
                    title="Removed by its verifier, or left unconfirmed"
                  >
                    Not confirmed
                  </th>
                  <th scope="col" className="tr-tk-num">
                    Tokens / finding checked
                  </th>
                </tr>
              </thead>
              <tbody>
                {sorted
                  .filter((row) => row.verified > 0)
                  .map((row) => (
                    <tr key={row.lens}>
                      <th scope="row">
                        <span className="tr-tk-name">{row.lens}</span>
                      </th>
                      <td className="tr-tk-num">{row.verified}</td>
                      <td className="tr-tk-num">{row.notConfirmed}</td>
                      <td className="tr-tk-num">
                        {cellTokens(row.perVerified, row.floor)}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
      <p className="tr-tk-foot">
        Cache share: cache reads over input, cache reads and cache writes.
      </p>
      {footer}
    </>,
    true,
  )
}
