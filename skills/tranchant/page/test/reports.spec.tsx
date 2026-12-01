import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { ProcessReport } from '../src/domain'
import { ProcessReports } from '../src/ProcessReports'

const SCENARIOS: ProcessReport = {
  slug: 'scenarios',
  title: 'Scenarios',
  columns: ['Scenario', 'Files', 'Status'],
  statuses: { 'Must resolve': 'broken', Clear: 'ok', 'Needs owner': 'uncertain' },
  rows: [
    {
      cells: ['Retry after a timeout', 'src/api/retry.ts', 'Must resolve'],
      status: 'Must resolve',
      details: 'The loop has **no limit**.',
    },
    { cells: ['Two tabs', 'src/chat/tabLock.ts', 'Clear'], status: 'Clear' },
    { cells: ['A third tab', 'src/chat/tabLock.ts', 'Clear'], status: 'Clear' },
  ],
}

test('a report shows its columns and rows, its status words coloured by tone and counted', () => {
  render(<ProcessReports reports={[SCENARIOS]} />)
  const report = screen.getByRole('region', { name: 'Scenarios' })
  expect(
    within(report)
      .getAllByRole('columnheader')
      .map((one) => one.textContent),
  ).toEqual(['Scenario', 'Files', 'Status'])
  const tally = within(report).getByLabelText('Every status in this report')
  expect([...tally.children].map((one) => [one.textContent, one.className])).toEqual([
    ['1 Must resolve', 'tr-ps-ans tr-ps-ans--broken'],
    ['2 Clear', 'tr-ps-ans tr-ps-ans--ok'],
  ])
  const [, first, second] = within(report).getAllByRole('row')
  expect(within(first!).getByText('Must resolve').className).toBe(
    'tr-ps-ans tr-ps-ans--broken',
  )
  expect(within(second!).getByText('Clear').className).toBe('tr-ps-ans tr-ps-ans--ok')
  // The word is one of its cells: no column is added for it.
  expect(within(second!).getAllByRole('cell')).toHaveLength(2)
})

test('a row opens on its details, Markdown; one with none has nothing to open', () => {
  render(<ProcessReports reports={[SCENARIOS]} />)
  const toggle = screen.getByRole('button', { name: 'Retry after a timeout' })
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  expect(screen.queryByText('no limit')).toBeNull()
  fireEvent.click(toggle)
  expect(toggle.getAttribute('aria-expanded')).toBe('true')
  expect(screen.getByText('no limit').tagName).toBe('STRONG')
  const details = document.getElementById(toggle.getAttribute('aria-controls')!)!
  expect(details.tagName).toBe('TR')
  expect(details.textContent).toBe('The loop has no limit.')
  expect(details.querySelector('td')?.colSpan).toBe(3)
  fireEvent.click(toggle)
  expect(screen.queryByText('no limit')).toBeNull()
  expect(toggle.hasAttribute('aria-controls')).toBe(false)
  expect(screen.queryByRole('button', { name: 'Two tabs' })).toBeNull()
})

test('a status no cell holds shows in a column of its own; one with no tone, or no status, stays plain', () => {
  render(
    <ProcessReports
      reports={[
        {
          slug: 'aspects',
          title: 'Aspects',
          columns: ['Aspect'],
          statuses: { ran: 'ok', skipped: 'none' },
          rows: [
            { cells: ['code'], status: 'ran' },
            { cells: ['simplify'], status: 'skipped' },
            { cells: ['types'] },
          ],
        },
      ]}
    />,
  )
  const report = screen.getByRole('region', { name: 'Aspects' })
  expect(
    within(report)
      .getAllByRole('columnheader')
      .map((one) => one.textContent),
  ).toEqual(['Aspect', 'Status'])
  expect(within(report).getByText('skipped').className).toBe('tr-ps-ans tr-ps-ans--none')
  const last = within(report).getAllByRole('row').at(-1)!
  expect(last.textContent).toBe('types')
})

test('no report, an empty one and one that cannot be read are each said', () => {
  const { rerender } = render(<ProcessReports reports={[]} />)
  expect(screen.getByText('The process has published no report.')).toBeTruthy()
  rerender(
    <ProcessReports
      reports={[{ slug: 'plan', title: 'Plan', columns: ['Step'], rows: [] }]}
      problems={['reports: broken.json is not JSON']}
    />,
  )
  expect(screen.queryByText('The process has published no report.')).toBeNull()
  expect(
    within(screen.getByRole('region', { name: 'Plan' })).getByText('No row yet.'),
  ).toBeTruthy()
  expect(screen.getByRole('status').textContent).toBe(
    'Tranchant could not read the process’s reports: broken.json is not JSON. What it could read shows below.',
  )
  expect(
    screen.getByRole('link', { name: 'Back to the review' }).getAttribute('href'),
  ).toBe('#')
})

