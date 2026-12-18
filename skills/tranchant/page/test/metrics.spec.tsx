import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import App from '../src/App'
import type { Usage } from '../src/domain'
import {
  barsOf,
  cacheShareOf,
  groupOptions,
  lensRowsOf,
  type MetricsLens,
  type MetricsPayload,
  type MetricsReview,
  overviewOf,
  pickReviews,
  sortLensRows,
  sparkPoints,
  stageAveragesOf,
  verificationOf,
} from '../src/metrics'
import { MetricsView } from '../src/MetricsView'
import { fakeServer, payload } from './fixture'

afterEach(() => {
  vi.unstubAllGlobals()
  location.hash = ''
})

/** `tokens` tokens, a quarter of each count. */
const usage = (tokens: number, more: Partial<Usage> = {}): Usage => ({
  models: [
    {
      model: 'claude-sonnet-5-5',
      input: tokens / 4,
      output: tokens / 4,
      cacheRead: tokens / 4,
      cacheWrite: tokens / 4,
    },
  ],
  tokens,
  ...more,
})

const lens = (name: string, more: Partial<MetricsLens> = {}): MetricsLens => ({
  name,
  files: 2,
  reviewer: usage(1000),
  verifiers: usage(200),
  ran: true,
  landed: 4,
  confirmed: 3,
  kept: 2,
  verified: 4,
  unconfirmed: 1,
  ...more,
})

const review = (id: string, more: Partial<MetricsReview> = {}): MetricsReview => ({
  id,
  title: `Review ${id}`,
  createdAt: '2026-12-10T12:00:00.000Z',
  current: false,
  group: null,
  battle: null,
  status: 'complete',
  stopped: false,
  verify: true,
  total: usage(2000, { usd: 1.5 }),
  kinds: [
    { kind: 'reviewers', agents: 2, usage: usage(1000) },
    { kind: 'verifiers', agents: 4, usage: usage(200) },
    { kind: 'fixes', agents: 1, usage: usage(600) },
    { kind: 'summary', agents: 1, usage: usage(200) },
  ],
  notReported: 0,
  lenses: [lens('bugs')],
  ...more,
})

test('groupOptions and pickReviews: every review, a group, battles and lenses alone, the last N', () => {
  const reviews = [
    review('a'),
    review('b', { group: 'core' }),
    review('c', { battle: { a: 'core', b: 'lite' } }),
    review('d', { group: 'core' }),
  ]
  expect(groupOptions(reviews)).toEqual([
    { key: 'all', label: 'All reviews' },
    { key: 'group:core', label: 'core' },
    { key: 'battle', label: 'Battles' },
    { key: 'none', label: 'Lenses, no group' },
  ])
  expect(
    pickReviews(reviews, { group: 'group:core', last: 10 }).map((one) => one.id),
  ).toEqual(['b', 'd'])
  expect(pickReviews(reviews, { group: 'none', last: 10 }).map((one) => one.id)).toEqual([
    'a',
  ])
  expect(pickReviews(reviews, { group: 'all', last: 2 }).map((one) => one.id)).toEqual([
    'c',
    'd',
  ])
  expect(
    pickReviews(reviews, { group: 'battle', last: 10 }).map((one) => one.id),
  ).toEqual(['c'])
  // A group's battle files under its group.
  expect(
    groupOptions([review('e', { group: 'core', battle: { a: 'core', b: 'lite' } })]).map(
      (one) => one.key,
    ),
  ).toEqual(['all', 'group:core'])
})

