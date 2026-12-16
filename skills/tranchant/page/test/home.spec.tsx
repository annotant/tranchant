import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { actionsOf, ageOf, type HomePayload, type Request, sizeText } from '../src/home'
import { HomeView } from '../src/HomeView'

const HOME: HomePayload = {
  project: '/repo/web',
  name: 'web',
  postWith: 'auto',
  version: '0.0.0-test',
  forge: {
    tool: 'gh',
    host: 'github.com',
    path: 'shop/web',
    web: 'https://github.com/shop/web',
  },
  login: { ok: true },
}

const PR: Request = {
  url: 'https://github.com/shop/web/pull/12',
  number: 12,
  title: 'Cart totals',
  author: 'jdoe',
  source: 'feature/cart',
  target: 'main',
  createdAt: '2026-12-01T10:00:00Z',
  draft: true,
  files: 4,
  additions: 40,
  deletions: 3,
  pipeline: 'failed',
}

/** The home's server: its answers, and the requests the page sent; `answers` the homes it answers in turn, then `home`. */
function fakeHome(
  home: HomePayload,
  requests: Request[] | { status: number; error: string } = [PR],
  answers: HomePayload[] = [],
) {
  const sent: { path: string; method: string; body?: unknown }[] = []
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, 'http://127.0.0.1')
    const method = init?.method ?? 'GET'
    const body: unknown =
      typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    sent.push({ path: `${url.pathname}${url.search}`, method, body })
    // home.mjs refuses /api/home without it.
    if (new Headers(init?.headers).get('x-tranchant') !== 'home')
      return Response.json({ error: 'origin not allowed' }, { status: 403 })
    if (url.pathname === '/api/home') return Response.json(answers.shift() ?? home)
    if (url.pathname === '/api/home/requests')
      return Array.isArray(requests)
        ? Response.json({
            tab: url.searchParams.get('tab'),
            tool: 'gh',
            unsized: 0,
            requests,
          })
        : Response.json({ error: requests.error }, { status: requests.status })
    if (url.pathname === '/api/home/pick')
      return Response.json({ started: 'review' }, { status: 202 })
    return Response.json({ error: 'not found' }, { status: 404 })
  })
  vi.stubGlobal('fetch', fetch)
  return sent
}

test('a request reads its age, its size and the actions it offers', () => {
  const now = Date.parse('2026-12-03T10:00:00Z')
  expect(ageOf('2026-12-01T10:00:00Z', now)).toBe('2 d')
  expect(ageOf('2026-12-03T09:30:00Z', now)).toBe('30 min')
  expect(ageOf('not a date', now)).toBe('')
  expect(sizeText(PR)).toBe('4 files · +40 −3')
  const { additions: _added, deletions: _removed, ...gitlab } = PR
  expect(sizeText({ ...gitlab, files: 1000, moreFiles: true })).toBe('1000+ files')
  expect(actionsOf(PR, 'requested')).toEqual(['review'])
  expect(
    actionsOf({ ...PR, review: { status: 'complete', createdAt: 'then' } }, 'mine'),
  ).toEqual(['open', 'review', 'comments'])
})

test('logged out, the home gives the command that logs in, and lists nothing', async () => {
  const sent = fakeHome({
    ...HOME,
    login: {
      ok: false,
      said: 'You are not logged into any hosts.',
      command: 'gh auth login',
    },
  })
  render(<HomeView />)
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toMatch(/not logged in to gh on github\.com/)
  expect(within(alert).getByText('gh auth login')).toBeTruthy()
  expect(sent.some((one) => one.path.startsWith('/api/home/requests'))).toBe(false)
})

test('logged in, the home lists a tab and picks a request to review', async () => {
  const sent = fakeHome(HOME)
  render(<HomeView />)
  const link = await screen.findByRole('link', { name: 'Cart totals' })
  expect(link.getAttribute('href')).toBe(PR.url)
  expect(screen.getByText('Draft')).toBeTruthy()
  expect(screen.getByText('Checks failed')).toBeTruthy()
  expect(sent.at(-1)?.path).toBe('/api/home/requests?tab=requested')
  fireEvent.click(screen.getByRole('button', { name: 'Review' }))
  expect(await screen.findByText(/the review’s page opens in a new tab/)).toBeTruthy()
  expect(sent.find((one) => one.path === '/api/home/pick')?.body).toEqual({
    url: PR.url,
    action: 'review',
  })
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Review' }).disabled).toBe(
    true,
  )
  fireEvent.click(screen.getByRole('tab', { name: 'Mine' }))
  expect(await screen.findByRole('button', { name: 'Bring its threads in' })).toBeTruthy()
  expect(sent.at(-1)?.path).toBe('/api/home/requests?tab=mine')
})

test('the CLI picked on the home is put to the server', async () => {
  const sent = fakeHome(HOME)
  render(<HomeView />)
  fireEvent.click(await screen.findByRole('button', { name: 'glab' }))
  await vi.waitFor(() =>
    expect(sent.find((one) => one.path === '/api/home/cli')).toEqual({
      path: '/api/home/cli',
      method: 'PUT',
      body: { postWith: 'glab' },
    }),
  )
})

test('logged out since the home was read: the list refused, the home read again gives the command', async () => {
  const loggedOut: HomePayload = {
    ...HOME,
    login: {
      ok: false,
      said: 'The token in keyring is invalid.',
      command: 'gh auth login',
    },
  }
  fakeHome(HOME, { status: 409, error: 'The token in keyring is invalid.' }, [
    HOME,
    loggedOut,
  ])
  render(<HomeView />)
  expect(await screen.findByText('gh auth login')).toBeTruthy()
})

test('a CLI that did not run gives no login command', async () => {
  fakeHome({
    ...HOME,
    login: { ok: false, said: 'gh is not installed, or not on the PATH' },
  })
  render(<HomeView />)
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toMatch(/Install it, or check that it answers/)
  expect(alert.querySelector('code')).toBeNull()
})

test('a canceled check reads so', async () => {
  fakeHome(HOME, [{ ...PR, pipeline: 'canceled' }])
  render(<HomeView />)
  expect(await screen.findByText('Checks canceled')).toBeTruthy()
})
