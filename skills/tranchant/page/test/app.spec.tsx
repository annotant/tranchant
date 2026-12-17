import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { RETRY_MS } from '../src/api'
import App from '../src/App'
import type { ProcessReport } from '../src/domain'
import {
  decisionsOf,
  diffPayload,
  mergeRequest,
  fakeEvents,
  fakeServer,
  FINDINGS,
  ORDER,
  payload,
  record,
  settingsPayload,
  STACKED,
} from './fixture'

const TITLE = 'Classification overview page'

/** A promise the test settles itself. */
function deferred() {
  const settlers: (() => void)[] = []
  const promise = new Promise<void>((settle) => settlers.push(settle))
  return { promise, resolve: () => settlers.forEach((settle) => settle()) }
}

/** Renders the page on a server without a diff: the list view, once the page knows. */
async function renderApp(data = payload()) {
  const server = fakeServer(data)
  render(<App />)
  await screen.findByRole('heading', { name: TITLE })
  await screen.findByRole('navigation', { name: 'Findings' })
  return server
}

/** Renders the page on a server that has the change's diff. */
async function renderDiffApp(data = payload()) {
  const server = fakeServer(data, {}, diffPayload())
  render(<App />)
  await screen.findByRole('heading', { name: TITLE })
  // The file list appears once the diff is parsed and the findings placed.
  await screen.findByRole('list', { name: 'Files' })
  return server
}

const selectedOption = () =>
  screen.getByRole('option', { selected: true }).id.replace('tr-option-', '')

const focusedMarker = () => document.querySelector('.tr-marker--focused')?.id

/** The file the file list marks as being read. */
const reading = () =>
  screen
    .getAllByRole('button', { current: 'location' })
    .map((item) => item.getAttribute('title'))

/** The ids of the elements a `scrollIntoView` spy was called on. */
const scrolledTo = (spy: { mock: { contexts: unknown[] } }) =>
  spy.mock.contexts.map((element) => (element instanceof Element ? element.id : ''))

test('the header shows the branch, the ownership, Jira, the counts and the version', async () => {
  await renderApp(
    payload({ records: { 'f-01': record('fixed'), 'f-03': record('dropped') } }),
  )
  expect(
    screen.getByText('feature/QO-9678/classification-overview → origin/master'),
  ).toBeDefined()
  expect(screen.getByText('your branch')).toBeDefined()
  expect(screen.getByRole('link', { name: 'QO-9678' }).getAttribute('href')).toBe(
    'https://jira.example/browse/QO-9678',
  )
  const tally = screen.getByLabelText('Findings by state')
  expect([...tally.querySelectorAll('dt')].map((dt) => dt.textContent)).toEqual([
    'To do',
    'Done',
    'Set aside',
  ])
  expect([...tally.querySelectorAll('dd')].map((dd) => dd.textContent)).toEqual([
    '3',
    '1',
    '1',
  ])
  expect(screen.getByText('tranchant 0.0.0-test')).toBeDefined()
  expect(screen.queryByText('checkout moved')).toBeNull()
})

test('the header shows what needs you and what runs; Needs you opens each in turn', async () => {
  await renderApp(
    payload({
      records: {
        'f-03': record('failed', { reason: 'tests red' }),
        'f-01': record('asking'),
        'f-04': record('working'),
      },
    }),
  )
  expect(screen.getByRole('button', { name: 'Needs you 2' })).toBeDefined()
  expect(screen.getByTitle('Waiting for an agent, or being fixed').textContent).toBe(
    'In progress 1',
  )
  expect(document.querySelector('.tr-attention .tr-spinner')).not.toBeNull()
  expect(document.querySelector('#tr-option-f-03 .tr-chip')?.className).toBe(
    'tr-chip tr-chip--needs-you',
  )
  // List order is f-02, f-01, f-05, f-03, f-04: f-01 first, then f-03, then f-01 again.
  fireEvent.click(screen.getByRole('button', { name: 'Needs you 2' }))
  await waitFor(() => expect(selectedOption()).toBe('f-01'))
  expect(screen.getByRole('option', { current: true }).id.replace('tr-option-', '')).toBe(
    'f-01',
  )
  fireEvent.click(screen.getByRole('button', { name: 'Needs you 2' }))
  await waitFor(() => expect(selectedOption()).toBe('f-03'))
  fireEvent.click(screen.getByRole('button', { name: 'Needs you 2' }))
  await waitFor(() => expect(selectedOption()).toBe('f-01'))
})

test('Needs you starts at the first in list order when the cursor is off the set', async () => {
  await renderApp(
    payload({ records: { 'f-01': record('asking'), 'f-03': record('failed') } }),
  )
  fireEvent.click(screen.getByText('Off-by-one in the page count'))
  await waitFor(() => expect(selectedOption()).toBe('f-05'))
  fireEvent.click(screen.getByRole('button', { name: 'Needs you 2' }))
  await waitFor(() => expect(selectedOption()).toBe('f-01'))
})

test('the header counters follow a change', async () => {
  const events = fakeEvents()
  const server = await renderApp(payload({ records: { 'f-01': record('asking') } }))
  expect(screen.getByRole('button', { name: 'Needs you 1' })).toBeDefined()
  server.set(payload({ records: { 'f-01': record('working') } }))
  events.send('changed')
  const none = await screen.findByRole('button', { name: 'Needs you 0' })
  expect(none.hasAttribute('disabled')).toBe(true)
  expect(screen.getByTitle('Waiting for an agent, or being fixed').textContent).toBe(
    'In progress 1',
  )
})

test('Needs you 1 opens the asking finding; at zero it is muted', async () => {
  await renderApp(payload({ records: { 'f-05': record('asking') } }))
  fireEvent.click(screen.getByRole('button', { name: 'Needs you 1' }))
  await waitFor(() => expect(selectedOption()).toBe('f-05'))
  cleanup()
  await renderApp()
  const none = screen.getByRole('button', { name: 'Needs you 0' })
  expect(none.hasAttribute('disabled')).toBe(true)
  expect(document.querySelector('.tr-attention .tr-spinner')).toBeNull()
})

test("theirs names the author's MR and warns when the checkout moved", async () => {
  await renderApp(payload({ ownership: 'theirs', current: 'deadbeef' }))
  const mr = screen.getByRole('link', { name: "jfdoe's MR !5746" })
  expect(mr.getAttribute('href')).toContain('/merge_requests/5746')
  expect(screen.getByText('checkout moved')).toBeDefined()
})

test('ours with an MR names it next to your branch', async () => {
  await renderApp(payload({ review: { mr: mergeRequest() } }))
  expect(screen.getByText('your branch')).toBeDefined()
  const mr = screen.getByRole('link', { name: '!5746' })
  expect(mr.getAttribute('href')).toContain('/merge_requests/5746')
})

test('the list is grouped in order and the first finding opens itself', async () => {
  await renderApp()
  const options = screen.getAllByRole('option')
  expect(options.map((option) => option.id.replace('tr-option-', ''))).toEqual(ORDER)
  expect(screen.getAllByRole('group').map((g) => g.getAttribute('aria-label'))).toContain(
    'Needs your review',
  )
  expect(selectedOption()).toBe('f-02')
  expect(screen.getByRole('article').textContent).toContain(
    'Admins skip the tenant check',
  )
  // Tags show as chips; a concern needs none.
  expect(screen.getAllByText('question')).toHaveLength(1)
  expect(screen.getAllByText('suggestion')).toHaveLength(1)
})

test('j/k move the cursor, Enter opens, x selects, f fixes the focused finding', async () => {
  const server = await renderApp()
  fireEvent.keyDown(document, { key: 'j' })
  fireEvent.keyDown(document, { key: 'j' })
  expect(selectedOption()).toBe('f-05')
  expect(screen.getByRole('article').textContent).toContain(
    'Admins skip the tenant check',
  )
  fireEvent.keyDown(document, { key: 'Enter' })
  expect(screen.getByRole('article').textContent).toContain(
    'Off-by-one in the page count',
  )
  fireEvent.keyDown(document, { key: 'k' })
  expect(selectedOption()).toBe('f-01')
  fireEvent.keyDown(document, { key: 'x' })
  expect(
    screen.getByRole('checkbox', { name: 'Select Null tenantId crashes the loop' }),
  ).toHaveProperty('checked', true)
  fireEvent.keyDown(document, { key: 'f' })
  await waitFor(() =>
    expect(server.posts).toEqual([
      { url: '/api/decisions', body: { decisions: [{ id: 'f-01', action: 'fix' }] } },
    ]),
  )
  // The cursor does not run past the ends.
  for (let i = 0; i < 10; i++) fireEvent.keyDown(document, { key: 'k' })
  expect(selectedOption()).toBe('f-02')
})

test('a decision on the finding shown opens the next open one in list order', async () => {
  // List order is f-02, f-01, f-05, f-03, f-04; f-01 is no longer open.
  const server = await renderApp(payload({ records: { 'f-01': record('fixed') } }))
  expect(selectedOption()).toBe('f-02')
  fireEvent.click(screen.getByRole('button', { name: 'Fix now' }))
  await waitFor(() => expect(selectedOption()).toBe('f-05'))
  expect(screen.getByRole('article').textContent).toContain(
    'Off-by-one in the page count',
  )
  fireEvent.keyDown(document, { key: 's' })
  await waitFor(() => expect(selectedOption()).toBe('f-03'))
  expect(decisionsOf(server.posts.at(-1))).toEqual([{ id: 'f-05', action: 'skip' }])
  expect(screen.queryByText('All findings settled')).toBeNull()
})

