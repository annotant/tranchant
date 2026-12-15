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
  landed: 4,
  confirmed: 3,
  kept: 2,
  dropped: 1,
  verified: 4,
  ...more,
})

const review = (id: string, more: Partial<MetricsReview> = {}): MetricsReview => ({
  id,
  title: `Review ${id}`,
  createdAt: '2026-12-10T12:00:00.000Z',
  current: false,
  group: null,
  battle: null,
  process: false,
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
})

test('overviewOf: the reviews, their tokens and price, the median, the cache and a kept finding', () => {
  const tiles = overviewOf([
    review('a'),
    review('b', { total: usage(4000, { usd: 3 }), stopped: true }),
    review('c', { status: 'reviewing', total: usage(1000, { usd: 0.5 }) }),
  ])
  expect(tiles).toEqual({
    reviews: '3',
    reviewsNote: '1 complete, 1 stopped, 1 under way',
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
  expect(floor.usd).toBeUndefined()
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
        lens('style', { reviewer: null, verifiers: null, landed: 0 }),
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
    // Only the verified run counts: 3 of 4.
    confirmed: 75,
    kept: 67,
    keptCount: 4,
    perKept: 350,
    floor: true,
    spark: [2, 2],
    keptNothing: false,
    verified: 8,
    notConfirmed: 1,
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

test('verificationOf: what the verifiers spent, their share, a finding checked', () => {
  const reviews = [review('a'), review('b')]
  expect(verificationOf(reviews, lensRowsOf(reviews))).toEqual({
    tokens: '400',
    share: '10 %',
    perFinding: '50',
    checked: 8,
    notConfirmed: 2,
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