test('reports that cannot be read at all are not taken for none', () => {
  render(
    <ProcessReports
      reports={[]}
      problems={['reports: process/reports cannot be read (EACCES)']}
    />,
  )
  expect(screen.getByRole('status').textContent).toBe(
    'Tranchant could not read the process’s reports: process/reports cannot be read (EACCES).',
  )
  expect(screen.queryByText('The process has published no report.')).toBeNull()
})

test('a report of one row counts nothing; a status in a cell leaves the added column empty on its row', () => {
  render(
    <ProcessReports
      reports={[
        {
          slug: 'one',
          title: 'One',
          columns: ['Step', 'Status'],
          statuses: { Clear: 'ok' },
          rows: [{ cells: ['Plan', 'Clear'], status: 'Clear' }],
        },
        {
          slug: 'mixed',
          title: 'Mixed',
          columns: ['Step', 'Word'],
          statuses: { 'Needs owner': 'uncertain' },
          rows: [
            { cells: ['Plan', 'Needs owner'], status: 'Needs owner' },
            { cells: ['Wave', 'later'], status: 'Needs owner' },
          ],
        },
      ]}
    />,
  )
  expect(
    within(screen.getByRole('region', { name: 'One' })).queryByLabelText(
      'Every status in this report',
    ),
  ).toBeNull()
  const [, inCell, own] = within(
    screen.getByRole('region', { name: 'Mixed' }),
  ).getAllByRole('row')
  expect([...inCell!.children].map((one) => one.textContent)).toEqual([
    'Plan',
    'Needs owner',
    '',
  ])
  expect([...own!.children].map((one) => one.textContent)).toEqual([
    'Wave',
    'later',
    'Needs owner',
  ])
  expect(
    within(own!).getByText('Needs owner').classList.contains('tr-ps-ans--uncertain'),
  ).toBe(true)
})

/** The toggles of the rows named as SCENARIOS' first, one per report shown. */
const toggles = () => screen.getAllByRole('button', { name: 'Retry after a timeout' })

test('a row open in one report leaves the other reports closed, and stays open when its report is published again', () => {
  const other = { ...SCENARIOS, slug: 'again', title: 'Again' }
  const { rerender } = render(<ProcessReports reports={[SCENARIOS, other]} />)
  fireEvent.click(toggles()[0]!)
  expect(toggles().map((one) => one.getAttribute('aria-expanded'))).toEqual([
    'true',
    'false',
  ])
  // Published again, a row added before it: the row that was open still is, not the one at its place.
  rerender(
    <ProcessReports
      reports={[
        {
          ...SCENARIOS,
          rows: [
            { cells: ['New', 'src/new.ts', 'Clear'], status: 'Clear', details: 'New.' },
            ...SCENARIOS.rows,
          ],
        },
        other,
      ]}
    />,
  )
  expect(toggles()[0]!.getAttribute('aria-expanded')).toBe('true')
  expect(screen.getByRole('button', { name: 'New' }).getAttribute('aria-expanded')).toBe(
    'false',
  )
})

test('#reports/<slug> scrolls to its report, and to nothing for a report that is not there', () => {
  const scroll = vi.fn<(this: Element) => void>()
  Element.prototype.scrollIntoView = scroll
  try {
    const other = { ...SCENARIOS, slug: 'again', title: 'Again' }
    const { rerender } = render(
      <ProcessReports reports={[SCENARIOS, other]} focus="gone" />,
    )
    expect(scroll).not.toHaveBeenCalled()
    rerender(<ProcessReports reports={[SCENARIOS, other]} focus="again" />)
    expect(scroll.mock.contexts).toEqual([screen.getByRole('region', { name: 'Again' })])
  } finally {
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
  }
})

test('two rows with the same cells open each on its own', () => {
  const row = { cells: ['Same', 'src/a.ts', 'Clear'], status: 'Clear' }
  render(
    <ProcessReports
      reports={[
        {
          ...SCENARIOS,
          rows: [
            { ...row, details: 'First.' },
            { ...row, details: 'Second.' },
          ],
        },
      ]}
    />,
  )
  const [first, second] = screen.getAllByRole('button', { name: 'Same' })
  fireEvent.click(second!)
  expect(first!.getAttribute('aria-expanded')).toBe('false')
  expect(screen.queryByText('First.')).toBeNull()
  expect(screen.getByText('Second.')).toBeTruthy()
})