test('opening an issue stays on the finding, to watch it open', async () => {
  const server = await renderApp()
  expect(selectedOption()).toBe('f-02')
  fireEvent.click(screen.getByRole('button', { name: 'Open an issue' }))
  fireEvent.click(screen.getByRole('button', { name: 'Open the issue' }))
  await waitFor(() => expect(decisionsOf(server.posts.at(-1))[0]?.action).toBe('issue'))
  // Long enough for a jump to the next finding to have happened.
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(selectedOption()).toBe('f-02')
})

test('posting a comment stays on the finding, to watch it land', async () => {
  const server = await renderApp(
    payload({ ownership: 'theirs', review: { mr: mergeRequest() } }),
  )
  expect(selectedOption()).toBe('f-02')
  fireEvent.click(screen.getByRole('button', { name: 'Post as written' }))
  await waitFor(() => expect(decisionsOf(server.posts.at(-1))[0]?.action).toBe('post'))
  // Long enough for a jump to the next finding to have happened.
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(selectedOption()).toBe('f-02')
})

test('the next open finding wraps to the start of the list', async () => {
  await renderApp()
  fireEvent.click(screen.getByText('Use the design tokens'))
  await waitFor(() => expect(selectedOption()).toBe('f-04'))
  fireEvent.click(
    within(screen.getByRole('article')).getByRole('button', { name: 'Skip' }),
  )
  await waitFor(() => expect(selectedOption()).toBe('f-02'))
})

test('a decision on the last open finding stays on it and says all are settled', async () => {
  const records = {
    'f-01': record('fixed'),
    'f-03': record('dropped'),
    'f-04': record('skipped'),
    'f-05': record('posted'),
  }
  const server = await renderApp(payload({ records }))
  expect(selectedOption()).toBe('f-02')
  // What the page reloads once the decision applied.
  server.set(payload({ records: { ...records, 'f-02': record('skipped') } }))
  fireEvent.click(
    within(screen.getByRole('article')).getByRole('button', { name: 'Skip' }),
  )
  expect((await screen.findByText('All findings settled')).getAttribute('role')).toBe(
    'status',
  )
  expect(selectedOption()).toBe('f-02')
})

test('with fixes still running or asking, the last decision says what is left', async () => {
  const records = {
    'f-01': record('asking'),
    'f-03': record('dropped'),
    'f-04': record('skipped'),
    'f-05': record('working'),
  }
  const server = await renderApp(payload({ records }))
  server.set(payload({ records: { ...records, 'f-02': record('skipped') } }))
  fireEvent.click(
    within(screen.getByRole('article')).getByRole('button', { name: 'Skip' }),
  )
  await screen.findByText('Nothing left to do: 1 need you, 1 in progress')
  expect(screen.queryByText('All findings settled')).toBeNull()
})

test('a decision that did not apply leaves the finding shown', async () => {
  const server = await renderApp()
  server.down()
  fireEvent.click(screen.getByRole('button', { name: 'Fix now' }))
  await screen.findByText('Failed to fetch')
  expect(selectedOption()).toBe('f-02')
  expect(screen.queryByText('All findings settled')).toBeNull()
})

test('a decision that returns after the reviewer opened another does not move them', async () => {
  const server = await renderApp()
  const { promise: held, resolve: release } = deferred()
  const answer = server.fetch.getMockImplementation()
  server.fetch.mockImplementationOnce(async (input: string, init?: RequestInit) => {
    await held
    return answer ? answer(input, init) : Response.json({})
  })
  fireEvent.click(screen.getByRole('button', { name: 'Fix now' }))
  fireEvent.click(screen.getByText('Use the design tokens'))
  release()
  await waitFor(() => expect(server.posts).toHaveLength(1))
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(selectedOption()).toBe('f-04')
})

test('a batch decision does not move the finding shown', async () => {
  const server = await renderApp()
  fireEvent.keyDown(document, { key: 'x' })
  fireEvent.click(screen.getByRole('button', { name: /^Skip 1/ }))
  await waitFor(() => expect(server.posts).toHaveLength(1))
  expect(decisionsOf(server.posts[0])).toEqual([{ id: 'f-02', action: 'skip' }])
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(selectedOption()).toBe('f-02')
})

test('a fixed finding shows the files its fix wrote and their diff on demand', async () => {
  const data = payload({
    records: {
      'f-02': record('fixed', {
        runs: [{ id: 'r1', startedAt: 'a', endedAt: 'b', outcome: 'fixed' }],
      }),
    },
  })
  const server = fakeServer(data, {}, undefined, {
    'f-02': {
      files: [
        { path: 'src/api/guard.ts', since: ['f-05'] },
        { path: 'src/api/new.ts', since: [] },
      ],
      diff: [
        'diff --git a/src/api/guard.ts b/src/api/guard.ts',
        '--- a/src/api/guard.ts',
        '+++ b/src/api/guard.ts',
        '@@ -1 +1 @@',
        '-if (admin) return',
        '+if (admin && sameTenant) return',
        'diff --git a/src/api/new.ts b/src/api/new.ts',
        'new file mode 100644',
        '--- /dev/null',
        '+++ b/src/api/new.ts',
        '@@ -0,0 +1 @@',
        '+export const fresh = 1',
        '',
      ].join('\n'),
    },
  })
  render(<App />)
  await screen.findByRole('heading', { name: TITLE })
  fireEvent.click(await screen.findByRole('button', { name: 'View changes' }))
  const changes = await screen.findByRole('region', { name: 'Changes of the fix' })
  expect(server.fetch).toHaveBeenCalledWith('/api/changes/f-02', expect.anything())
  expect(within(changes).getByRole('note').textContent).toContain(
    'also changed since by f-05',
  )
  expect(
    within(changes).getByLabelText('Diff of src/api/guard.ts').textContent,
  ).toContain('if (admin && sameTenant) return')
  expect(within(changes).getByText('new file')).toBeDefined()
  expect(
    within(changes)
      .getByLabelText('Diff of src/api/new.ts')
      .querySelector('.tr-tok--keyword')?.textContent,
  ).toBe('export')
  fireEvent.click(within(changes).getByRole('button', { name: 'Hide changes' }))
  expect(screen.queryByRole('region', { name: 'Changes of the fix' })).toBeNull()
})

test('a fix that wrote no file says so', async () => {
  fakeServer(payload({ records: { 'f-02': record('fixed') } }))
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: 'View changes' }))
  await screen.findByText('The fix wrote no file in the project.')
})

test('shortcuts do nothing while typing, and p does nothing on ours', async () => {
  const server = await renderApp()
  fireEvent.click(screen.getByRole('button', { name: 'Add context for the fix' }))
  const box = screen.getByLabelText('Context for the fix')
  fireEvent.keyDown(box, { key: 'f' })
  fireEvent.keyDown(document, { key: 'p' })
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(server.posts).toEqual([])
})

test('clicking a row opens it; the detail shows the excerpt, related and the diagram', async () => {
  await renderApp()
  fireEvent.click(screen.getByRole('button', { name: /Null tenantId crashes the loop/ }))
  const article = screen.getByRole('article')
  expect(article.textContent).toContain('src/people/usePeople.ts:42')
  expect(screen.getByRole('note').textContent).toContain(
    'undefined when the drawer opens',
  )
  expect(screen.getByText('Related (1)')).toBeDefined()
  expect(article.textContent).toContain('src/people/useFiles.ts:11')
  fireEvent.click(screen.getByRole('button', { name: /Admins skip the tenant check/ }))
  expect(screen.getByRole('article').querySelector('svg')).not.toBeNull()
  expect(screen.getByRole('article').querySelector('script')).toBeNull()
  expect(screen.getByText('The admin branch bypasses the tenant check.')).toBeDefined()
})

test('the summary renders the Markdown and the strengths, and opens as the settings say', async () => {
  await renderApp()
  const summary = screen.getByText('Summary').closest('details')
  expect(summary?.open).toBe(true)
  expect(screen.getByRole('heading', { name: 'Change Map' }).tagName).toBe('H3')
  expect(screen.getByRole('link', { name: 'a link' })).toBeDefined()
  expect(screen.getByRole('heading', { name: 'What looks good' })).toBeDefined()
  expect(screen.getByText('Tests cover the empty state.')).toBeDefined()
  cleanup()
  await renderApp(
    payload({ review: { strengths: ['`parseRange` rejects a **reversed** range.'] } }),
  )
  const strength = screen
    .getByRole('region', { name: 'What looks good' })
    .querySelector('li')
  expect(strength?.querySelector('code')?.textContent).toBe('parseRange')
  expect(strength?.querySelector('strong')?.textContent).toBe('reversed')
  expect(strength?.textContent).not.toContain('`')
  cleanup()
  const server = fakeServer(payload())
  server.answerSettings(settingsPayload({ summary: 'closed' }))
  render(<App />)
  const closed = (await screen.findByText('Summary')).closest('details')
  expect(closed?.open).toBe(false)
  // Opening it is for this visit: nothing is written to the settings.
  fireEvent(closed!, new Event('toggle'))
  expect(server.settingsPut()).toBeUndefined()
})