test('overviewOf: the reviews, their tokens and price, the median, the cache and a kept finding', () => {
  const tiles = overviewOf([
    review('a'),
    review('b', { total: usage(4000, { usd: 3 }), stopped: true }),
    review('c', { status: 'reviewing', total: usage(1000, { usd: 0.5 }) }),
    review('d', { status: 'refused', total: null, lenses: [] }),
  ])
  expect(tiles).toEqual({
    reviews: '4',
    reviewsNote: '1 complete, 1 stopped, 1 refused, 1 under way',
    tokens: '7k',
    usd: '≈ $5.00',
    median: '2k',
    cache: '33 %',
    // Three runs of 1,200 tokens over six kept findings.
    perKept: '600',
    perKeptNote: '6 kept of 12 landed',
  })
  // A part not reported: a floor; a figure with no price: none.
  const floor = overviewOf([review('a', { notReported: 1, total: usage(2000) })])
  expect(floor.tokens).toBe('at least 2k')
  expect(floor.median).toBe('at least 2k')
  expect(floor.usd).toBeUndefined()
  // Priced and not: no price at all.
  expect(
    overviewOf([review('a'), review('b', { total: usage(2000) })]).usd,
  ).toBeUndefined()
  // The verifiers sent findings and reported nothing: the cost of a kept one is a floor.
  expect(
    overviewOf([review('a', { lenses: [lens('bugs', { verifiers: null })] })]).perKept,
  ).toMatch(/^at least /)
})

test('cacheShareOf: cache reads over input, cache reads and cache writes', () => {
  expect(cacheShareOf([])).toBeNull()
  expect(cacheShareOf([usage(400), null])).toBe(33)
})

test('barsOf: one bar a review, its kinds in series, its height against the tallest', () => {
  const [low, high] = barsOf([
    review('a'),
    review('b', { current: true, total: usage(4000), kinds: [] }),
  ])
  expect(low?.height).toBe(0.5)
  expect(low?.parts.map((part) => [part.key, part.tokens])).toEqual([
    ['reviewers', 1000],
    ['verifiers', 200],
    ['process', 0],
    ['fixes', 600],
    ['other', 200],
  ])
  expect(low?.parts[0]?.share).toBe(0.5)
  expect(high).toMatchObject({
    current: true,
    height: 1,
    total: '4k',
    group: 'lenses, no group',
  })
})

test('lensRowsOf: per lens over its runs, kept nothing flagged at three runs', () => {
  const rows = lensRowsOf([
    review('a', { lenses: [lens('bugs'), lens('docs', { kept: 0, confirmed: 1 })] }),
    review('b', {
      verify: false,
      lenses: [lens('bugs', { reviewer: null, files: 0 }), lens('docs', { kept: 0 })],
    }),
    // Planned, never started: no run.
    review('c', {
      lenses: [
        lens('docs', { kept: 0 }),
        lens('style', { ran: false, reviewer: null, verifiers: null, landed: 0 }),
      ],
    }),
  ])
  expect(rows.map((row) => row.lens)).toEqual(['bugs', 'docs'])
  const [bugs, docs] = rows
  expect(bugs).toMatchObject({
    runs: 2,
    perRun: 700,
    perFile: 500,
    landed: 8,
    // Of the 8 findings checked, 2 not confirmed.
    confirmed: 75,
    kept: 67,
    keptCount: 4,
    perKept: 350,
    floor: true,
    spark: [2, 2],
    keptNothing: false,
    verified: 8,
    notConfirmed: 2,
    perVerified: 50,
  })
  expect(docs).toMatchObject({ runs: 3, keptCount: 0, perKept: null, keptNothing: true })
  // A lens that kept nothing costs the most per kept finding.
  expect(sortLensRows(rows, 'perKept', true).map((row) => row.lens)).toEqual([
    'docs',
    'bugs',
  ])
  expect(sortLensRows(rows, 'runs', false).map((row) => row.lens)).toEqual([
    'bugs',
    'docs',
  ])
})

