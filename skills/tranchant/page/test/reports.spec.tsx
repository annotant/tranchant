import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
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
  expect(
    document.getElementById(toggle.getAttribute('aria-controls')!)?.textContent,
  ).toBe('The loop has no limit.')
  fireEvent.click(toggle)
  expect(screen.queryByText('no limit')).toBeNull()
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
