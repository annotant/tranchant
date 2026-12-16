import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import {
  ageOf,
  filtered,
  type HomePayload,
  matches,
  type PickAnswer,
  type Request,
  sizeText,
} from '../src/home'
import { HomeView } from '../src/HomeView'
import { isStored, settingsPayload } from './fixture'

const HOME: HomePayload = {
  project: '/repo/web',
  name: 'web',
  postWith: 'auto',
  version: '0.0.0-test',
  standalone: false,
  forge: {
    tool: 'gh',
    host: 'github.com',
    path: 'shop/web',
    web: 'https://github.com/shop/web',
  },
  login: { ok: true },
  who: 'kev',
}

/** Its review asked of the user. */
const PR: Request = {
  url: 'https://github.com/shop/web/pull/12',
  number: 12,
  title: 'Cart totals',
  author: 'jdoe',
  source: 'feature/cart',
  target: 'main',
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-02T10:00:00Z',
  draft: true,
  forMe: 'requested',
  mine: false,
  files: 4,
  additions: 40,
  deletions: 3,
  pipeline: 'failed',
}
const { forMe: _none, ...BASE } = PR
/** The user's own, reviewed already. */
const MINE: Request = {
  ...BASE,
  url: 'https://github.com/shop/web/pull/14',
  number: 14,
  title: 'Orders export',
  author: 'kev',
  source: 'feature/orders',
  draft: false,
  mine: true,
  pipeline: 'canceled',
  review: { status: 'complete', createdAt: '2026-12-02T12:00:00Z' },
}
/** Nothing to do with the user. */
const OTHER: Request = {
  ...BASE,
  url: 'https://github.com/shop/web/pull/16',
  number: 16,
  title: 'Bump the tokens',
  author: 'bot',
  source: 'renovate/tokens',
  draft: false,
}

/** The home's server: its answers, and the requests the page sent; `answers` the homes it answers in turn, then `home`. */
function fakeHome(
  home: HomePayload,
  requests: Request[] | { status: number; error: string } = [PR, MINE, OTHER],
  {
    answers = [],
    pick = { status: 202, body: { started: 'review', via: 'session', command: '' } },
    refuse,
  }: {
    answers?: HomePayload[]
    pick?: { status: number; body: unknown }
    /** What a PUT of the settings is refused with. */
    refuse?: string
  } = {},
) {
  const sent: { path: string; method: string; body?: unknown }[] = []
  let settings = settingsPayload()
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, 'http://127.0.0.1')
    const method = init?.method ?? 'GET'
    const body: unknown =
      typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    sent.push({ path: `${url.pathname}${url.search}`, method, body })
    if (url.pathname === '/api/health') return Response.json({ ok: true })
    const asked = new Headers(init?.headers).get('x-tranchant')
    // home.mjs refuses the settings' routes without it, and /api/home without `home`.
    if (!asked || (url.pathname.startsWith('/api/home') && asked !== 'home'))
      return Response.json({ error: 'origin not allowed' }, { status: 403 })
    if (url.pathname === '/api/settings') {
      if (method === 'PUT' && refuse)
        return Response.json({ error: refuse }, { status: 409 })
      if (method === 'PUT') settings = settingsPayload(isStored(body) ? body : {})
      return Response.json(settings)
    }
    if (url.pathname === '/api/logins')
      return Response.json({
        uses: 'gh',
        logins: [
          { tool: 'gh', host: 'github.com', ok: true, who: 'kev' },
          { tool: 'glab', host: 'gitlab.com', ok: false, said: 'not logged in' },
        ],
      })
    if (url.pathname === '/api/account')
      return Response.json({ username: 'kev', tool: 'gh' })
    if (url.pathname === '/api/home') return Response.json(answers.shift() ?? home)
    if (url.pathname === '/api/home/requests')
      return Array.isArray(requests)
        ? Response.json({
            tool: 'gh',
            command: 'gh pr list --repo github.com/shop/web',
            listedAt: new Date().toISOString(),
            unsized: 0,
            requests,
          })
        : Response.json({ error: requests.error }, { status: requests.status })
    if (url.pathname === '/api/home/pick')
      return Response.json(pick.body, { status: pick.status })
    return Response.json({ error: 'not found' }, { status: 404 })
  })
  vi.stubGlobal('fetch', fetch)
  return sent
}