test('lensRowsOf: per file from whole figures only, kept nothing over its last settled runs', () => {
  const [partial] = lensRowsOf([
    review('a', { lenses: [lens('bugs', { reviewer: usage(400, { partial: true }) })] }),
    review('b', { lenses: [lens('bugs', { files: 0 })] }),
  ])
  expect(partial?.perFile).toBeNull()
  const flagged = (statuses: MetricsReview['status'][], kept = [0, 0, 0]) =>
    lensRowsOf(
      statuses.map((status, i) =>
        review(String(i), { status, lenses: [lens('docs', { kept: kept[i] ?? 0 })] }),
      ),
    )[0]?.keptNothing
  expect(flagged(['complete', 'complete', 'complete'])).toBe(true)
  // Two runs say nothing yet; a review still being settled is not counted.
  expect(flagged(['complete', 'complete'])).toBe(false)
  expect(flagged(['complete', 'complete', 'reviewing'])).toBe(false)
  // Kept something long ago, nothing in its last three.
  expect(flagged(['complete', 'complete', 'complete', 'complete'], [2, 0, 0, 0])).toBe(
    true,
  )
})

test('verificationOf: what the verifiers spent, their share, a finding checked', () => {
  const reviews = [review('a'), review('b')]
  expect(verificationOf(reviews, lensRowsOf(reviews))).toEqual({
    tokens: '400',
    share: '10 %',
    perFinding: '50',
    checked: 8,
    notConfirmed: 2,
  })
  // A reset's verifiers are in the kinds, not in the findings checked: per finding from the lenses.
  const reset = [
    review('a', {
      kinds: [{ kind: 'verifiers', agents: 6, usage: usage(600) }],
      lenses: [lens('bugs', { verifiers: usage(200, { partial: true }) })],
    }),
  ]
  expect(verificationOf(reset, lensRowsOf(reset))).toMatchObject({
    tokens: '600',
    perFinding: 'at least 50',
  })
})

test('sparkPoints: in its box, the highest at the top', () => {
  expect(sparkPoints([], 96, 22)).toBe('')
  expect(sparkPoints([0, 2], 96, 22)).toBe('2,20 94,2')
  expect(sparkPoints([1], 96, 22)).toBe('48,2')
})

const PAYLOAD: MetricsPayload = {
  reviews: [
    review('a', { createdAt: '2026-12-08T12:00:00.000Z', group: 'core' }),
    review('b', {
      createdAt: '2026-12-10T12:00:00.000Z',
      current: true,
      lenses: [lens('bugs'), lens('docs', { kept: 0 })],
    }),
  ],
  scanned: 3,
  skipped: 1,
}

test('MetricsView: the tiles, a bar per review, the lens table and the verification', () => {
  render(<MetricsView metrics={PAYLOAD} error={undefined} />)
  expect(screen.getByRole('heading', { name: 'Metrics' })).toBeTruthy()
  const tiles = screen.getByRole('region', { name: 'The period at a glance' })
  expect(within(tiles).getByText('4k')).toBeTruthy()
  expect(within(tiles).getByText('≈ $3.00')).toBeTruthy()
  const plot = screen.getByRole('group', { name: 'Tokens per review' })
  const bars = within(plot).getAllByRole('button')
  expect(bars).toHaveLength(2)
  // This review is picked first.
  expect(bars[1]?.getAttribute('aria-pressed')).toBe('true')
  const picked = screen.getByRole('complementary', { name: 'The review picked' })
  expect(within(picked).getByText(/Review b/)).toBeTruthy()
  const first = bars[0]
  if (!first) throw new Error('no bar')
  fireEvent.click(first)
  expect(within(picked).getByText(/core/)).toBeTruthy()
  expect(screen.getAllByRole('rowheader').map((cell) => cell.textContent)).toContain(
    'docs',
  )
  expect(screen.getByText(/1 could not be read/)).toBeTruthy()

  fireEvent.change(screen.getByRole('combobox', { name: 'Group' }), {
    target: { value: 'group:core' },
  })
  expect(within(plot).getAllByRole('button')).toHaveLength(1)
})

