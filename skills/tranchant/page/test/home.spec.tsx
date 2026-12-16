import { fireEvent, render, screen, within } from '@testing-library/react'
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
import { listedText } from '../src/opening'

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
    lists: 'gh pr list --repo github.com/shop/web',
  },
  logins: [
    { tool: 'gh', host: 'github.com', ok: true, command: 'gh auth login', who: 'kev' },
    {
      tool: 'glab',
      host: 'gitlab.com',
      ok: false,
      said: 'No token found',
      command: 'glab auth login',
    },
  ],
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
    homeFails = 0,
  }: {
    answers?: HomePayload[]
    pick?: { status: number; body: unknown }
    /** How many times /api/home fails first. */
    homeFails?: number
  } = {},
) {
  let failing = homeFails
  const sent: { path: string; method: string; body?: unknown }[] = []
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, 'http://127.0.0.1')
    const method = init?.method ?? 'GET'
    const body: unknown =
      typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    sent.push({ path: `${url.pathname}${url.search}`, method, body })
    if (url.pathname === '/api/health') return Response.json({ ok: true })
    // home.mjs refuses /api/home without it.
    if (new Headers(init?.headers).get('x-tranchant') !== 'home')
      return Response.json({ error: 'origin not allowed' }, { status: 403 })
    if (url.pathname === '/api/home' && failing > 0) {
      failing -= 1
      return Response.json({ error: 'internal error' }, { status: 500 })
    }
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

/** Every check passed: Open now, rather than wait for it to open by itself. */
async function openNow() {
  fireEvent.click(await screen.findByRole('button', { name: 'Open now' }))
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
  await openNow()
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
  await openNow()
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
  await openNow()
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
  await openNow()
  const panel = await screen.findByRole('complementary', { name: '#12 Cart totals' })
  fireEvent.click(within(panel).getByRole('button', { name: 'Start the review' }))
  expect(
    await within(panel).findByText(/A terminal opened, running Claude Code/),
  ).toBeTruthy()
})

test('logged out since the app opened: the list refused, the opening runs again and gives the command', async () => {
  const loggedOut: HomePayload = {
    ...HOME,
    logins: [
      {
        tool: 'gh',
        host: 'github.com',
        ok: false,
        said: 'The token in keyring is invalid.',
        command: 'gh auth login',
      },
    ],
  }
  fakeHome(HOME, [PR])
  render(<HomeView />)
  await openNow()
  await screen.findByRole('list', { name: 'Open pull requests' })
  fakeHome(
    HOME,
    { status: 409, error: 'The token in keyring is invalid.' },
    {
      answers: [loggedOut],
    },
  )
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
  const fix = await screen.findByRole('alert')
  expect(fix.textContent).toMatch(/Log in with gh, then check again/)
  expect(within(fix).getByText('gh auth login')).toBeTruthy()
  expect(screen.getByText('Not logged in to github.com')).toBeTruthy()
  expect(screen.queryByRole('list', { name: 'Open pull requests' })).toBeNull()
})

test('a CLI that did not run gives no login command', async () => {
  fakeHome({
    ...HOME,
    logins: [
      {
        tool: 'gh',
        host: 'github.com',
        ok: false,
        ran: false,
        said: 'gh is not installed, or not on the PATH',
      },
    ],
  })
  render(<HomeView />)
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toMatch(/Install gh, or check that it answers/)
  expect(alert.querySelector('code')).toBeNull()
})

test('nothing for the user here: said, with a way back to every request', async () => {
  fakeHome(HOME, [OTHER])
  render(<HomeView />)
  await openNow()
  await screen.findByRole('list', { name: 'Open pull requests' })
  fireEvent.keyDown(window, { key: 'a' })
  expect(screen.getByText('Nothing waits for you here.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Show all 1' }))
  expect(screen.getByRole('list', { name: 'Open pull requests' })).toBeTruthy()
})

test('the app opens on its checks, each with its command and what it found, then on the list by itself', async () => {
  const sent = fakeHome(HOME)
  render(<HomeView />)
  // Before the home answers, the first line runs and the others wait.
  expect(screen.getByRole('img', { name: 'checking' })).toBeTruthy()
  expect(screen.getAllByRole('img', { name: 'not checked' })).toHaveLength(2)
  expect(await screen.findByText('3 open pull requests · 1 waits for you')).toBeTruthy()
  expect(screen.getByText('Who you are on the forge')).toBeTruthy()
  expect(
    screen.getByText('gh · kev on github.com · glab not logged in: gitlab.com left out'),
  ).toBeTruthy()
  expect(screen.getByText('Where you are · /repo/web')).toBeTruthy()
  expect(screen.getByText('origin is github.com/shop/web')).toBeTruthy()
  expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('3')
  expect(screen.getByText('Opening shop/web’s pull requests')).toBeTruthy()
  expect(
    await screen.findByRole('list', { name: 'Open pull requests' }, { timeout: 3000 }),
  ).toBeTruthy()
  expect(sent.filter((one) => one.path === '/api/home/requests')).toHaveLength(1)
})