test('a request reads its age, its size, and whether filters or a search keep it', () => {
  const now = Date.parse('2026-12-02T12:00:00Z')
  expect(ageOf('2026-12-02T11:59:40Z', now)).toBe('just now')
  expect(ageOf('2026-12-02T11:30:00Z', now)).toBe('30 min')
  expect(ageOf('2026-12-02T07:00:00Z', now)).toBe('5 h')
  expect(ageOf('2026-11-25T12:00:00Z', now)).toBe('7 d')
  expect(ageOf('not a date', now)).toBe('')
  expect(sizeText(PR)).toBe('4 files · +40 −3')
  const { additions: _a, deletions: _d, ...big } = { ...PR, files: 1000, moreFiles: true }
  expect(sizeText(big)).toBe('1000+ files')
  expect(filtered([PR, MINE, OTHER], { assigned: false, mine: false })).toHaveLength(3)
  expect(filtered([PR, MINE, OTHER], { assigned: true, mine: false })).toEqual([PR])
  expect(filtered([PR, MINE, OTHER], { assigned: true, mine: true })).toEqual([PR, MINE])
  expect(matches(OTHER, 'RENOVATE')).toBe(true)
  expect(matches(OTHER, '16')).toBe(true)
  expect(matches(OTHER, 'cart')).toBe(false)
})

test('the app lists every open request, the first one picked, and filters them in place', async () => {
  const sent = fakeHome(HOME)
  render(<HomeView />)
  const list = await screen.findByRole('list', { name: 'Open pull requests' })
  const rows = within(list).getAllByRole('button')
  expect(rows).toHaveLength(3)
  expect(rows[0]?.getAttribute('aria-current')).toBe('true')
  expect(rows[0]?.textContent).toMatch(
    /#12.*Cart totals.*Draft.*review requested from you.*@jdoe/,
  )
  expect(screen.getByText('✓ gh · kev')).toBeTruthy()
  expect(screen.getByText('gh pr list --repo github.com/shop/web')).toBeTruthy()
  // One list asked: the filters are the page's.
  expect(sent.filter((one) => one.path.startsWith('/api/home/requests'))).toHaveLength(1)

  fireEvent.click(screen.getByRole('button', { name: /^Mine/ }))
  expect(within(list).getAllByRole('button')).toHaveLength(1)
  expect(screen.getByRole('heading', { name: /Open pull requests 1 of 3/ })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /^Assigned to me/ }))
  expect(within(list).getAllByRole('button')).toHaveLength(2)
  fireEvent.change(screen.getByRole('searchbox'), {
    target: { value: 'nothing like it' },
  })
  expect(screen.getByText('No pull request matches “nothing like it”.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Clear the search' }))
  expect(sent.filter((one) => one.path.startsWith('/api/home/requests'))).toHaveLength(1)
})

test('picking a request shows what can be done with it; Start the review hands it to the session', async () => {
  const sent = fakeHome(HOME)
  render(<HomeView />)
  const panel = await screen.findByRole('complementary', { name: '#12 Cart totals' })
  expect(within(panel).getByText('Review it')).toBeTruthy()
  expect(within(panel).getByText(`Same as /tranchant review ${PR.url}`)).toBeTruthy()
  expect(within(panel).queryByText('Bring its threads in')).toBeNull()
  fireEvent.click(within(panel).getByRole('button', { name: 'Start the review' }))
  expect(
    await within(panel).findByText(
      /Sent to the Claude Code session that opened this app/,
    ),
  ).toBeTruthy()
  expect(sent.find((one) => one.path === '/api/home/pick')?.body).toEqual({
    url: PR.url,
    action: 'review',
  })
  expect(
    within(panel).getByRole<HTMLButtonElement>('button', { name: 'Start the review' })
      .disabled,
  ).toBe(true)

  // The user's own, reviewed: its review opens, its threads come in; j moves to it.
  fireEvent.keyDown(window, { key: 'j' })
  const mine = await screen.findByRole('complementary', { name: '#14 Orders export' })
  expect(within(mine).getByRole('button', { name: 'Open the review' })).toBeTruthy()
  expect(within(mine).getByRole('button', { name: 'Bring its threads in' })).toBeTruthy()
  expect(within(mine).getAllByText('Canceled').length).toBeGreaterThan(0)
})

test('opened by the tranchant command, a pick opens a terminal; one that cannot gives the command to paste', async () => {
  const command =
    "cd '/repo/web' && env -u ANTHROPIC_API_KEY -u ANTHROPIC_AUTH_TOKEN claude '/tranchant review x'"
  fakeHome({ ...HOME, standalone: true }, [PR], {
    pick: {
      status: 502,
      body: { error: 'Tranchant opens no terminal on linux yet', command },
    },
  })
  render(<HomeView />)
  const panel = await screen.findByRole('complementary', { name: '#12 Cart totals' })
  expect(
    within(panel).getByText(/A terminal opens, running Claude Code in this project/),
  ).toBeTruthy()
  fireEvent.click(within(panel).getByRole('button', { name: 'Start the review' }))
  expect(
    await within(panel).findByText('Tranchant opens no terminal on linux yet'),
  ).toBeTruthy()
  expect(within(panel).getByText(command)).toBeTruthy()
  // Refused, so it can be tried again.
  expect(
    within(panel).getByRole<HTMLButtonElement>('button', { name: 'Start the review' })
      .disabled,
  ).toBe(false)
})