test('MetricsView: the period, the sort, the flag, a group gone back to every review', () => {
  const many: MetricsPayload = {
    reviews: Array.from({ length: 12 }, (_, i) =>
      review(`r${i}`, {
        group: i === 11 ? 'core' : null,
        lenses: [lens('bugs'), lens('docs', { kept: 0, landed: 1 })],
      }),
    ),
    scanned: 12,
    skipped: 0,
  }
  const { rerender } = render(<MetricsView metrics={many} error={undefined} />)
  const plot = screen.getByRole('group', { name: 'Tokens per review' })
  expect(within(plot).getAllByRole('button')).toHaveLength(10)
  fireEvent.change(screen.getByRole('combobox', { name: 'Period' }), {
    target: { value: '20' },
  })
  expect(within(plot).getAllByRole('button')).toHaveLength(12)
  expect(screen.getByText('kept nothing in its last 3 runs')).toBeTruthy()

  const lenses = screen.getByRole('region', { name: 'What each lens buys' })
  const landed = within(lenses).getByRole('columnheader', { name: 'Landed' })
  fireEvent.click(within(landed).getByRole('button'))
  expect(landed.getAttribute('aria-sort')).toBe('descending')
  const order = () =>
    within(lenses)
      .getAllByRole('rowheader')
      .map((cell) => cell.querySelector('.tr-tk-name')?.textContent)
  expect(order()).toEqual(['bugs', 'docs'])
  fireEvent.click(within(landed).getByRole('button'))
  expect(landed.getAttribute('aria-sort')).toBe('ascending')
  expect(order()).toEqual(['docs', 'bugs'])

  fireEvent.change(screen.getByRole('combobox', { name: 'Group' }), {
    target: { value: 'group:core' },
  })
  expect(within(plot).getAllByRole('button')).toHaveLength(1)
  // Read again without that group: every review, not an empty screen.
  rerender(
    <MetricsView
      metrics={{ ...many, reviews: many.reviews.slice(0, 11) }}
      error={undefined}
    />,
  )
  expect(screen.getByRole('combobox', { name: 'Group' })).toHaveProperty('value', 'all')
  expect(within(plot).getAllByRole('button')).toHaveLength(11)
})

test('MetricsView: reading, a refusal, and no review with tokens', () => {
  const { rerender } = render(<MetricsView metrics={undefined} error={undefined} />)
  expect(screen.getByText(/Reading the project/)).toBeTruthy()
  rerender(<MetricsView metrics={undefined} error="Request failed (500)" />)
  expect(screen.getByRole('alert').textContent).toContain('Request failed (500)')
  rerender(
    <MetricsView metrics={{ reviews: [], scanned: 0, skipped: 0 }} error={undefined} />,
  )
  expect(
    screen.getByText(/No review of this project reported its tokens yet/),
  ).toBeTruthy()
})

test('the header links to the Metrics screen, beside the Tokens chip', async () => {
  fakeServer(payload())
  render(<App />)
  const link = await screen.findByRole('link', { name: 'Metrics' })
  expect(link.getAttribute('href')).toBe('#metrics')
})

/** The fake server, answering `/api/metrics` with `answer`. */
function withMetrics(answer: () => Response) {
  fakeServer(payload())
  const served = globalThis.fetch
  const fetch = vi.fn(async (input: string, init?: RequestInit) =>
    new URL(input, 'http://127.0.0.1').pathname === '/api/metrics'
      ? answer()
      : served(input, init),
  )
  vi.stubGlobal('fetch', fetch)
  return fetch
}

test("#metrics reads the project's reviews and shows them", async () => {
  const fetch = withMetrics(() => Response.json(PAYLOAD))
  location.hash = '#metrics'
  render(<App />)
  expect(await screen.findByRole('heading', { name: 'Metrics' })).toBeTruthy()
  expect(
    await screen.findByRole('region', { name: 'The period at a glance' }),
  ).toBeTruthy()
  expect(fetch.mock.calls.some(([url]) => url.endsWith('/api/metrics'))).toBe(true)
  expect(screen.getByRole('link', { name: 'Metrics' }).getAttribute('href')).toBe('#')
})

