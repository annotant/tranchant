// Columns, rows and cells have no identity but their place: a report is replaced whole.
/* oxlint-disable react/no-array-index-key */
import { useEffect, useState } from 'react'
import type { ProcessReport, ReportRow, ReportTone } from './domain'
import { Markdown } from './markdown'

/** The page of a process's reports; `/<slug>` after it names one of them. */
export const REPORTS_HASH = '#reports'

export const reportHref = (slug: string) => `${REPORTS_HASH}/${encodeURIComponent(slug)}`

const sectionId = (slug: string) => `tr-ps-report-${slug}`

const NO_ROWS: ReadonlySet<string> = new Set()
const NO_PROBLEMS: readonly string[] = []

/**
 * What each row is to its open details: its cells, and which of the rows
 * with those cells it is, so a report published again keeps open the rows
 * that did not change.
 */
function rowKeys(rows: readonly ReportRow[]): string[] {
  const seen = new Map<string, number>()
  return rows.map((row) => {
    const cells = JSON.stringify(row.cells)
    const nth = seen.get(cells) ?? 0
    seen.set(cells, nth + 1)
    return `${cells}#${nth}`
  })
}

/** A status word of the process, coloured by its tone; with `count`, how many rows say it. */
export function StatusWord({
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

/** The row's status word when none of its cells holds it: it then shows in a column of its own. */
const ownStatus = (row: ReportRow) =>
  row.status !== undefined && !row.cells.includes(row.status) ? row.status : undefined

/** The status words the rows say, in the order the report declares them, each with how many rows say it. */
function tallyOf(report: ProcessReport): [string, number][] {
  const counts = new Map<string, number>()
  for (const { status } of report.rows)
    if (status !== undefined) counts.set(status, (counts.get(status) ?? 0) + 1)
  return Object.keys(report.statuses ?? {}).flatMap((word) => {
    const count = counts.get(word)
    return count ? [[word, count] as [string, number]] : []
  })
}

function Row({
  row,
  report,
  detailsId,
  ownColumn,
  open,
  onToggle,
}: {
  row: ReportRow
  report: ProcessReport
  detailsId: string
  /** The table has a Status column of its own. */
  ownColumn: boolean
  open: boolean
  onToggle: () => void
}) {
  const cell = (text: string) =>
    text === row.status ? <StatusWord word={text} tone={report.statuses?.[text]} /> : text
  const [first = '', ...rest] = row.cells
  const own = ownStatus(row)
  return (
    <>
      <tr>
        <th scope="row">
          {row.details ? (
            <button
              type="button"
              className="tr-ps-row-btn"
              aria-expanded={open}
              aria-controls={open ? detailsId : undefined}
              onClick={onToggle}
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
        </th>
        {rest.map((text, at) => (
          <td key={at}>{cell(text)}</td>
        ))}
        {ownColumn && (
          <td>
            {own !== undefined && <StatusWord word={own} tone={report.statuses?.[own]} />}
          </td>
        )}
      </tr>
      {row.details && open && (
        <tr id={detailsId} className="tr-ps-details">
          <td colSpan={row.cells.length + (ownColumn ? 1 : 0)}>
            <Markdown source={row.details} headings={false} />
          </td>
        </tr>
      )}
    </>
  )
}

function Report({
  report,
  open,
  onToggle,
}: {
  report: ProcessReport
  /** The rows whose details show, by their key of `rowKeys`. */
  open: ReadonlySet<string>
  onToggle: (row: string) => void
}) {
  const tally = tallyOf(report)
  const ownColumn = report.rows.some((row) => ownStatus(row) !== undefined)
  const keys = rowKeys(report.rows)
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
              {report.rows.map((row, index) => (
                <Row
                  key={index}
                  row={row}
                  report={report}
                  detailsId={`${sectionId(report.slug)}-details-${index}`}
                  ownColumn={ownColumn}
                  open={open.has(keys[index] ?? '')}
                  onToggle={() => onToggle(keys[index] ?? '')}
                />
              ))}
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
  const [openRows, setOpenRows] = useState<ReadonlyMap<string, ReadonlySet<string>>>(
    new Map(),
  )
  const found = reports.some((one) => one.slug === focus)
  useEffect(() => {
    if (focus && found)
      document.getElementById(sectionId(focus))?.scrollIntoView?.({ block: 'start' })
  }, [focus, found])
  const toggle = (slug: string, row: string) =>
    setOpenRows((current) => {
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
          Tranchant could not read the process’s {problem}.
          {reports.length > 0 && ' What it could read shows below.'}
        </p>
      ))}
      {reports.length === 0 && problems.length === 0 && (
        <p className="tr-muted tr-ps-page-empty">The process has published no report.</p>
      )}
      {reports.map((report) => (
        <Report
          key={report.slug}
          report={report}
          open={openRows.get(report.slug) ?? NO_ROWS}
          onToggle={(row) => toggle(report.slug, row)}
        />
      ))}
    </main>
  )
}