test('a folder with no project stops the opening on its second line, and lists nothing', async () => {
  const { forge: _forge, ...noForge } = HOME
  const sent = fakeHome({
    ...noForge,
    project: '/tmp/notes',
    reason: '/tmp/notes is not a git checkout',
  })
  render(<HomeView />)
  const fix = await screen.findByRole('alert')
  expect(fix.textContent).toMatch(/No GitHub or GitLab project to list here/)
  expect(fix.textContent).toMatch(/Open it in a checkout of a GitHub or GitLab project/)
  expect(fix.textContent).toMatch(/run \/tranchant from a Claude Code session/)
  expect(screen.getByText('No project here · /tmp/notes')).toBeTruthy()
  expect(screen.getByText('/tmp/notes is not a git checkout')).toBeTruthy()
  expect(screen.getByRole('img', { name: 'failed' })).toBeTruthy()
  expect(screen.getByRole('img', { name: 'not checked' })).toBeTruthy()
  expect(sent.some((one) => one.path === '/api/home/requests')).toBe(false)
})

test('no CLI logged in and no project: the first line stops, with each login', async () => {
  const { forge: _forge, ...noForge } = HOME
  fakeHome({
    ...noForge,
    reason: 'the project has no origin remote',
    logins: [
      { tool: 'gh', host: 'github.com', ok: false, said: 'no', command: 'gh auth login' },
      {
        tool: 'glab',
        host: 'gitlab.com',
        ok: false,
        said: 'no',
        command: 'glab auth login',
      },
    ],
  })
  render(<HomeView />)
  const fix = await screen.findByRole('alert')
  expect(screen.getByText('Not logged in to any forge')).toBeTruthy()
  expect(fix.textContent).toMatch(/Log in with gh or glab, then check again/)
  expect(within(fix).getByText('gh auth login')).toBeTruthy()
  expect(within(fix).getByText('glab auth login')).toBeTruthy()
  expect(screen.getAllByRole('img', { name: 'not checked' })).toHaveLength(2)
})

test('a list refused stops on the third line in the CLI’s words, with the login; Try again runs the checks again', async () => {
  const sent = fakeHome(HOME, {
    status: 502,
    error: 'gh cannot list the pull requests: HTTP 403: Resource not accessible',
  })
  render(<HomeView />)
  const fix = await screen.findByRole('alert')
  expect(screen.getByText('Could not list the pull requests')).toBeTruthy()
  expect(
    screen.getByText(
      'gh cannot list the pull requests: HTTP 403: Resource not accessible',
    ),
  ).toBeTruthy()
  expect(fix.textContent).toMatch(/gh could not list this project/)
  expect(within(fix).getByText('gh auth login')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Open now' })).toBeNull()
  fireEvent.click(within(fix).getByRole('button', { name: 'Try again' }))
  await screen.findByRole('alert')
  expect(sent.filter((one) => one.path === '/api/home')).toHaveLength(2)
  expect(sent.filter((one) => one.path === '/api/home/requests')).toHaveLength(2)
})

test('the third line counts the list, and those that wait for the user', () => {
  const payload = {
    tool: 'glab' as const,
    command: 'glab api projects/shop/web/merge_requests',
    listedAt: '',
    unsized: 0,
  }
  expect(listedText({ ...payload, requests: [] })).toBe('No open merge request')
  expect(listedText({ ...payload, requests: [OTHER] })).toBe('1 open merge request')
  expect(listedText({ ...payload, requests: [PR, OTHER] })).toBe(
    '2 open merge requests · 1 waits for you',
  )
  expect(listedText({ ...payload, requests: [PR, PR] })).toBe(
    '2 open merge requests · 2 wait for you',
  )
})

test('a home that does not answer stops the first line; Check again opens once it does', async () => {
  fakeHome(HOME, [PR], { homeFails: 1 })
  render(<HomeView />)
  const fix = await screen.findByRole('alert')
  expect(screen.getByText('Tranchant did not answer')).toBeTruthy()
  expect(screen.getByText('internal error')).toBeTruthy()
  fireEvent.click(within(fix).getByRole('button', { name: 'Check again' }))
  await openNow()
  expect(await screen.findByRole('list', { name: 'Open pull requests' })).toBeTruthy()
})

test('the project’s CLI answered but is not logged in: the first line stops with its login, never Install', async () => {
  fakeHome({
    ...HOME,
    logins: [
      { tool: 'gh', host: 'github.com', ok: false, ran: true, said: 'not logged in' },
      { tool: 'glab', host: 'gitlab.com', ok: true, who: 'kev' },
    ],
  })
  render(<HomeView />)
  const fix = await screen.findByRole('alert')
  expect(screen.getByText('Not logged in to github.com')).toBeTruthy()
  expect(fix.textContent).toMatch(/Log in with gh, then check again/)
  expect(fix.textContent).toMatch(/This project is on github.com: gh lists it/)
})

test('a forge with no login for it stops the first line, rather than list for ever', async () => {
  fakeHome({
    ...HOME,
    logins: [{ tool: 'glab', host: 'gitlab.com', ok: true, who: 'kev' }],
  })
  render(<HomeView />)
  await screen.findByRole('alert')
  expect(screen.getByText('Not logged in to github.com')).toBeTruthy()
  expect(screen.queryByRole('img', { name: 'checking' })).toBeNull()
})