test('an empty summary without strengths shows no Summary section', async () => {
  await renderApp(payload({ review: { summary: '  ', strengths: [] } }))
  expect(screen.queryByText('Summary')).toBeNull()
})

test('a summary alone, or a strength alone, shows the Summary section', async () => {
  await renderApp(payload({ review: { strengths: [] } }))
  expect(screen.getByRole('heading', { name: 'Change Map' })).toBeDefined()
  expect(screen.queryByRole('heading', { name: 'What looks good' })).toBeNull()
  cleanup()
  await renderApp(payload({ review: { summary: '', strengths: ['Names are clear.'] } }))
  expect(screen.getByText('Summary')).toBeDefined()
  expect(screen.getByText('Names are clear.')).toBeDefined()
})

test('while the review runs, the summary is written on one line, then lands closed with a ready chip', async () => {
  const events = fakeEvents()
  const writing = {
    ...payload({
      review: { status: 'reviewing', summary: '', strengths: [], findings: [] },
    }),
    reviewers: [{ name: 'sm-summary', running: true, steps: [] }],
  }
  const server = await renderApp(writing)
  expect(screen.getByText('the summary agent reads the change')).toBeDefined()
  expect(document.querySelector('details.tr-summary')).toBeNull()
  server.set({
    ...payload({ review: { status: 'reviewing', findings: [] } }),
    reviewers: [{ name: 'sm-summary', running: false, outcome: 'done', steps: [] }],
  })
  events.send('changed')
  await screen.findByText('Summary ready')
  const summary = document.querySelector<HTMLDetailsElement>('details.tr-summary')!
  expect(summary.open).toBe(false)
  expect(summary.className).toContain('tr-summary--landed')
  expect(summary.querySelector('.tr-summary-ready')?.textContent).toBe('ready')
  expect(screen.queryByText('the summary agent reads the change')).toBeNull()
  summary.open = true
  fireEvent(summary, new Event('toggle'))
  await waitFor(() => expect(summary.querySelector('.tr-summary-ready')).toBeNull())
  expect(screen.getByRole('heading', { name: 'What looks good' })).toBeDefined()
})

test('a review in progress keeps its summary closed whatever was remembered, until it ends', async () => {
  await renderApp(payload({ review: { status: 'reviewing', findings: [] } }))
  const summary = document.querySelector<HTMLDetailsElement>('details.tr-summary')!
  expect(summary.open).toBe(false)
  expect(summary.querySelector('.tr-summary-ready')).toBeNull()
  expect(summary.textContent).toContain('what the change does and where it moves')
})

test('a summary agent that ended without a summary leaves no Summary line', async () => {
  await renderApp({
    ...payload({
      review: { status: 'reviewing', summary: '', strengths: [], findings: [] },
    }),
    reviewers: [{ name: 'sm-summary', running: false, outcome: 'failed', steps: [] }],
  })
  expect(document.querySelector('.tr-summary')).toBeNull()
  expect(screen.queryByText('the summary agent reads the change')).toBeNull()
})

test('a changed event reloads the review; a run shows its steps', async () => {
  const events = fakeEvents()
  const server = await renderApp()
  server.set(
    payload({
      records: { 'f-02': record('working') },
      runs: {
        'f-02': [
          {
            at: 1,
            kind: 'start',
            label: 'Started',
            state: 'done',
            model: 'claude-opus-5-5',
          },
          { at: 2, kind: 'read', label: 'src/api/guard.ts', state: 'done' },
          { at: 3, kind: 'edit', label: 'src/api/guard.ts', state: 'running' },
        ],
      },
    }),
  )
  events.send('changed')
  await screen.findByText('Editing src/api/guard.ts')
  expect(screen.getByText('Started on opus')).toBeDefined()
  expect(
    screen.getByRole('img', { name: 'running' }).parentElement?.textContent,
  ).toContain('Editing src/api/guard.ts')
  expect(screen.getByRole('button', { name: 'Stop' })).toBeDefined()
})

test('Stop posts /api/stop', async () => {
  const server = await renderApp(payload({ records: { 'f-02': record('queued') } }))
  fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
  await waitFor(() =>
    expect(server.posts).toEqual([{ url: '/api/stop', body: { id: 'f-02' } }]),
  )
})

test('history is read from /api/runs/<id> on demand', async () => {
  const data = payload({
    records: {
      'f-02': record('fixed', {
        runs: [
          { id: 'r1', startedAt: 'a', endedAt: 'b', outcome: 'fixed', summary: 'Done.' },
        ],
      }),
    },
  })
  const server = fakeServer(data, {
    'f-02': [{ at: 1, kind: 'bash', label: 'pnpm test', state: 'done' }],
  })
  render(<App />)
  await screen.findByRole('heading', { name: TITLE })
  fireEvent.click(screen.getByRole('button', { name: 'Show history' }))
  await screen.findByText('Ran pnpm test')
  expect(server.fetch).toHaveBeenCalledWith('/api/runs/f-02', expect.anything())
})

test('the page says when the server is gone, disables actions and retries', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    const server = await renderApp()
    server.down()
    // The slow poll is what notices a silent death without a stream.
    await vi.advanceTimersByTimeAsync(30_000)
    await screen.findByRole('alert')
    expect(screen.getByRole('alert').textContent).toContain('stopped serving')
    expect(screen.queryByRole('button', { name: 'Fix now' })).toBeNull()
    server.up()
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(screen.getByRole('button', { name: 'Fix now' })).toBeDefined()
  } finally {
    vi.useRealTimers()
  }
})

test('a review in progress shows its indicator with the count so far; complete, it does not', async () => {
  await renderApp(payload({ review: { status: 'reviewing' } }))
  expect(
    screen.getByRole('status', { name: 'Review in progress' }).textContent,
  ).toContain('5 findings so far')
  cleanup()
  fakeServer(payload({ review: { status: 'complete' } }))
  render(<App />)
  await screen.findByRole('heading', { name: TITLE })
  expect(screen.queryByRole('status', { name: 'Review in progress' })).toBeNull()
})

test('a review opened before its findings shows an empty state, then the first one as it lands', async () => {
  const events = fakeEvents()
  const server = await renderApp(
    payload({ review: { status: 'reviewing', findings: [] } }),
  )
  expect(
    screen.getByText('The review is running: findings appear here as they land.'),
  ).toBeDefined()
  expect(screen.getByText('Waiting for the first finding…').className).toContain(
    'tr-empty',
  )
  expect(screen.queryAllByRole('option')).toHaveLength(0)
  expect(
    screen.getByRole('status', { name: 'Review in progress' }).textContent,
  ).toContain('0 findings so far')
  server.set(payload({ review: { status: 'reviewing', findings: [FINDINGS[0]!] } }))
  events.send('changed')
  await screen.findByRole('option')
  expect(screen.getByRole('article').textContent).toContain(
    'Null tenantId crashes the loop',
  )
  expect(
    screen.getByRole('status', { name: 'Review in progress' }).textContent,
  ).toContain('1 finding so far')
})