test('#metrics: the server refuses', async () => {
  withMetrics(() => Response.json({ error: 'cannot list the reviews' }, { status: 500 }))
  location.hash = '#metrics'
  render(<App />)
  expect((await screen.findByRole('alert')).textContent).toContain(
    'cannot list the reviews',
  )
})

const processOf = (
  scenarios: number,
  kept: number,
  more: Partial<NonNullable<MetricsReview['process']>> = {},
): NonNullable<MetricsReview['process']> => ({
  total: 100 + scenarios + 50,
  runner: 150,
  splitBy: 'marks',
  setup: 100,
  outside: 50,
  unsplit: 0,
  difference: 0,
  stages: [
    {
      name: 'Scenarios',
      runner: 0,
      agents: scenarios,
      children: 2,
      tokens: scenarios,
      candidates: 4,
      added: 3,
      kept,
    },
  ],
  ...more,
})

test('stageAveragesOf: each stage averaged over the reviews that ran it, the runner before and after, its tokens per review in order', () => {
  const reviews = [
    review('a', { process: processOf(1000, 2) }),
    review('b'),
    review('c', {
      process: processOf(3000, 0, { setup: null, outside: 0, unsplit: 40 }),
    }),
  ]
  const rows = stageAveragesOf(reviews)
  expect(rows.map((one) => [one.name, one.reviews, one.tokens, one.trend])).toEqual([
    ['Before the first stage', 1, 100, [100]],
    ['Scenarios', 2, 2000, [1000, 3000]],
    ['Between and after the stages', 1, 50, [50]],
    ['Runner, not split', 1, 40, [40]],
  ])
  const scenarios = rows.find((one) => one.name === 'Scenarios')
  expect(scenarios?.kept).toBe(1)
  expect(scenarios?.perKept).toBe(2000)
  expect(scenarios?.candidates).toBe(4)
  // The runner alone has no funnel.
  expect(rows[0]?.kept).toBeNull()
  expect(stageAveragesOf([review('x')])).toEqual([])
})

test('stageAveragesOf: a stage the plan names that never ran is left out; origins no stage holds stay', () => {
  const idle = {
    name: 'Verify',
    runner: 0,
    agents: 0,
    children: 0,
    tokens: 0,
    candidates: null,
    added: 0,
    kept: 0,
  }
  const stray = { ...idle, name: null, runner: null, candidates: 2 }
  const rows = stageAveragesOf([
    review('a', {
      process: processOf(1000, 2, {
        stages: [...processOf(1000, 2).stages, idle, stray],
      }),
    }),
  ])
  expect(rows.map((one) => one.name)).toEqual([
    'Before the first stage',
    'Scenarios',
    'No stage',
    'Between and after the stages',
  ])
})

test('the Metrics screen shows Process by stage once a review in the period ran a process', () => {
  const { rerender } = render(
    <MetricsView
      metrics={{ reviews: [review('a')], scanned: 1, skipped: 0 }}
      error={undefined}
    />,
  )
  expect(screen.queryByRole('heading', { name: 'Process by stage' })).toBeNull()
  rerender(
    <MetricsView
      metrics={{
        reviews: [review('a', { process: processOf(1200, 2) })],
        scanned: 1,
        skipped: 0,
      }}
      error={undefined}
    />,
  )
  const card = screen
    .getByRole('heading', { name: 'Process by stage' })
    .closest('section')
  if (!card) throw new Error('no Process by stage card')
  const rows = within(card)
    .getAllByRole('rowheader')
    .map((one) => one.textContent)
  expect(rows).toEqual([
    'Before the first stage',
    'Scenarios',
    'Between and after the stages',
  ])
})