test('a terminal that opened says so', async () => {
  const answer: PickAnswer = { started: 'review', via: 'terminal', command: 'claude' }
  fakeHome({ ...HOME, standalone: true }, [PR], { pick: { status: 202, body: answer } })
  render(<HomeView />)
  const panel = await screen.findByRole('complementary', { name: '#12 Cart totals' })
  fireEvent.click(within(panel).getByRole('button', { name: 'Start the review' }))
  expect(
    await within(panel).findByText(/A terminal opened, running Claude Code/),
  ).toBeTruthy()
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
  fakeHome(
    HOME,
    { status: 409, error: 'The token in keyring is invalid.' },
    { answers: [HOME, loggedOut] },
  )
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

test('nothing for the user here: said, with a way back to every request', async () => {
  fakeHome(HOME, [OTHER])
  render(<HomeView />)
  await screen.findByRole('list', { name: 'Open pull requests' })
  fireEvent.keyDown(window, { key: 'a' })
  expect(screen.getByText('Nothing waits for you here.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Show all 1' }))
  expect(screen.getByRole('list', { name: 'Open pull requests' })).toBeTruthy()
})

test('the gear opens the Settings, the same page as a review’s, and Back returns to the list', async () => {
  const sent = fakeHome(HOME)
  render(<HomeView />)
  await screen.findByRole('button', { name: /Cart totals/ })
  const gear = screen.getByRole('link', { name: 'Settings' })
  expect(gear.getAttribute('href')).toBe('#settings')
  location.hash = '#settings/forge'
  fireEvent(window, new HashChangeEvent('hashchange'))
  expect(await screen.findByRole('heading', { name: 'Forge' })).toBeDefined()
  expect(
    screen
      .getByRole('link', { name: 'Settings: back to the list' })
      .getAttribute('aria-current'),
  ).toBe('page')
  expect(await screen.findByText('kev on github.com')).toBeDefined()
  // Only gh logged in, nothing named: no choice of CLI.
  expect(screen.getByText('gh · the only CLI logged in')).toBeDefined()
  fireEvent.click(
    within(screen.getByRole('navigation', { name: 'Settings' })).getByRole('button', {
      name: /^Display/,
    }),
  )
  fireEvent.click(screen.getByRole('button', { name: 'List' }))
  await screen.findByRole('button', { name: 'List', pressed: true })
  expect(sent.find((one) => one.method === 'PUT')).toEqual({
    path: '/api/settings',
    method: 'PUT',
    body: { view: 'list' },
  })
  expect(
    screen.getByRole('link', { name: 'Back to the list' }).getAttribute('href'),
  ).toBe('#')
  location.hash = ''
  fireEvent(window, new HashChangeEvent('hashchange'))
  expect(await screen.findByRole('button', { name: /Cart totals/ })).toBeDefined()
  expect(screen.queryByRole('navigation', { name: 'Settings' })).toBeNull()
})

test('the theme switch in the app saves the theme, after reading the file again; a refusal is said on the list', async () => {
  const sent = fakeHome(HOME)
  render(<HomeView />)
  await screen.findByRole('button', { name: /Cart totals/ })
  const header = document.querySelector<HTMLElement>('.tr-header')
  const toggle = within(header!).getByRole('button', {
    name: /^Switch to (dark|light) theme$/,
  })
  const other = /dark/.test(toggle.getAttribute('aria-label') ?? '') ? 'dark' : 'light'
  const before = sent.length
  fireEvent.click(toggle)
  await waitFor(() =>
    expect(sent.find((one) => one.method === 'PUT')?.body).toEqual({ theme: other }),
  )
  // No event tells the app of a review's write: the file is read again first.
  expect(sent.slice(before).map((one) => `${one.method} ${one.path}`)).toEqual([
    'GET /api/settings',
    'PUT /api/settings',
  ])
  document.documentElement.removeAttribute('data-theme')
})

test('a theme switch the app refuses is said on the list', async () => {
  fakeHome(HOME, undefined, { refuse: 'settings.json is not JSON' })
  render(<HomeView />)
  await screen.findByRole('button', { name: /Cart totals/ })
  const header = document.querySelector<HTMLElement>('.tr-header')
  fireEvent.click(
    within(header!).getByRole('button', { name: /^Switch to (dark|light) theme$/ }),
  )
  expect(
    await screen.findByText(/The change was not kept: settings\.json is not JSON/),
  ).toBeDefined()
})