test('a finding landing keeps the open detail, its draft context and the selection', async () => {
  const events = fakeEvents()
  const two = [FINDINGS[0]!, FINDINGS[1]!]
  const server = await renderApp(
    payload({ review: { status: 'reviewing', findings: two } }),
  )
  fireEvent.click(screen.getByRole('button', { name: /Null tenantId crashes the loop/ }))
  fireEvent.click(
    screen.getByRole('checkbox', { name: 'Select Null tenantId crashes the loop' }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Add context for the fix' }))
  fireEvent.change(screen.getByLabelText('Context for the fix'), {
    target: { value: 'keep the early return' },
  })
  const three = [...two, FINDINGS[4]!]
  server.set(payload({ review: { status: 'reviewing', findings: three } }))
  events.send('changed')
  await screen.findByRole('button', { name: /Off-by-one in the page count/ })
  expect(screen.getAllByRole('option')).toHaveLength(3)
  expect(screen.getByRole('article').textContent).toContain(
    'Null tenantId crashes the loop',
  )
  expect(screen.getByLabelText('Context for the fix')).toHaveProperty(
    'value',
    'keep the early return',
  )
  expect(screen.getByText('1 of 3 findings selected')).toBeDefined()
  expect(
    screen.getByRole('status', { name: 'Review in progress' }).textContent,
  ).toContain('3 findings so far')
  // The batch counts follow: the one that landed is safe to auto-fix and to do.
  expect(screen.getByRole('button', { name: /^Safe to auto-fix/ }).textContent).toBe(
    'Safe to auto-fix 1',
  )
  server.set(payload({ review: { status: 'complete', findings: three } }))
  events.send('changed')
  await waitFor(() =>
    expect(screen.queryByRole('status', { name: 'Review in progress' })).toBeNull(),
  )
  expect(screen.getAllByRole('option')).toHaveLength(3)
})

test('a refusal from the server is shown', async () => {
  const server = await renderApp()
  server.fetch.mockImplementationOnce(async () =>
    Response.json({ applied: [], refused: [{ id: 'f-02', reason: 'already fixed' }] }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Fix now' }))
  expect((await screen.findByRole('status')).textContent).toContain(
    'f-02 (already fixed)',
  )
})

test('without a diff, the page falls back to the list and says why', async () => {
  await renderApp()
  expect(screen.getByRole('button', { name: 'Diff' })).toHaveProperty('disabled', true)
  expect(screen.getByRole('button', { name: 'List' }).getAttribute('aria-pressed')).toBe(
    'true',
  )
  expect(screen.getByText(/Diff unavailable:/).textContent).toContain(
    'is not a git repository',
  )
  expect(screen.queryByRole('region', { name: 'Diff' })).toBeNull()
  expect(screen.getAllByRole('option')).toHaveLength(5)
})

test('the diff is the main view: the files, the markers in the diff, the detail beside', async () => {
  await renderDiffApp()
  expect(screen.getByRole('button', { name: 'Diff' }).getAttribute('aria-pressed')).toBe(
    'true',
  )
  expect(screen.getByRole('list', { name: 'Files' }).querySelectorAll('li')).toHaveLength(
    8,
  )
  expect(
    screen.getByRole('region', { name: 'Diff' }).querySelectorAll('.tr-marker'),
  ).toHaveLength(5)
  expect(screen.queryByRole('option')).toBeNull()
  // The first finding of the diff opens; the detail keeps its own excerpt.
  const article = screen.getByRole('article')
  expect(article.textContent).toContain('Null tenantId crashes the loop')
  expect(article.querySelector('.tr-code')).not.toBeNull()
})

test('j/k walk the findings in the diff’s order, across files; a marker click opens', async () => {
  await renderDiffApp()
  for (let i = 0; i < 3; i++) fireEvent.keyDown(document, { key: 'j' })
  // The list would be on f-03 here: the diff shows Drawer.tsx before the untouched test file.
  expect(focusedMarker()).toBe('tr-marker-f-04')
  fireEvent.keyDown(document, { key: 'Enter' })
  expect(screen.getByRole('article').textContent).toContain('Use the design tokens')
  fireEvent.keyDown(document, { key: 'j' })
  expect(focusedMarker()).toBe('tr-marker-f-03')
  fireEvent.keyDown(document, { key: 'j' })
  expect(focusedMarker()).toBe('tr-marker-f-03')
  fireEvent.click(screen.getByRole('button', { name: /Off-by-one in the page count/ }))
  expect(screen.getByRole('article').textContent).toContain(
    'Off-by-one in the page count',
  )
  expect(document.querySelector('.tr-marker--open')?.id).toBe('tr-marker-f-05')
  expect(focusedMarker()).toBe('tr-marker-f-05')
  fireEvent.keyDown(document, { key: 'x' })
  expect(
    screen.getByRole('checkbox', { name: 'Select Off-by-one in the page count' }),
  ).toHaveProperty('checked', true)
})

test('the list view is a toggle for the visit; the settings say which view opens', async () => {
  const server = await renderDiffApp()
  fireEvent.click(screen.getByRole('button', { name: 'List' }))
  expect(
    screen.getAllByRole('option').map((o) => o.id.replace('tr-option-', '')),
  ).toEqual(ORDER)
  // The finding shown stays, though the list would open on f-02 first.
  expect(screen.getByRole('article').textContent).toContain(
    'Null tenantId crashes the loop',
  )
  expect(screen.queryByRole('region', { name: 'Diff' })).toBeNull()
  expect(server.settingsPut()).toBeUndefined()
  cleanup()
  server.answerSettings(settingsPayload({ view: 'list' }))
  render(<App />)
  await screen.findByRole('heading', { name: TITLE })
  await screen.findByRole('navigation', { name: 'Findings' })
  expect(screen.getAllByRole('option')).toHaveLength(5)
  fireEvent.click(screen.getByRole('button', { name: 'Diff' }))
  await screen.findByRole('region', { name: 'Diff' })
})

test('a finding added while the diff is open lands in it', async () => {
  const events = fakeEvents()
  const server = await renderDiffApp()
  expect(document.getElementById('tr-marker-f-06')).toBeNull()
  server.set(payload({ review: { findings: [...FINDINGS, STACKED] } }))
  events.send('changed')
  await waitFor(() => expect(document.getElementById('tr-marker-f-06')).not.toBeNull())
  const row = document.querySelector('#tr-file-1 .tr-row[data-line="21"]')
  const stack = [...(row?.parentElement?.querySelectorAll('.tr-marker') ?? [])]
  expect(stack.map((marker) => marker.id)).toEqual(['tr-marker-f-02', 'tr-marker-f-06'])
})

test('a diff that failed is asked again: every few seconds, and once the server is back', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    const server = fakeServer(payload(), {}, { status: 500, error: 'internal error' })
    render(<App />)
    await screen.findByText(/Diff unavailable: internal error/)
    expect(screen.getByText(/Retrying…/)).toBeDefined()
    expect(screen.queryByRole('button', { name: 'retry' })).toBeNull()
    server.down()
    await vi.advanceTimersByTimeAsync(30_000)
    await screen.findByRole('alert')
    server.answerDiff(diffPayload())
    server.up()
    await vi.advanceTimersByTimeAsync(RETRY_MS)
    await screen.findByRole('list', { name: 'Files' })
    expect(screen.getByRole('button', { name: 'Diff' })).toHaveProperty('disabled', false)
  } finally {
    vi.useRealTimers()
  }
})

test('a refused diff waits for retry, then shows', async () => {
  const server = await renderApp()
  expect(screen.queryByText(/Retrying…/)).toBeNull()
  server.answerDiff(diffPayload())
  fireEvent.click(screen.getByRole('button', { name: 'retry' }))
  await screen.findByRole('list', { name: 'Files' })
  expect(screen.getByRole('region', { name: 'Diff' })).toBeDefined()
})

test('the diff view of a review opened before its findings waits, then shows the first', async () => {
  const events = fakeEvents()
  const server = await renderDiffApp(
    payload({ review: { status: 'reviewing', findings: [] } }),
  )
  expect(
    screen.getByText('The review is running: findings appear here as they land.'),
  ).toBeDefined()
  expect(screen.getByText('Waiting for the first finding…')).toBeDefined()
  expect(screen.queryByText('Loading the diff…')).toBeNull()
  server.set(payload({ review: { status: 'reviewing', findings: [FINDINGS[0]!] } }))
  events.send('changed')
  await waitFor(() => expect(document.getElementById('tr-marker-f-01')).not.toBeNull())
  expect(screen.getByRole('article').textContent).toContain(
    'Null tenantId crashes the loop',
  )
})

test('switching from the list to the diff keeps the open finding and its draft', async () => {
  await renderDiffApp()
  fireEvent.click(screen.getByRole('button', { name: 'List' }))
  fireEvent.click(screen.getByRole('button', { name: /Off-by-one in the page count/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Add context for the fix' }))
  fireEvent.change(screen.getByLabelText('Context for the fix'), {
    target: { value: 'use Math.ceil' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Diff' }))
  await screen.findByRole('region', { name: 'Diff' })
  expect(screen.getByRole('article').textContent).toContain(
    'Off-by-one in the page count',
  )
  expect(screen.getByLabelText('Context for the fix')).toHaveProperty(
    'value',
    'use Math.ceil',
  )
})

test('the file list follows the file the diff is scrolled to; a file or the cursor scrolls the diff', async () => {
  let scrolled = 0
  // happy-dom lays nothing out: the pane sits at 100, its files 500 px apart.
  const rects = vi
    .spyOn(Element.prototype, 'getBoundingClientRect')
    .mockImplementation(function (this: Element) {
      const file = /^tr-file-(\d+)$/.exec(this.id)?.[1]
      if (this.classList.contains('tr-diff-pane')) return new DOMRect(0, 100, 800, 600)
      if (file !== undefined)
        return new DOMRect(0, 100 + Number(file) * 500 - scrolled, 800, 500)
      return new DOMRect()
    })
  const scrolls = vi.spyOn(Element.prototype, 'scrollIntoView')
  try {
    await renderDiffApp()
    await waitFor(() => expect(reading()).toEqual(['src/people/usePeople.ts']))
    scrolled = 600
    fireEvent.scroll(screen.getByRole('region', { name: 'Diff' }))
    await waitFor(() => expect(reading()).toEqual(['src/api/guard.ts']))
    scrolled = 1600
    fireEvent.scroll(screen.getByRole('region', { name: 'Diff' }))
    await waitFor(() => expect(reading()).toEqual(['src/people/Drawer.tsx']))
    scrolls.mockClear()
    fireEvent.click(screen.getByRole('button', { name: /pager\.ts/ }))
    expect(scrolledTo(scrolls)).toEqual(['tr-file-2'])
    scrolls.mockClear()
    fireEvent.keyDown(document, { key: 'j' })
    expect(scrolledTo(scrolls)).toContain('tr-marker-f-02')
  } finally {
    rects.mockRestore()
    scrolls.mockRestore()
  }
})

test('a review that ended shows no agent at work, and says its unverified findings stay so', async () => {
  const [first] = FINDINGS
  await renderApp({
    ...payload({ review: { status: 'complete', verify: true, findings: [first!] } }),
    reviewers: [{ name: 'rv-bugs', running: true, steps: [] }],
  })
  const agents = screen.getByRole('region', { name: 'Review agents' })
  expect(within(agents).queryByLabelText('running')).toBeNull()
  expect(agents.textContent).toContain('Review done')
  expect(agents.textContent).toContain('1 lens · 1 finding, 0 verified')
  expect(screen.getByText(/the review ended before a verifier confirmed it/)).toBeTruthy()
})

test('a review done folds its agents into one line, unfolded on demand with each outcome', async () => {
  await renderApp({
    ...payload({
      review: {
        status: 'complete',
        verify: true,
        findings: [{ ...FINDINGS[0]!, id: 'bugs-1', verified: true }],
      },
    }),
    reviewers: [
      {
        name: 'rv-bugs',
        running: false,
        outcome: 'done',
        steps: [
          { at: 1, kind: 'bash', label: 'Show the diff', state: 'done' },
          { at: 2, kind: 'tool', label: 'SubagentHandback', state: 'done' },
          {
            at: 3,
            kind: 'note',
            label: 'I added 1 finding. **bugs-1:** the cart total skips the discount.',
            state: 'done',
          },
          { at: 4, kind: 'end', label: 'Ended', state: 'done' },
        ],
      },
      {
        name: 'rv-conventions',
        running: false,
        outcome: 'failed',
        steps: [
          { at: 3, kind: 'read', label: 'AGENTS.md', state: 'failed' },
          { at: 4, kind: 'end', label: 'Stopped', state: 'failed' },
        ],
      },
    ],
  })
  const agents = screen.getByRole('region', { name: 'Review agents' })
  expect(agents.textContent).toContain('2 lenses · 1 finding, 1 verified')
  expect(agents.textContent).toContain('conventions stopped: that lens is not covered')
  expect(agents.textContent).not.toContain('SubagentHandback')
  expect(
    within(agents).queryByRole('list', { name: 'What each lens checked' }),
  ).toBeNull()
  fireEvent.click(within(agents).getByRole('button', { name: 'What each lens checked' }))
  const lenses = within(agents).getByRole('list', { name: 'What each lens checked' })
  const bugs = within(lenses).getByRole('button', { name: /^done bugs 1 finding/ })
  expect(bugs.textContent).toContain('bugs-1: the cart total skips the discount.')
  expect(bugs.textContent).toContain('1 command')
  expect(lenses.textContent).toContain('stopped: Reading AGENTS.md failed')
  expect(lenses.textContent).not.toContain('SubagentHandback')
  fireEvent.click(bugs)
  expect(bugs.getAttribute('aria-expanded')).toBe('true')
  expect(lenses.textContent).toContain('Its report')
  expect(lenses.textContent).toContain('Ran Show the diff')
  const finding = within(lenses).getByRole('button', { name: FINDINGS[0]!.title })
  expect(lenses.textContent).toContain('verified')
  fireEvent.click(finding)
  await waitFor(() =>
    expect(
      screen.getByRole('heading', { level: 2, name: FINDINGS[0]!.title }),
    ).toBeTruthy(),
  )
})

test('a verified review dims the findings no verifier confirmed, and shows its agents', async () => {
  const [first, second] = FINDINGS
  await renderApp({
    ...payload({
      review: {
        status: 'reviewing',
        verify: true,
        findings: [{ ...first!, verified: true }, second!],
      },
    }),
    reviewers: [
      {
        name: 'rv-bugs',
        running: true,
        steps: [{ at: 1, kind: 'read', label: 'src/cart.js', state: 'running' }],
      },
      {
        name: 'vf-f-01',
        running: false,
        outcome: 'done',
        steps: [{ at: 2, kind: 'end', label: 'Ended', state: 'done' }],
      },
    ],
  })
  const options = screen.getAllByRole('option')
  const dimmed = options.filter((option) => option.className.includes('tr-unverified'))
  expect(dimmed.map((option) => option.id)).toEqual([`tr-option-${second!.id}`])
  const agents = screen.getByRole('region', { name: 'Review agents' })
  expect(agents.textContent).toContain('Reviewing the change')
  expect(agents.textContent).toContain('1 of 2 agents done')
  const lenses = within(agents).getByRole('list', { name: 'Reviewers, one per lens' })
  expect(within(lenses).getByText('bugs')).toBeTruthy()
  expect(within(lenses).getByLabelText('running')).toBeTruthy()
  const now = within(agents).getByRole('list', { name: 'Agents at work' })
  expect(now.textContent).toBe('bugsReading src/cart.js')
  const verifying = within(agents).getByRole('list', { name: 'Verifiers, by lens' })
  expect(verifying.textContent).toContain('1/1')
  expect(agents.textContent).not.toContain('Ended')
})

const PROCESS = { file: '/home/me/.claude/skills/team/SKILL.md' }

test("a process review shows its stages, each one's agents, and Tranchant's own beside them", async () => {
  await renderApp({
    ...payload({
      review: { status: 'reviewing', verify: true, process: PROCESS, findings: [] },
    }),
    reviewers: [
      { name: 'sm-summary', running: false, outcome: 'done', steps: [] },
      {
        name: 'pr-process',
        running: true,
        steps: [{ at: 1, kind: 'note', label: 'Waiting', state: 'running' }],
      },
      { name: 'px-1', running: false, outcome: 'done', steps: [] },
      {
        name: 'px-2',
        running: true,
        steps: [{ at: 2, kind: 'read', label: 'src/cart.js', state: 'running' }],
      },
    ],
    process: {
      stages: [
        { name: 'Plan', state: 'done', startedAt: 0, endedAt: 52_000 },
        { name: 'Wave', state: 'running', startedAt: 52_000 },
      ],
      children: [
        {
          name: 'px-1',
          agent: 'a1',
          parent: 'r',
          stage: 'Wave',
          description: 'scenario 1',
        },
        {
          name: 'px-2',
          agent: 'a2',
          parent: 'r',
          stage: 'Wave',
          description: 'scenario 2',
        },
      ],
    },
  })
  const agents = screen.getByRole('region', { name: 'Review agents' })
  expect(agents.textContent).toContain('Reviewing the change · Wave')
  const stages = within(agents).getByRole('list', {
    name: 'Stages of the process',
  })
  const [plan, wave] = within(stages).getAllByRole('listitem')
  expect(plan!.textContent).toBe('Plan52s')
  expect(wave!.getAttribute('aria-current')).toBe('step')
  expect(wave!.textContent).toBe('Wave1 of 2 agents ended')
  const own = within(agents).getByRole('list', { name: 'Agents of the stage Wave' })
  expect(own.textContent).toBe('scenario 1scenario 2')
  const tranchant = within(agents).getByRole('list', {
    name: "Tranchant's own agents, beside the process",
  })
  expect(tranchant.textContent).toBe('summary')
  const now = within(agents).getByRole('list', { name: 'Agents at work' })
  expect(now.textContent).toBe('processWaitingscenario 2Reading src/cart.js')
  expect(within(agents).queryByRole('status')).toBeNull()
})

test('a process review shows its planned stages from the start, numbered by the plan, run again and skipped', async () => {
  const plan = [
    { name: 'Plan', shown: '1. Plan the scenarios' },
    { name: 'Wave', shown: 'Review wave' },
    { name: 'Seams' },
  ]
  await renderApp({
    ...payload({
      review: {
        status: 'reviewing',
        process: { ...PROCESS, steps: plan },
        findings: [],
      },
    }),
    reviewers: [{ name: 'pr-process', running: true, steps: [] }],
    process: { stages: [], children: [] },
  })
  const agents = screen.getByRole('region', { name: 'Review agents' })
  expect(within(agents).queryByRole('status')).toBeNull()
  const stages = within(agents).getByRole('list', { name: 'Stages of the process' })
  expect(
    within(stages)
      .getAllByRole('listitem')
      .map((one) => one.textContent),
  ).toEqual([
    '1.Plan the scenariosnot started',
    '2.Review wavenot started',
    '3.Seamsnot started',
  ])
  cleanup()
  await renderApp({
    ...payload({
      review: { status: 'complete', process: { ...PROCESS, steps: plan } },
    }),
    reviewers: [{ name: 'pr-process', running: false, outcome: 'done', steps: [] }],
    process: {
      stages: [
        { name: 'Plan', state: 'done', startedAt: 0, endedAt: 1000 },
        { name: 'Wave', state: 'done', startedAt: 3000, endedAt: 5000, runs: 2 },
        { name: 'Extra pass', state: 'done', startedAt: 5000, endedAt: 6000 },
      ],
      children: [],
    },
  })
  const done = within(screen.getByRole('region', { name: 'Review agents' })).getByRole(
    'list',
    { name: 'Stages of the process' },
  )
  const items = within(done).getAllByRole('listitem')
  expect(items.map((one) => one.textContent)).toEqual([
    '1.Plan the scenarios1s',
    '2.Review wave×22s',
    'Extra passnot in the plan · 1s',
    '3.Seamsskipped',
  ])
  expect(items[1]!.getAttribute('title')).toBe('2. Review wave: 2s (run 2 times)')
  expect(items[3]!.className).toContain('tr-ps-stage--skipped')
})

test('a process review that names no stage still shows its agents, and says so', async () => {
  await renderApp({
    ...payload({ review: { status: 'reviewing', process: PROCESS, findings: [] } }),
    reviewers: [
      { name: 'pr-process', running: true, steps: [] },
      { name: 'px-1', running: true, steps: [] },
    ],
    process: {
      stages: [],
      children: [
        { name: 'px-1', agent: 'a1', parent: 'r', description: 'code-reviewer' },
      ],
    },
  })
  const agents = screen.getByRole('region', { name: 'Review agents' })
  expect(within(agents).getByRole('status').textContent).toBe(
    'The process has reported no stage yet: its agents still show as they start, and its findings land as it adds them.',
  )
  expect(within(agents).queryByRole('list', { name: 'Stages of the process' })).toBeNull()
  expect(
    within(agents).getByRole('list', { name: 'The agents the process started' })
      .textContent,
  ).toBe('code-reviewer')
})

/** A process review's agents: its runner, ended, and two of its agents in stage Wave, one of them cut. */
const processAgents = [
  { name: 'pr-process', running: false, outcome: 'failed' as const, steps: [] },
  { name: 'px-1', running: false, outcome: 'done' as const, steps: [] },
  { name: 'px-2', running: false, outcome: 'failed' as const, steps: [] },
]
const processRun = {
  stages: [
    { name: 'Plan', state: 'done' as const, startedAt: 0, endedAt: 52_000 },
    { name: 'Wave', state: 'running' as const, startedAt: 52_000 },
  ],
  children: [
    { name: 'px-1', agent: 'a1', parent: 'r', stage: 'Wave', description: 'scenario 1' },
    { name: 'px-2', agent: 'a2', parent: 'r', stage: 'Wave' },
  ],
  reports: [] as ProcessReport[],
}

test('a stopped process review shows the stage it cut, and counts its agents, not lenses', async () => {
  await renderApp({
    ...payload({
      review: {
        status: 'reviewing',
        stopped: { at: '2026-11-30T10:00:00Z' },
        lenses: [],
        process: PROCESS,
        findings: [],
      },
    }),
    reviewers: processAgents,
    process: processRun,
  })
  const agents = screen.getByRole('region', { name: 'Review agents' })
  expect(agents.textContent).toContain('3 of 3 agents done')
  expect(agents.textContent).not.toContain('lens')
  const stages = within(agents).getByRole('list', {
    name: 'Stages of the process',
  })
  const wave = within(stages).getAllByRole('listitem')[1]!
  expect(wave.getAttribute('aria-current')).toBeNull()
  expect(within(wave).getByLabelText('stopped')).toBeTruthy()
  expect(wave.textContent).toBe('Wave2 of 2 agents ended · stopped before it ended')
  const own = within(agents).getByRole('list', { name: 'Agents of the stage Wave' })
  expect(within(own).getByText('px-2').closest('li')?.getAttribute('title')).toBe(
    'The agent stopped before it finished',
  )
})

test('a process review once done keeps its stages and agents, and offers no lens report', async () => {
  await renderApp({
    ...payload({ review: { status: 'complete', process: PROCESS, findings: [] } }),
    reviewers: processAgents,
    process: processRun,
  })
  const agents = screen.getByRole('region', { name: 'Review agents' })
  expect(agents.textContent).toContain('the process · 2 stages · 0 findings')
  expect(
    within(agents).getByRole('list', { name: 'Agents of the stage Wave' }),
  ).toBeTruthy()
  expect(
    within(
      within(agents).getByRole('list', { name: 'Stages of the process' }),
    ).getAllByRole('listitem')[1]!.textContent,
  ).toBe('Wave2 of 2 agents ended · never ended')
  expect(
    within(agents).queryByRole('button', { name: 'What each lens checked' }),
  ).toBeNull()
})

test('a process review links its reports, and #reports shows them in place of the review', async () => {
  const report = {
    slug: 'plan-5-scenarios',
    title: 'Plan · 5 scenarios',
    columns: ['Scenario', 'Status'],
    statuses: { Clear: 'ok' as const },
    rows: [{ cells: ['Two tabs', 'Clear'], status: 'Clear' }],
  }
  await renderApp({
    ...payload({ review: { status: 'complete', process: PROCESS, findings: [] } }),
    reviewers: processAgents,
    process: { ...processRun, reports: [report] },
  })
  const links = screen.getByRole('navigation', { name: 'Reports of the process' })
  const link = within(links).getByRole('link', { name: 'Plan · 5 scenarios' })
  expect(link.getAttribute('href')).toBe('#reports/plan-5-scenarios')
  location.hash = '#reports/plan-5-scenarios'
  window.dispatchEvent(new Event('hashchange'))
  try {
    const shown = await screen.findByRole('region', { name: 'Plan · 5 scenarios' })
    expect(within(shown).getByText('Clear').className).toBe('tr-ps-ans tr-ps-ans--ok')
    expect(screen.queryByRole('region', { name: 'Review agents' })).toBeNull()
    expect(screen.getByRole('heading', { name: TITLE })).toBeTruthy()
  } finally {
    location.hash = ''
    window.dispatchEvent(new Event('hashchange'))
  }
  expect(await screen.findByRole('region', { name: 'Review agents' })).toBeTruthy()
})

test('a process review with no report links none, and findings that name no origin have no filter', async () => {
  await renderApp({
    ...payload({ review: { status: 'complete', process: PROCESS } }),
    reviewers: processAgents,
    process: processRun,
  })
  expect(screen.queryByRole('navigation', { name: 'Reports of the process' })).toBeNull()
  expect(screen.queryByLabelText('Origin')).toBeNull()
})

test('#reports on a review that ran no process shows the review; an older server tells no report', async () => {
  location.hash = '#reports'
  try {
    await renderApp()
    expect(screen.queryByRole('heading', { name: 'Reports' })).toBeNull()
    cleanup()
    const { reports: _reports, ...older } = processRun
    fakeServer({
      ...payload({ review: { status: 'complete', process: PROCESS, findings: [] } }),
      reviewers: processAgents,
      process: older,
    })
    render(<App />)
    await screen.findByRole('heading', { name: 'Reports' })
    expect(screen.getByText('The process has published no report.')).toBeTruthy()
  } finally {
    location.hash = ''
  }
})

test('the Reports page says the reports Tranchant could not read, and no other problem', async () => {
  location.hash = '#reports'
  try {
    fakeServer({
      ...payload({ review: { status: 'complete', process: PROCESS, findings: [] } }),
      reviewers: processAgents,
      process: {
        ...processRun,
        problems: ['stages: stages.json is not JSON', 'reports: broken.json is not JSON'],
      },
    })
    render(<App />)
    await screen.findByRole('heading', { name: 'Reports' })
    expect(screen.getByRole('status').textContent).toBe(
      'Tranchant could not read the process’s reports: broken.json is not JSON.',
    )
    expect(screen.queryByText('The process has published no report.')).toBeNull()
  } finally {
    location.hash = ''
  }
})

/** A finding's row of the list, not an `<option>` of the filter. */
const rows = () =>
  screen
    .getAllByRole('option')
    .filter((element) => element.tagName === 'LI')
    .map((row) => row.id.replace('tr-option-', ''))

/** Picks the filter's option that starts with `label`. */
function pickOrigin(label: string) {
  const filter = screen.getByLabelText<HTMLSelectElement>('Origin')
  const option = [...filter.options].find((one) => one.textContent.startsWith(label))
  fireEvent.change(filter, { target: { value: option!.value } })
}

/** A process review of three findings: two steps raised one each, a lens of Tranchant's the third. */
function originsPayload() {
  const [first, second, third] = FINDINGS
  return {
    ...payload({
      review: {
        status: 'complete',
        process: PROCESS,
        findings: [
          { ...first!, lens: 'process', origin: 'Wave · scenario 1' },
          { ...second!, lens: 'process', origin: 'Seams · seams' },
          { ...third!, id: 'bugs-1', lens: 'bugs' },
        ],
      },
    }),
    reviewers: [
      ...processAgents,
      { name: 'rv-bugs', running: false, outcome: 'done' as const, steps: [] },
    ],
    process: processRun,
  }
}

test('the origin filter narrows the findings to those one step raised, and drops the selection', async () => {
  const [first, second] = FINDINGS
  await renderApp(originsPayload())
  const filter = screen.getByLabelText<HTMLSelectElement>('Origin')
  expect([...filter.options].map((one) => one.textContent)).toEqual([
    'All origins (3)',
    'Wave · scenario 1 (1)',
    'Seams · seams (1)',
    'Not from the process (1)',
  ])
  expect(rows()).toHaveLength(3)
  const check = () =>
    screen.getByRole<HTMLInputElement>('checkbox', { name: `Select ${first!.title}` })
  fireEvent.click(check())
  expect(check().checked).toBe(true)
  pickOrigin('Seams · seams')
  expect(rows()).toEqual([second!.id])
  expect(screen.getByRole('heading', { level: 2, name: second!.title })).toBeTruthy()
  pickOrigin('Not from the process')
  expect(rows()).toEqual(['bugs-1'])
  pickOrigin('All origins')
  expect(rows()).toHaveLength(3)
  expect(check().checked).toBe(false)
})

/** The findings the diff marks, by marker id. */
const markers = () =>
  [...screen.getByRole('region', { name: 'Diff' }).querySelectorAll('.tr-marker')].map(
    (marker) => marker.id,
  )

test('the origin filter narrows the diff and its files too', async () => {
  const [first] = FINDINGS
  const data = originsPayload()
  fakeServer(data, {}, diffPayload())
  render(<App />)
  await screen.findByRole('list', { name: 'Files' })
  expect(markers()).toHaveLength(3)
  pickOrigin('Wave · scenario 1')
  expect(markers()).toEqual([`tr-marker-${first!.id}`])
})

test('a picked origin no finding names any more is no pick', async () => {
  const [first] = FINDINGS
  const events = fakeEvents()
  const data = originsPayload()
  const server = await renderApp(data)
  pickOrigin('Seams · seams')
  expect(rows()).toHaveLength(1)
  server.set({
    ...data,
    review: {
      ...data.review,
      findings: data.review.findings.filter((one) => one.origin !== 'Seams · seams'),
    },
  })
  events.send('changed')
  await waitFor(() => expect(rows().toSorted()).toEqual([first!.id, 'bugs-1'].toSorted()))
  expect(screen.getByLabelText<HTMLSelectElement>('Origin').value).toBe('all')
})

test('opening a finding the origin filter hides, from its lens, lifts the filter', async () => {
  const [, , third] = FINDINGS
  await renderApp(originsPayload())
  pickOrigin('Wave · scenario 1')
  expect(rows()).toHaveLength(1)
  const agents = screen.getByRole('region', { name: 'Review agents' })
  fireEvent.click(within(agents).getByRole('button', { name: 'What each lens checked' }))
  fireEvent.click(within(agents).getByRole('button', { name: /^done bugs/ }))
  fireEvent.click(within(agents).getByRole('button', { name: third!.title }))
  expect(screen.getByLabelText<HTMLSelectElement>('Origin').value).toBe('all')
  expect(rows()).toHaveLength(3)
  expect(screen.getByRole('heading', { level: 2, name: third!.title })).toBeTruthy()
})

test("a process's stages that cannot be read are said, not taken for none", async () => {
  await renderApp({
    ...payload({ review: { status: 'reviewing', process: PROCESS, findings: [] } }),
    reviewers: [{ name: 'pr-process', running: true, steps: [] }],
    process: {
      stages: [],
      children: [],
      problems: ['stages: process/stages.json is not JSON: mend or remove it'],
    },
  })
  const agents = screen.getByRole('region', { name: 'Review agents' })
  expect(within(agents).getByRole('status').textContent).toBe(
    "Tranchant could not read the process's stages: process/stages.json is not JSON: mend or remove it. What it could read shows below.",
  )
  expect(agents.textContent).toContain(
    'None yet: they show here as the process starts them.',
  )
})

test('a process review says nothing of its stages before its runner starts', async () => {
  await renderApp({
    ...payload({ review: { status: 'reviewing', process: PROCESS, findings: [] } }),
    reviewers: [{ name: 'sm-summary', running: true, steps: [] }],
    process: { stages: [], children: [] },
  })
  const agents = screen.getByRole('region', { name: 'Review agents' })
  expect(within(agents).queryByRole('status')).toBeNull()
  expect(agents.textContent).not.toContain('None yet')
})

const stoppedAgent = (name: string) => ({
  name,
  running: false,
  outcome: 'failed' as const,
  steps: [{ at: 2, kind: 'end', label: 'Stopped', state: 'failed' as const }],
})

test('a lens that stopped while the review runs says it is not covered', async () => {
  await renderApp({
    ...payload({ review: { status: 'reviewing', verify: true, findings: [] } }),
    reviewers: [
      { name: 'rv-bugs', running: true, steps: [] },
      stoppedAgent('rv-conventions'),
    ],
  })
  const lenses = screen.getByRole('list', { name: 'Reviewers, one per lens' })
  const chip = within(lenses).getByText('conventions').closest('li')!
  expect(chip.title).toBe('The agent stopped before it finished: its lens is not covered')
  expect(within(chip).getByLabelText('stopped')).toBeTruthy()
  expect(chip.querySelector('.tr-lens-count')).toBeNull()
})

test('a review done names its stopped lenses together, and no verified count unless verified', async () => {
  await renderApp({
    ...payload({ review: { status: 'complete', verify: false, findings: [] } }),
    reviewers: [stoppedAgent('rv-conventions'), stoppedAgent('rv-tests')],
  })
  const agents = screen.getByRole('region', { name: 'Review agents' })
  expect(agents.textContent).toContain(
    'conventions, tests stopped: those lenses are not covered',
  )
  expect(agents.textContent).toContain('2 lenses · 0 findings')
  expect(agents.textContent).not.toContain('verified')
})

const LENS_RECORDS = ['bugs', 'tests', 'docs'].map((name) => ({
  name,
  source: `tranchant:${name}`,
  hash: 'a'.repeat(64),
}))

const interruptedAgent = (name: string) => ({
  name,
  running: false,
  outcome: 'interrupted' as const,
  steps: [{ at: 2, kind: 'end', label: 'Interrupted', state: 'failed' as const }],
})

test('a review running offers Pause and Stop the review, confirmed inline with three ways out', async () => {
  const server = await renderApp({
    ...payload({
      review: { status: 'reviewing', verify: true, lenses: LENS_RECORDS, findings: [] },
    }),
    reviewers: [
      { name: 'rv-bugs', running: true, steps: [] },
      { name: 'rv-tests', running: false, outcome: 'done', steps: [] },
    ],
  })
  const agents = screen.getByRole('region', { name: 'Review agents' })
  // The lens not started yet shows, queued.
  const lenses = within(agents).getByRole('list', { name: 'Reviewers, one per lens' })
  expect(within(lenses).getByText('docs').closest('li')?.className).toContain(
    'tr-lens--queued',
  )
  fireEvent.click(within(agents).getByRole('button', { name: 'Pause' }))
  await waitFor(() =>
    expect(server.posts).toContainEqual({
      url: '/api/review/pause',
      body: { now: false },
    }),
  )
  fireEvent.click(within(agents).getByRole('button', { name: 'Stop the review' }))
  const confirm = within(agents).getByRole('alertdialog', { name: 'Stop the review?' })
  expect(confirm.textContent).toContain(
    'bugs end now, before they finish; docs never start.',
  )
  expect(within(agents).queryByRole('button', { name: 'Pause' })).toBeNull()
  fireEvent.click(within(confirm).getByRole('button', { name: 'Keep it running' }))
  expect(within(agents).queryByRole('alertdialog')).toBeNull()
  // Stop the review keeps the findings: no reset asked.
  fireEvent.click(within(agents).getByRole('button', { name: 'Stop the review' }))
  fireEvent.click(
    within(within(agents).getByRole('alertdialog')).getByRole('button', {
      name: 'Stop the review',
    }),
  )
  await waitFor(() =>
    expect(server.posts).toContainEqual({
      url: '/api/review/halt',
      body: { reset: false },
    }),
  )
  fireEvent.click(within(agents).getByRole('button', { name: 'Stop the review' }))
  fireEvent.click(within(agents).getByRole('button', { name: 'Stop and reset' }))
  await waitFor(() =>
    expect(server.posts).toContainEqual({
      url: '/api/review/halt',
      body: { reset: true },
    }),
  )
})

test('a review pausing offers Pause now; paused, Resume, the lenses left marked', async () => {
  const server = await renderApp({
    ...payload({
      review: {
        status: 'reviewing',
        verify: true,
        lenses: LENS_RECORDS,
        paused: { at: '2026-11-20T10:00:00Z' },
        findings: [],
      },
    }),
    reviewers: [{ name: 'rv-bugs', running: true, steps: [] }],
  })
  let agents = screen.getByRole('region', { name: 'Review agents' })
  expect(agents.textContent).toContain('Pausing')
  expect(agents.textContent).toContain('bugs finishes its work; nothing new starts')
  // Changed their mind while it pauses: Resume is there too.
  fireEvent.click(within(agents).getByRole('button', { name: 'Resume' }))
  await waitFor(() =>
    expect(server.posts).toContainEqual({ url: '/api/review/resume', body: {} }),
  )
  fireEvent.click(within(agents).getByRole('button', { name: 'Pause now' }))
  await waitFor(() =>
    expect(server.posts).toContainEqual({
      url: '/api/review/pause',
      body: { now: true },
    }),
  )

  cleanup()
  const paused = await renderApp({
    ...payload({
      review: {
        status: 'reviewing',
        verify: true,
        lenses: LENS_RECORDS,
        paused: { at: '2026-11-20T10:00:00Z', now: true },
        findings: [],
      },
    }),
    reviewers: [interruptedAgent('rv-bugs')],
  })
  agents = screen.getByRole('region', { name: 'Review agents' })
  expect(agents.textContent).toContain('Review paused')
  expect(agents.textContent).toContain('bugs was interrupted, and runs again on Resume')
  const lenses = within(agents).getByRole('list', { name: 'Reviewers, one per lens' })
  expect(within(lenses).getByText('tests').closest('li')?.textContent).toContain('paused')
  fireEvent.click(within(agents).getByRole('button', { name: 'Stop the review' }))
  expect(within(agents).getByRole('button', { name: 'Keep it paused' })).toBeTruthy()
  fireEvent.click(within(agents).getByRole('button', { name: 'Keep it paused' }))
  fireEvent.click(within(agents).getByRole('button', { name: 'Resume' }))
  await waitFor(() =>
    expect(paused.posts).toContainEqual({ url: '/api/review/resume', body: {} }),
  )
})

test('a review stopped keeps its findings, marks the rest not covered, and offers only Reset', async () => {
  const server = await renderApp({
    ...payload({
      review: {
        status: 'complete',
        verify: true,
        lenses: LENS_RECORDS,
        stopped: { at: '2026-11-20T10:00:00Z' },
        findings: [FINDINGS[0]!],
      },
    }),
    reviewers: [
      { name: 'rv-bugs', running: false, outcome: 'done', steps: [] },
      stoppedAgent('rv-tests'),
    ],
  })
  const header = document.querySelector<HTMLElement>('.tr-header')!
  expect(header.textContent).toContain('review stopped · 1 finding')
  const agents = screen.getByRole('region', { name: 'Review agents' })
  expect(agents.textContent).toContain('Review stopped')
  expect(agents.textContent).toContain('1 of 3 lenses covered')
  const lenses = within(agents).getByRole('list', { name: 'Reviewers, one per lens' })
  expect(within(lenses).getByText('docs').closest('li')?.textContent).toContain(
    'not covered',
  )
  expect(within(lenses).getByText('tests').closest('li')?.className).toContain(
    'tr-lens--failed',
  )
  expect(within(agents).queryByRole('button', { name: 'Pause' })).toBeNull()
  expect(within(agents).queryByRole('button', { name: 'Stop the review' })).toBeNull()
  expect(
    screen.getByRole('option', { name: new RegExp(FINDINGS[0]!.title) }),
  ).toBeTruthy()
  fireEvent.click(within(agents).getByRole('button', { name: 'Reset the review' }))
  await waitFor(() =>
    expect(server.posts).toContainEqual({ url: '/api/review/reset', body: {} }),
  )
})

test('Reset waits for a fix under way on a stopped review, and says which', async () => {
  await renderApp({
    ...payload({
      review: {
        status: 'complete',
        verify: true,
        lenses: LENS_RECORDS,
        stopped: { at: '2026-11-20T10:00:00Z' },
        findings: [FINDINGS[0]!],
      },
      records: { [FINDINGS[0]!.id]: record('working') },
    }),
    reviewers: [{ name: 'rv-bugs', running: false, outcome: 'done', steps: [] }],
  })
  const agents = screen.getByRole('region', { name: 'Review agents' })
  const reset = within(agents).getByRole<HTMLButtonElement>('button', {
    name: 'Reset the review',
  })
  expect(reset.disabled).toBe(true)
  expect(agents.textContent).toContain(
    `Reset is refused until it ends: ${FINDINGS[0]!.id}: a fix, a post, an issue or an answer under way.`,
  )
})

test('Stop and reset waits for a question awaiting its answer, Stop the review does not', async () => {
  await renderApp({
    ...payload({
      review: {
        status: 'reviewing',
        verify: true,
        lenses: LENS_RECORDS,
        findings: [FINDINGS[0]!],
      },
    }),
    discussions: {
      [FINDINGS[0]!.id]: { messages: [{ by: 'reviewer', text: 'Why?', at: 'x' }] },
    },
    reviewers: [{ name: 'rv-bugs', running: true, steps: [] }],
  })
  const agents = screen.getByRole('region', { name: 'Review agents' })
  fireEvent.click(within(agents).getByRole('button', { name: 'Stop the review' }))
  const confirm = within(agents).getByRole('alertdialog', { name: 'Stop the review?' })
  expect(
    within(confirm).getByRole<HTMLButtonElement>('button', { name: 'Stop and reset' })
      .disabled,
  ).toBe(true)
  expect(
    within(confirm).getByRole<HTMLButtonElement>('button', { name: 'Stop the review' })
      .disabled,
  ).toBe(false)
  expect(confirm.textContent).toContain(
    `Stop and reset is refused until it ends: ${FINDINGS[0]!.id}: a fix, a post, an issue or an answer under way.`,
  )
})

test('a review agent the hooks could not stop shows running on a stopped review, and Reset waits for it', async () => {
  await renderApp({
    ...payload({
      review: {
        status: 'complete',
        verify: true,
        lenses: LENS_RECORDS,
        stopped: { at: '2026-11-20T10:00:00Z' },
        findings: [FINDINGS[0]!],
      },
      records: { [FINDINGS[0]!.id]: record('working') },
    }),
    reviewers: [
      { name: 'rv-bugs', running: true, stuck: true, steps: [] },
      // A discussing agent belongs to its finding: it holds no reset up.
      { name: 'ds-f-09', running: true, stuck: true, steps: [] },
    ],
  })
  const agents = screen.getByRole('region', { name: 'Review agents' })
  const lenses = within(agents).getByRole('list', { name: 'Reviewers, one per lens' })
  expect(within(lenses).getByText('bugs').closest('li')?.className).not.toContain(
    'tr-lens--failed',
  )
  expect(
    within(agents).getByRole<HTMLButtonElement>('button', { name: 'Reset the review' })
      .disabled,
  ).toBe(true)
  expect(agents.textContent).toContain(
    `Reset is refused until they end: ${FINDINGS[0]!.id}: a fix, a post, an issue or an answer under way; rv-bugs, still running: Tranchant could not stop it.`,
  )
})

test('the header switches the theme through the settings, for every page', async () => {
  const server = await renderApp()
  const header = document.querySelector<HTMLElement>('.tr-header')
  expect(header).not.toBeNull()
  const toggle = within(header!).getByRole('button', {
    name: /^Switch to (dark|light) theme$/,
  })
  const other = /dark/.test(toggle.getAttribute('aria-label') ?? '') ? 'dark' : 'light'
  fireEvent.click(toggle)
  await waitFor(() => expect(server.settingsPut()).toEqual({ theme: other }))
  await waitFor(() =>
    expect(document.documentElement.getAttribute('data-theme')).toBe(other),
  )
})

test('the gear opens the Settings, and leads back to the review', async () => {
  await renderApp()
  const header = document.querySelector<HTMLElement>('.tr-header')
  fireEvent.click(within(header!).getByRole('link', { name: 'Settings' }))
  expect(await screen.findByRole('heading', { name: 'Settings' })).toBeDefined()
  expect(screen.queryByRole('navigation', { name: 'Findings' })).toBeNull()
  // The shortcuts are the review's: none fires here.
  fireEvent.keyDown(document, { key: 'd' })
  fireEvent.click(screen.getByRole('link', { name: 'Back to the review' }))
  expect(await screen.findByRole('navigation', { name: 'Findings' })).toBeDefined()
  expect(screen.queryByRole('heading', { name: 'Settings' })).toBeNull()
})

test('a message in a discussion goes to /api/discuss; a refusal shows and keeps it', async () => {
  const server = await renderApp(payload({}))
  expect(selectedOption()).toBe('f-02')
  fireEvent.click(screen.getByRole('button', { name: 'Discuss' }))
  const box = screen.getByRole('textbox', { name: 'Your message to the agent' })
  // Refused: the server's words show, and the message stays to send again.
  server.refuseDiscuss('finding f-02 is queued: no discussion now')
  fireEvent.change(box, { target: { value: 'Is it reachable?' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() =>
    expect(screen.getByRole('status').textContent).toContain(
      'finding f-02 is queued: no discussion now',
    ),
  )
  expect(box).toHaveProperty('value', 'Is it reachable?')
  server.refuseDiscuss(undefined)
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => expect(box).toHaveProperty('value', ''))
  expect(server.posts.map((one) => one.body)).toEqual([
    { id: 'f-02', text: 'Is it reachable?' },
    { id: 'f-02', text: 'Is it reachable?' },
  ])
})

test('a finding with a discussion is marked with its count, in the list and in the diff', async () => {
  const discussions = {
    'f-02': {
      messages: [
        { by: 'reviewer' as const, text: 'Why?', at: '2026-11-06T10:00:00Z' },
        { by: 'agent' as const, text: 'Because.', at: '2026-11-06T10:01:00Z' },
      ],
    },
  }
  await renderApp({ ...payload(), discussions })
  const listed = screen.getByRole('img', { name: '2 messages in its discussion' })
  expect(listed.textContent).toBe('2')
  cleanup()
  await renderDiffApp({ ...payload(), discussions })
  expect(
    screen.getAllByRole('img', { name: '2 messages in its discussion' }),
  ).not.toHaveLength(0)
})

const hints = () =>
  [...document.querySelectorAll('.tr-keys > span')].map((hint) => hint.textContent)

test('the keyboard hints wrap between two keys, never inside one', async () => {
  await renderApp()
  expect(hints()).toEqual([
    'j/k move',
    'Enter open',
    'x select',
    'f fix',
    'd drop',
    's skip',
  ])
})

test('a review that can post hints p, between f and d', async () => {
  await renderApp(payload({ review: { mr: mergeRequest() } }))
  expect(hints()).toEqual([
    'j/k move',
    'Enter open',
    'x select',
    'f fix',
    'p post',
    'd drop',
    's skip',
  ])
})
