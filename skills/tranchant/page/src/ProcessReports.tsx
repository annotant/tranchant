// Columns, rows and cells have no identity but their place: a report is replaced whole.
/* oxlint-disable react/no-array-index-key */
import { useEffect, useState } from 'react'
import type { ProcessReport, ReportRow, ReportTone } from './domain'
import { Markdown } from './markdown'

/** The page of a process's reports; `/<slug>` after it names one of them. */
export const REPORTS_HASH = '#reports'

export const reportHref = (slug: string) => `${REPORTS_HASH}/${encodeURIComponent(slug)}`

const sectionId = (slug: string) => `tr-ps-report-${slug}`

const NO_ROWS: ReadonlySet<number> = new Set()
const NO_PROBLEMS: readonly string[] = []

/** A status word of the process, coloured by its tone; with `count`, how many rows say it. */
function StatusWord({
  word,
  tone,
  count,
}: {
  word: string
  tone: ReportTone | undefined
  count?: number
}) {
  return (
    <span className={`tr-ps-ans tr-ps-ans--${tone ?? 'none'}`}>
      {count !== undefined && `${count} `}
      {word}
    </span>
  )
}

/** Whether the row's status word is one of its cells: it is coloured there, else in a column of its own. */
const statusInCells = (row: ReportRow) =>
  row.status !== undefined && row.cells.includes(row.status)

/** The report's status words in the order it declares them, each with the rows that say it. */
function tallyOf(report: ProcessReport): [string, number][] {
  const counts = new Map<string, number>()
  for (const { status } of report.rows)
    if (status !== undefined) counts.set(status, (counts.get(status) ?? 0) + 1)
  return Object.keys(report.statuses ?? {}).flatMap((word) => {
    const count = counts.get(word)
    return count ? [[word, count] as [string, number]] : []
  })
}

function Report({
  report,
  open,
  onToggle,
}: {
  report: ProcessReport
  /** The rows whose details show, by index. */
  open: ReadonlySet<number>
  onToggle: (row: number) => void
}) {
  const tally = tallyOf(report)
  const ownColumn = report.rows.some(
    (row) => row.status !== undefined && !statusInCells(row),
  )
  const titleId = `${sectionId(report.slug)}-title`
  return (
    <section
      id={sectionId(report.slug)}
      className="tr-ps-section"
      aria-labelledby={titleId}
    >
      <div className="tr-ps-section-head">
        <h3 id={titleId}>{report.title}</h3>
        {report.rows.length > 1 && tally.length > 0 && (
          <span className="tr-ps-answers" aria-label="Every status in this report">
            {tally.map(([word, count]) => (
              <StatusWord
                key={word}
                word={word}
                tone={report.statuses?.[word]}
                count={count}
              />
            ))}
          </span>
        )}
      </div>
      {report.rows.length === 0 ? (
        <p className="tr-muted">No row yet.</p>
      ) : (
        <div className="tr-tk-scroll">
          <table className="tr-tk-table tr-ps-table">
            <thead>
              <tr>
                {report.columns.map((column, index) => (
                  <th key={index} scope="col">
                    {column}
                  </th>
                ))}
                {ownColumn && <th scope="col">Status</th>}
              </tr>
            </thead>
            <tbody>
              {report.rows.map((row, index) => {
                const detailsId = `${sectionId(report.slug)}-details-${index}`
                const shown = open.has(index)
                const cell = (text: string) =>
                  text === row.status ? (
                    <StatusWord word={text} tone={report.statuses?.[text]} />
                  ) : (
                    text
                  )
                const [first = '', ...rest] = row.cells
                return (
                  <tr key={index} className={shown ? 'tr-ps-row--open' : undefined}>
                    <th scope="row">
                      {row.details ? (
                        <button
                          type="button"
                          className="tr-ps-row-btn"
                          aria-expanded={shown}
                          aria-controls={detailsId}
                          onClick={() => onToggle(index)}
                        >
                          <svg
                            width="12"
                            height="12"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <path d="M9 6l6 6-6 6" />
                          </svg>
                          <span>{cell(first)}</span>
                        </button>
                      ) : (
                        cell(first)
                      )}
                      {row.details && shown && (
                        <div id={detailsId} className="tr-ps-details">
                          <Markdown source={row.details} headings={false} />
                        </div>
                      )}
                    </th>
                    {rest.map((text, at) => (
                      <td key={at}>{cell(text)}</td>
                    ))}
                    {ownColumn && (
                      <td>
                        {row.status !== undefined && !statusInCells(row) && (
                          <StatusWord
                            word={row.status}
                            tone={report.statuses?.[row.status]}
                          />
                        )}
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

/** The tables a process published, each as the process wrote it: its columns, its rows, its status words by tone. */
export function ProcessReports({
  reports,
  problems = NO_PROBLEMS,
  focus,
}: {
  reports: readonly ProcessReport[]
  /** What Tranchant could not read of them. */
  problems?: readonly string[]
  /** The report `#reports/<slug>` names: scrolled to. */
  focus?: string | undefined
}) {
  // By report, the rows whose details show.
  const [open, setOpen] = useState<ReadonlyMap<string, ReadonlySet<number>>>(new Map())
  const found = reports.some((one) => one.slug === focus)
  useEffect(() => {
    if (!focus || !found) return
    const element = document.getElementById(sectionId(focus))
    // happy-dom lays nothing out and has no scrollIntoView.
    if (typeof element?.scrollIntoView === 'function')
      element.scrollIntoView({ block: 'start' })
  }, [focus, found])
  const toggle = (slug: string, row: number) =>
    setOpen((current) => {
      const rows = new Set(current.get(slug))
      if (rows.has(row)) rows.delete(row)
      else rows.add(row)
      return new Map(current).set(slug, rows)
    })
  return (
    <main className="tr-ps-page" aria-labelledby="tr-ps-reports-title">
      <div className="tr-settings-head tr-ps-page-head">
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
        <h2 id="tr-ps-reports-title">Reports</h2>
        <span className="tr-muted">
          Published by the process as it ran, in its own words.
        </span>
      </div>
      {problems.map((problem) => (
        <p key={problem} className="tr-ps-notice tr-ps-page-notice" role="status">
          Tranchant could not read the process’s {problem}. What it could read shows
          below.
        </p>
      ))}
      {reports.length === 0 && (
        <p className="tr-muted tr-ps-page-empty">The process has published no report.</p>
      )}
      {reports.map((report) => (
        <Report
          key={report.slug}
          report={report}
          open={open.get(report.slug) ?? NO_ROWS}
          onToggle={(row) => toggle(report.slug, row)}
        />
      ))}
    </main>
  )
}
