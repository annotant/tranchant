import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import {
  type Across,
  type AcrossPayload,
  ageOf,
  bytesText,
  type CheckoutsPayload,
  type Clone,
  countByProject,
  type FolderCheck,
  filtered,
  type HomePayload,
  type LensesPayload,
  matches,
  type PickAnswer,
  projectOfKey,
  type ProjectsPayload,
  type Request,
  sectionsOf,
  sizeText,
} from '../src/home'
import { HomeView } from '../src/HomeView'
import { listedText } from '../src/opening'
import { isStored, settingsPayload } from './fixture'

const HOME: HomePayload = {
  project: '/repo/web',
  name: 'web',
  postWith: 'auto',
  version: '0.0.0-test',
  standalone: false,
  forge: {
    key: 'github.com/shop/web',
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
  favorites: [],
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
const PROJECTS: ProjectsPayload = {
  listedAt: new Date().toISOString(),
  commands: ['gh api user/repos', 'glab api projects'],
  hosts: [
    { tool: 'gh', host: 'github.com' },
    { tool: 'glab', host: 'gitlab.com' },
  ],
  favorites: ['gitlab.com/team/infra'],
  projects: [
    {
      key: 'github.com/shop/web',
      tool: 'gh',
      host: 'github.com',
      path: 'shop/web',
      web: 'https://github.com/shop/web',
      description: 'The shop',
      checkout: '/repo/web',
    },
    {
      key: 'github.com/shop/docs',
      tool: 'gh',
      host: 'github.com',
      path: 'shop/docs',
      web: 'https://github.com/shop/docs',
    },
    {
      key: 'github.com/shop/api',
      tool: 'gh',
      host: 'github.com',
      path: 'shop/api',
      web: 'https://github.com/shop/api',
      description: 'Public API',
    },
    {
      key: 'gitlab.com/team/infra',
      tool: 'glab',
      host: 'gitlab.com',
      path: 'team/infra',
      web: 'https://gitlab.com/team/infra',
    },
  ],
  refused: [],
}

/** Across projects: one waiting on shop/api, one on team/infra; the user's own on shop/web. */
const ACROSS: Record<'assigned' | 'mine', Across[]> = {
  assigned: [
    {
      ...PR,
      url: 'https://github.com/shop/api/pull/3',
      number: 3,
      title: 'Rate limits',
      project: 'github.com/shop/api',
      path: 'shop/api',
      tool: 'gh',
      host: 'github.com',
    },
    {
      ...PR,
      url: 'https://gitlab.com/team/infra/-/merge_requests/9',
      number: 9,
      title: 'Tag the buckets',
      forMe: 'assigned',
      project: 'gitlab.com/team/infra',
      path: 'team/infra',
      tool: 'glab',
      host: 'gitlab.com',
    },
  ],
  mine: [
    {
      ...MINE,
      project: 'github.com/shop/web',
      path: 'shop/web',
      tool: 'gh',
      host: 'github.com',
    },
  ],
}

function fakeHome(
  home: HomePayload,
  requests: Request[] | { status: number; error: string } = [PR, MINE, OTHER],
  {
    answers = [],
    pick = { status: 202, body: { started: 'review', via: 'session', command: '' } },
    host = [],
    trust,
    homeFails = 0,
    projects = PROJECTS,
    across = ACROSS,
    checkouts = {},
    favorite,
    held,
    choose,
    lenses,
    refuse,
  }: {
    answers?: HomePayload[]
    pick?: { status: number; body: unknown }
    /** What GET /api/home/pick answers in turn, the last one kept: the host's answer. */
    host?: unknown[]
    /** What /api/home/trust answers. */
    trust?: { status: number; body: unknown }
    /** How many times /api/home fails first. */
    homeFails?: number
    projects?: ProjectsPayload
    across?: Record<'assigned' | 'mine', Across[]>
    /** Other projects' checkouts a pick runs in, by key. */
    checkouts?: Record<string, string>
    /** What /api/home/favorite answers instead of storing. */
    favorite?: { status: number; error: string }
    /** What /api/home/lenses answers; none, it is not found. */
    lenses?: LensesPayload
    /** A project whose list answers only once this resolves. */
    held?: { key: string; until: Promise<void> }
    /** In the app, a project with no checkout: where its clone goes, the folders' checks, the clone's states in turn, the checkouts listed. */
    choose?: {
      cache: string
      folders?: Record<string, FolderCheck>
      clones?: Clone[]
      listing?: CheckoutsPayload
    }
    /** What a PUT of the settings is refused with. */
    refuse?: string
  } = {},
) {
  const kept: Record<string, string> = { ...checkouts }
  const clones = [...(choose?.clones ?? [])]
  /** The clone's next state, its last one kept. */
  const nextClone = () => (clones.length > 1 ? clones.shift() : clones[0])
  let failing = homeFails
  let favorites = [...projects.favorites]
  const sent: { path: string; method: string; body?: unknown }[] = []
  let settings = settingsPayload()
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, 'http://127.0.0.1')
    const method = init?.method ?? 'GET'
    const body: unknown =
      typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    sent.push({ path: `${url.pathname}${url.search}`, method, body })
    if (url.pathname === '/api/health') return Response.json({ ok: true })
    const header = new Headers(init?.headers).get('x-tranchant')
    // home.mjs refuses the settings' routes without it, and /api/home without `home`.
    if (!header || (url.pathname.startsWith('/api/home') && header !== 'home'))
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
    if (url.pathname === '/api/home' && failing > 0) {
      failing -= 1
      return Response.json({ error: 'internal error' }, { status: 500 })
    }
    if (url.pathname === '/api/home') return Response.json(answers.shift() ?? home)
    if (url.pathname === '/api/home/requests') {
      const key = url.searchParams.get('project') ?? 'github.com/shop/web'
      if (held?.key === key) await held.until
      const listed = projects.projects.find((one) => one.key === key)
      const checkout = key === 'github.com/shop/web' ? '/repo/web' : kept[key]
      return Array.isArray(requests)
        ? Response.json({
            tool: listed?.tool ?? 'gh',
            project: key,
            path: listed?.path ?? 'shop/web',
            host: listed?.host ?? 'github.com',
            web: `https://${key}`,
            ...(checkout
              ? { checkout }
              : choose
                ? {
                    noCheckout: `no checkout of ${key} on this machine yet`,
                    cache: choose.cache,
                  }
                : {
                    noCheckout: `this session runs in /repo/web: run tranchant in a checkout of ${key} to review it`,
                  }),
            command: `gh pr list --repo ${key}`,
            listedAt: new Date().toISOString(),
            unsized: 0,
            requests,
          })
        : Response.json({ error: requests.error }, { status: requests.status })
    }
    if (url.pathname === '/api/home/projects')
      return Response.json({ ...projects, favorites })
    if (url.pathname === '/api/home/across') {
      const which = url.searchParams.get('which') === 'mine' ? 'mine' : 'assigned'
      return Response.json({
        which,
        listedAt: new Date().toISOString(),
        commands: [`gh api search/issues?q=${which}`],
        requests: across[which],
        refused: [],
      } satisfies AcrossPayload)
    }
    if (url.pathname === '/api/home/favorite') {
      if (favorite)
        return Response.json({ error: favorite.error }, { status: favorite.status })
      const asked = typeof body === 'object' && body !== null ? body : {}
      const key = 'key' in asked && typeof asked.key === 'string' ? asked.key : ''
      const on = 'on' in asked && asked.on === true
      favorites = on
        ? [...favorites.filter((one) => one !== key), key]
        : favorites.filter((one) => one !== key)
      return Response.json({ favorites })
    }
    if (url.pathname === '/api/home/pick' && method === 'GET')
      return Response.json(host.length > 1 ? host.shift() : host[0])
    if (url.pathname === '/api/home/pick')
      return Response.json(pick.body, { status: pick.status })
    if (url.pathname === '/api/home/trust' && trust)
      return Response.json(trust.body, { status: trust.status })
    if (url.pathname === '/api/home/lenses' && lenses) return Response.json(lenses)
    const asked = typeof body === 'object' && body !== null ? body : {}
    const askedKey = 'key' in asked && typeof asked.key === 'string' ? asked.key : ''
    const folder = 'folder' in asked ? String(asked.folder) : ''
    if (url.pathname === '/api/home/checkout') {
      const check = choose?.folders?.[folder] ?? {
        ok: false,
        said: `${folder} is not there`,
      }
      if (!check.ok || !('keep' in asked) || asked.keep !== true)
        return Response.json(check)
      kept[askedKey] = check.dir
      return Response.json({ ...check, kept: true })
    }
    if (url.pathname === '/api/home/clone') {
      const clone = nextClone()
      const key = method === 'POST' ? askedKey : (url.searchParams.get('project') ?? '')
      if (clone?.state === 'done') kept[key] = clone.dir
      return Response.json(method === 'POST' ? { clone } : { clone: clone ?? null }, {
        status: method === 'POST' ? 202 : 200,
      })
    }
    if (url.pathname === '/api/home/checkouts' && choose?.listing)
      return Response.json(choose.listing)
    if (url.pathname === '/api/home/cache/clean')
      return Response.json({
        removed: [{ key: 'github.com/shop/old', dir: '/c/old', bytes: 2048 }],
        unforgotten: [],
        failed: [],
      })
    return Response.json({ error: 'not found' }, { status: 404 })
  })
  vi.stubGlobal('fetch', fetch)
  return sent
}

/** A promise held until `release`: a list that answers late. */
function gate() {
  const held: { release: () => void } = { release: () => {} }
  const until = new Promise<void>((resolve) => {
    held.release = resolve
  })
  return { until, release: () => held.release() }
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
  expect(ageOf('2025-12-02T12:00:00Z', now)).toBe('12 mo')
  expect(ageOf('2022-12-02T12:00:00Z', now)).toBe('4 y')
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
    within(panel).getByText(
      /It runs in a Claude Code session in the background, in this project, on your subscription; a Claude Code with no background sessions opens a terminal instead\./,
    ),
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

test('handed to the host, a pick holds its request until the host answers: served, then ready', async () => {
  const answer: PickAnswer = {
    started: 'review',
    via: 'host',
    pick: '1797446442953-0a1b2c3d',
    command: '/tranchant review x',
  }
  const sent = fakeHome({ ...HOME, standalone: true }, [PR], {
    pick: { status: 202, body: answer },
    host: [
      { waiting: true },
      { served: true, review: '/s/reviews/r1', said: 'Reviewing with 4 lenses.' },
    ],
  })
  render(<HomeView />)
  await openNow()
  const panel = await screen.findByRole('complementary', { name: '#12 Cart totals' })
  const start = within(panel).getByRole<HTMLButtonElement>('button', {
    name: 'Start the review',
  })
  fireEvent.click(start)
  expect(
    await within(panel).findByText(/^Handed to the Claude Code session that runs/),
  ).toBeTruthy()
  expect(start.disabled).toBe(true)
  expect(
    await within(panel).findByText('Ready: Reviewing with 4 lenses.', undefined, {
      timeout: 3000,
    }),
  ).toBeTruthy()
  expect(
    sent.some(
      (one) =>
        one.method === 'GET' &&
        one.path ===
          `/api/home/pick?url=${encodeURIComponent(PR.url)}&id=1797446442953-0a1b2c3d`,
    ),
  ).toBe(true)
})

test('a review its host serves opens where the app shows it; a pick with nowhere to open stays said', async () => {
  const assign = vi.fn()
  vi.stubGlobal('location', { hash: '', assign })
  fakeHome({ ...HOME, standalone: true }, [PR], {
    pick: {
      status: 202,
      body: { started: 'review', via: 'host', pick: '1-0a1b2c3d', command: '' },
    },
    host: [
      {
        served: true,
        review: '/s/h/reviews/r1',
        said: 'Reviewing.',
        open: 'http://localhost:4100/reviews/r1/',
      },
    ],
  })
  render(<HomeView />)
  await openNow()
  const panel = await screen.findByRole('complementary', { name: '#12 Cart totals' })
  expect(within(panel).getByText(/then the\s+review opens here/)).toBeTruthy()
  fireEvent.click(within(panel).getByRole('button', { name: 'Start the review' }))
  await waitFor(() =>
    expect(assign.mock.calls).toEqual([['http://localhost:4100/reviews/r1/']]),
  )
  // Said while the review's page loads, the spinner beside it.
  const opening = within(panel).getByText(/Ready: Reviewing\. Opening it…/)
  expect(opening.querySelector('.tr-spinner')).toBeTruthy()
})

test('a host that refused says why on the panel, and the request can be picked again', async () => {
  fakeHome({ ...HOME, standalone: true }, [PR], {
    pick: {
      status: 202,
      body: { started: 'review', via: 'host', pick: '1-0a1b2c3d', command: '' },
    },
    host: [{ refused: true, said: 'this session would bill the API' }],
  })
  render(<HomeView />)
  await openNow()
  const panel = await screen.findByRole('complementary', { name: '#12 Cart totals' })
  fireEvent.click(within(panel).getByRole('button', { name: 'Start the review' }))
  expect(await within(panel).findByText('this session would bill the API')).toBeTruthy()
  expect(
    within(panel).getByRole<HTMLButtonElement>('button', { name: 'Start the review' })
      .disabled,
  ).toBe(false)
})

test('a folder never trusted offers Trust this folder, a terminal running Claude Code there', async () => {
  const sent = fakeHome({ ...HOME, standalone: true }, [PR], {
    pick: {
      status: 409,
      body: {
        error: 'Claude Code has not been trusted in /repo/web yet',
        trust: '/repo/web',
      },
    },
    trust: {
      status: 200,
      body: { terminal: 'Terminal', command: "cd '/repo/web' && claude" },
    },
  })
  render(<HomeView />)
  await openNow()
  const panel = await screen.findByRole('complementary', { name: '#12 Cart totals' })
  fireEvent.click(within(panel).getByRole('button', { name: 'Start the review' }))
  fireEvent.click(await within(panel).findByRole('button', { name: 'Trust this folder' }))
  expect(
    await within(panel).findByText(/^Claude Code opened in Terminal, in \/repo\/web/),
  ).toBeTruthy()
  expect(sent.find((one) => one.path === '/api/home/trust')?.body).toEqual({
    url: PR.url,
  })
})

test('the terminal named: before the pick, and once it opened', async () => {
  const answer: PickAnswer = {
    started: 'review',
    via: 'terminal',
    terminal: 'gnome-terminal',
    command: 'claude',
  }
  fakeHome({ ...HOME, standalone: true, terminal: { name: 'gnome-terminal' } }, [PR], {
    pick: { status: 202, body: answer },
  })
  render(<HomeView />)
  await openNow()
  const panel = await screen.findByRole('complementary', { name: '#12 Cart totals' })
  expect(
    within(panel).getByText(/opens a terminal instead: gnome-terminal\./),
  ).toBeTruthy()
  fireEvent.click(within(panel).getByRole('button', { name: 'Start the review' }))
  expect(
    await within(panel).findByText(/^Opened in gnome-terminal, running Claude Code/),
  ).toBeTruthy()
})

test('no terminal found: what was looked for, the line to copy, and where to name one', async () => {
  const line =
    "cd '/u/web' && env -u ANTHROPIC_API_KEY -u ANTHROPIC_AUTH_TOKEN claude '/tranchant review x'"
  fakeHome(
    { ...HOME, standalone: true, terminal: { none: '$TERMINAL is not set' } },
    [PR],
    {
      pick: {
        status: 502,
        body: {
          error: 'No terminal found on this machine: $TERMINAL is not set',
          command: line,
          none: true,
          settings: '/u/.config/tranchant/settings.json',
        },
      },
    },
  )
  const writeText = vi.fn(() => Promise.resolve())
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  })
  render(<HomeView />)
  await openNow()
  const panel = await screen.findByRole('complementary', { name: '#12 Cart totals' })
  // Said before the pick: the server knew already.
  expect(
    within(panel).getByText(
      /opens a terminal instead, and none is found on this machine: \$TERMINAL is not set\./,
    ),
  ).toBeTruthy()
  fireEvent.click(within(panel).getByRole('button', { name: 'Start the review' }))
  expect(
    await within(panel).findByText(
      'No terminal found on this machine: $TERMINAL is not set',
    ),
  ).toBeTruthy()
  expect(within(panel).getByText('Paste this in a terminal of your own:')).toBeTruthy()
  expect(within(panel).getByText(line)).toBeTruthy()
  expect(within(panel).getByText(/\/u\/\.config\/tranchant\/settings\.json/)).toBeTruthy()
  fireEvent.click(within(panel).getByRole('button', { name: 'Copy' }))
  expect(writeText).toHaveBeenCalledWith(line)
  expect(await within(panel).findByRole('button', { name: 'Copied' })).toBeTruthy()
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

test('the projects are sorted favorites first, then what waits for the user; a favorite the lists left out still shows', () => {
  const waiting = countByProject(ACROSS.assigned)
  const { favorites, rest } = sectionsOf(
    PROJECTS.projects,
    PROJECTS.hosts,
    ['gitlab.com/team/infra', 'github.com/gone/away', 'bitbucket.org/x/y'],
    waiting,
  )
  expect(favorites.map((one) => one.key)).toEqual([
    'gitlab.com/team/infra',
    'github.com/gone/away',
  ])
  expect(rest.map((one) => one.key)).toEqual([
    'github.com/shop/api',
    'github.com/shop/web',
    'github.com/shop/docs',
  ])
  expect(projectOfKey('github.com/gone/away', [], PROJECTS.hosts)).toMatchObject({
    tool: 'gh',
    path: 'gone/away',
  })
})

test('outside a project, the opening lists the projects, and the app opens on them: favorites first, a star adds one', async () => {
  const { forge: _forge, ...noForge } = HOME
  const sent = fakeHome({
    ...noForge,
    project: '/tmp/notes',
    reason: '/tmp/notes is not a git checkout',
    logins: [
      { tool: 'gh', host: 'github.com', ok: true, who: 'kev' },
      { tool: 'glab', host: 'gitlab.com', ok: true, who: 'kev' },
    ],
  })
  render(<HomeView />)
  expect(await screen.findByText('Where you are · /tmp/notes')).toBeTruthy()
  expect(
    screen.getByText('/tmp/notes is not a git checkout: your projects instead'),
  ).toBeTruthy()
  expect(await screen.findByText('4 projects you reach')).toBeTruthy()
  await openNow()
  expect(screen.getByRole('heading', { level: 1, name: 'Your projects' })).toBeTruthy()
  // The folder once: the reason after it, not the folder again nor `not a project`.
  expect(screen.getByText('/tmp/notes').textContent).toBe('/tmp/notes')
  expect(screen.getByText('is not a git checkout')).toBeTruthy()
  const favorites = screen.getByRole('list', { name: 'Favorites' })
  expect(within(favorites).getByText('infra')).toBeTruthy()
  const rest = screen.getByRole('list', { name: 'Every project you can reach' })
  // shop/api has a request waiting: it comes first.
  expect(within(rest).getAllByRole('listitem')[0]?.textContent).toMatch(
    /shop\/api.*1 for you/,
  )
  expect(screen.getByRole('tab', { name: /Assigned to me 2/ })).toBeTruthy()
  expect(screen.getByRole('tab', { name: /Mine 1/ })).toBeTruthy()
  // Both hosts listed: the host filter, and each project's host.
  fireEvent.click(screen.getByRole('button', { name: 'gitlab.com' }))
  expect(screen.queryByRole('list', { name: 'Every project you can reach' })).toBeNull()
  expect(screen.getByRole('tab', { name: /Assigned to me 1/ })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Every host' }))

  fireEvent.click(
    within(screen.getByRole('list', { name: 'Every project you can reach' })).getByRole(
      'button',
      { name: 'Add shop/docs to favorites' },
    ),
  )
  await within(screen.getByRole('list', { name: 'Favorites' })).findByText('docs')
  expect(sent.find((one) => one.path === '/api/home/favorite')?.body).toEqual({
    key: 'github.com/shop/docs',
    on: true,
  })
  expect(sent.some((one) => one.path === '/api/home/requests')).toBe(false)
})

test('the first time, with no favorite, one line says what the star does', async () => {
  const { forge: _forge, ...noForge } = HOME
  fakeHome({ ...noForge, project: '/tmp/notes', reason: 'no project' }, [PR], {
    projects: { ...PROJECTS, favorites: [] },
  })
  render(<HomeView />)
  await openNow()
  expect(
    await screen.findByText(/Star a project to keep it here, on top, the next time/),
  ).toBeTruthy()
})

test('Assigned to me lists across projects; a pick opens its project’s list, which says it has no checkout here', async () => {
  const { forge: _forge, ...noForge } = HOME
  const sent = fakeHome({ ...noForge, project: '/tmp/notes', reason: 'no project' }, [
    { ...PR, url: 'https://github.com/shop/api/pull/3', number: 3, title: 'Rate limits' },
  ])
  render(<HomeView />)
  await openNow()
  fireEvent.click(screen.getByRole('tab', { name: /Assigned to me/ }))
  const list = await screen.findByRole('list', { name: 'Waiting for you' })
  expect(within(list).getAllByRole('listitem')).toHaveLength(2)
  expect(within(list).getAllByRole('listitem')[1]?.textContent).toMatch(
    /!9.*Tag the buckets.*gitlab.com\/team\/infra.*assigned to you/,
  )
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'rate' } })
  const panel = screen.getByRole('complementary', { name: 'Rate limits' })
  fireEvent.click(within(panel).getByRole('button', { name: 'Open in api' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'shop/api' })).toBeTruthy()
  expect(
    sent.some((one) => one.path === '/api/home/requests?project=github.com%2Fshop%2Fapi'),
  ).toBe(true)
  const picked = await screen.findByRole('complementary', { name: '#3 Rate limits' })
  expect(within(picked).getByText('No checkout of shop/api to review in')).toBeTruthy()
  expect(within(picked).queryByRole('button', { name: 'Start the review' })).toBeNull()
  // Back to the projects, on the tab and the filter it left.
  fireEvent.click(screen.getByRole('button', { name: '‹ Your projects' }))
  expect(
    screen.getByRole('tab', { name: /Assigned to me/ }).getAttribute('aria-selected'),
  ).toBe('true')
  expect(screen.getByRole<HTMLInputElement>('searchbox').value).toBe('rate')
  expect(
    within(screen.getByRole('list', { name: 'Waiting for you' })).getAllByRole(
      'listitem',
    ),
  ).toHaveLength(1)
})

test('a host with more projects than the app asks of it: the Projects tab says some may be missing', async () => {
  const { forge: _forge, ...noForge } = HOME
  fakeHome({ ...noForge, project: '/tmp/notes', reason: 'no project' }, [PR], {
    projects: { ...PROJECTS, partial: true },
  })
  render(<HomeView />)
  await openNow()
  expect(
    await screen.findByText(/A host has more projects than the 500 asked of it/),
  ).toBeTruthy()
})

test('in the app, another project with a checkout offers its review; its header names it while its list loads', async () => {
  const { forge: _forge, ...noForge } = HOME
  const { until, release } = gate()
  fakeHome(
    { ...noForge, standalone: true, project: '/tmp/notes', reason: 'no project' },
    [
      {
        ...PR,
        url: 'https://github.com/shop/api/pull/3',
        number: 3,
        title: 'Rate limits',
      },
    ],
    {
      checkouts: { 'github.com/shop/api': '/repo/api' },
      held: { key: 'github.com/shop/api', until },
    },
  )
  render(<HomeView />)
  await openNow()
  fireEvent.click(screen.getByRole('tab', { name: /Assigned to me/ }))
  const panel = await screen.findByRole('complementary', { name: 'Rate limits' })
  fireEvent.click(within(panel).getByRole('button', { name: 'Open in api' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'shop/api' })).toBeTruthy()
  expect(screen.getByText('Listing…')).toBeTruthy()
  release()
  const picked = await screen.findByRole('complementary', { name: '#3 Rate limits' })
  expect(within(picked).getByRole('button', { name: 'Start the review' })).toBeTruthy()
  expect(screen.getByText('/repo/api')).toBeTruthy()
})

test('a list asked before another, answering after it, is dropped', async () => {
  const { forge: _forge, ...noForge } = HOME
  const { until, release } = gate()
  fakeHome({ ...noForge, project: '/tmp/notes', reason: 'no project' }, [PR], {
    held: { key: 'github.com/shop/docs', until },
  })
  render(<HomeView />)
  await openNow()
  const rest = screen.getByRole('list', { name: 'Every project you can reach' })
  fireEvent.click(within(rest).getByText('docs'))
  fireEvent.click(screen.getByRole('button', { name: 'Open its pull requests' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'shop/docs' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '‹ Your projects' }))
  fireEvent.click(
    within(screen.getByRole('list', { name: 'Favorites' })).getByText('infra'),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Open its merge requests' }))
  expect(await screen.findByText('gh pr list --repo gitlab.com/team/infra')).toBeTruthy()
  release()
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(screen.getByRole('heading', { level: 1, name: 'team/infra' })).toBeTruthy()
  expect(screen.queryByText('gh pr list --repo github.com/shop/docs')).toBeNull()
})

test('a favorite that cannot be kept says why', async () => {
  fakeHome(HOME, [PR], {
    favorite: { status: 409, error: '/cfg/projects.json is not version 1' },
  })
  render(<HomeView />)
  await openNow()
  fireEvent.click(
    await screen.findByRole('button', { name: 'Add shop/web to favorites' }),
  )
  expect(
    await screen.findByText(
      'The favorites and checkouts cannot be kept: /cfg/projects.json is not version 1',
    ),
  ).toBeTruthy()
})

test('in a project, its header star adds it to the favorites; nothing assigned here points to the other projects', async () => {
  const sent = fakeHome(HOME, [OTHER])
  render(<HomeView />)
  await openNow()
  fireEvent.click(
    await screen.findByRole('button', { name: 'Add shop/web to favorites' }),
  )
  expect(
    await screen.findByRole('button', { name: 'Remove shop/web from favorites' }),
  ).toBeTruthy()
  expect(sent.find((one) => one.path === '/api/home/favorite')?.body).toEqual({
    key: 'github.com/shop/web',
    on: true,
  })
  fireEvent.click(screen.getByRole('button', { name: /^Assigned to me/ }))
  expect(screen.getByText('Nothing waits for you here.')).toBeTruthy()
  fireEvent.click(
    screen.getByRole('button', { name: 'See what waits for you on other projects' }),
  )
  expect(await screen.findByRole('list', { name: 'Waiting for you' })).toBeTruthy()
})

test('the project’s CLI is not there but the other is logged in: its projects are offered instead', async () => {
  fakeHome({
    ...HOME,
    logins: [
      { tool: 'gh', host: 'github.com', ok: false, ran: false, said: 'gh: not found' },
      { tool: 'glab', host: 'gitlab.com', ok: true, who: 'kev' },
    ],
  })
  render(<HomeView />)
  const fix = await screen.findByRole('alert')
  fireEvent.click(
    within(fix).getByRole('button', { name: 'Your gitlab.com projects, with glab' }),
  )
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Your projects' }),
  ).toBeTruthy()
  expect(await screen.findByRole('list', { name: 'Favorites' })).toBeTruthy()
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
    project: 'gitlab.com/shop/web',
    path: 'shop/web',
    host: 'gitlab.com',
    web: 'https://gitlab.com/shop/web',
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

/** The app outside a project, a request of shop/api picked from Assigned to me: its list, with no checkout of it here. */
async function noCheckoutOfApi(
  choose: NonNullable<NonNullable<Parameters<typeof fakeHome>[2]>['choose']>,
  extra: Partial<Request> = {},
) {
  const { forge: _forge, ...noForge } = HOME
  const sent = fakeHome(
    { ...noForge, standalone: true, project: '/tmp/notes', reason: 'no project' },
    [
      {
        ...PR,
        url: 'https://github.com/shop/api/pull/3',
        number: 3,
        title: 'Rate limits',
        ...extra,
      },
    ],
    {
      choose,
      pick: {
        status: 202,
        body: { started: 'review', via: 'terminal', command: 'claude' },
      },
    },
  )
  render(<HomeView />)
  await openNow()
  fireEvent.click(screen.getByRole('tab', { name: /Assigned to me/ }))
  const across = await screen.findByRole('complementary', { name: 'Rate limits' })
  fireEvent.click(within(across).getByRole('button', { name: 'Open in api' }))
  const panel = await screen.findByRole('complementary', { name: '#3 Rate limits' })
  expect(within(panel).getByText('No checkout of shop/api on this machine')).toBeTruthy()
  return { sent, panel }
}

test('in the app, a project with no checkout asks once: a folder, checked as it is typed, kept, then its review starts', async () => {
  const { sent, panel } = await noCheckoutOfApi({
    cache: '/c/clones/github.com/shop/api',
    folders: {
      '~/dev/old': {
        ok: false,
        said: '/u/dev/old is a clone of github.com/shop/legacy, not of github.com/shop/api.',
      },
      '~/dev/api': { ok: true, dir: '/u/dev/api' },
    },
  })
  const go = within(panel).getByRole('button', { name: 'Remember and continue' })
  expect(go).toHaveProperty('disabled', true)
  const field = within(panel).getByLabelText('Folder of the checkout')
  fireEvent.change(field, { target: { value: '~/dev/old' } })
  expect(
    await within(panel).findByText(/is a clone of github.com\/shop\/legacy/),
  ).toBeTruthy()
  expect(field.getAttribute('aria-invalid')).toBe('true')
  expect(go).toHaveProperty('disabled', true)
  fireEvent.change(field, { target: { value: '~/dev/api' } })
  expect(
    await within(panel).findByText(/A clone of this project, at \/u\/dev\/api/),
  ).toBeTruthy()
  fireEvent.click(within(panel).getByRole('button', { name: 'Remember and continue' }))
  expect(await screen.findByText('/u/dev/api')).toBeTruthy()
  await vi.waitFor(() =>
    expect(sent.findLast((one) => one.path === '/api/home/pick')?.body).toEqual({
      url: 'https://github.com/shop/api/pull/3',
      action: 'review',
    }),
  )
  expect(
    sent.find(
      (one) =>
        one.path === '/api/home/checkout' &&
        typeof one.body === 'object' &&
        one.body !== null &&
        'keep' in one.body &&
        one.body.keep === true,
    ),
  ).toBeTruthy()
})

test('in the app, a clone into the cache shows its progress, says how to mend a refused SSH key, and once made starts the review', async () => {
  const { sent, panel } = await noCheckoutOfApi({
    cache: '/c/clones/github.com/shop/api',
    clones: [
      {
        state: 'cloning',
        command:
          'gh repo clone shop/api /c/clones/github.com/shop/api -- --filter=blob:none',
        phase: 'Receiving objects',
        percent: 38,
      },
      {
        state: 'failed',
        command: 'gh repo clone shop/api',
        said: 'git@github.com: Permission denied (publickey).',
        hint: {
          said: 'gh lists the project with its own login, but git clones over SSH.',
          command: 'gh config set git_protocol https --host github.com',
        },
      },
      { state: 'done', dir: '/c/clones/github.com/shop/api' },
    ],
  })
  fireEvent.click(
    within(panel).getByRole('radio', { name: /Clone it into Tranchant’s cache/ }),
  )
  expect(within(panel).getByText('/c/clones/github.com/shop/api')).toBeTruthy()
  fireEvent.click(within(panel).getByRole('button', { name: 'Clone and continue' }))
  expect(await within(panel).findByText('receiving objects · 38%')).toBeTruthy()
  expect(within(panel).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('38')
  expect(within(panel).getByRole('button', { name: 'Cancel the clone' })).toBeTruthy()
  const failed = await within(panel).findByRole('alert', {}, { timeout: 3000 })
  expect(failed.textContent).toMatch(/Permission denied \(publickey\)/)
  expect(
    within(failed).getByText('gh config set git_protocol https --host github.com'),
  ).toBeTruthy()
  fireEvent.click(within(panel).getByRole('button', { name: 'Try the clone again' }))
  expect(await screen.findByText('/c/clones/github.com/shop/api')).toBeTruthy()
  await vi.waitFor(() =>
    expect(sent.some((one) => one.path === '/api/home/pick')).toBe(true),
  )
})

test('Checkouts and cache lists the checkouts and the clones, their size and last use; Clean now removes those past the rule', async () => {
  const listing: CheckoutsPayload = {
    clonesDir: '/c/clones',
    unusedDays: 30,
    standalone: true,
    checkouts: [
      { key: 'github.com/shop/api', dir: '/c/clones/github.com/shop/api', cached: true },
      { key: 'github.com/shop/web', dir: '/repo/web', cached: false },
    ],
    cache: [
      {
        key: 'github.com/shop/old',
        dir: '/c/clones/github.com/shop/old',
        bytes: 2048,
        usedAt: '2026-10-01T10:00:00Z',
        stale: true,
      },
      {
        key: 'github.com/shop/api',
        dir: '/c/clones/github.com/shop/api',
        bytes: 3 * 1024 * 1024,
        usedAt: new Date().toISOString(),
        stale: false,
      },
    ],
  }
  const sent = fakeHome({ ...HOME, standalone: true }, [PR], {
    choose: { cache: '', listing },
  })
  render(<HomeView />)
  await openNow()
  fireEvent.click(await screen.findByRole('button', { name: 'Checkouts and cache' }))
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Checkouts and cache' }),
  ).toBeTruthy()
  const checkouts = await screen.findByRole('list', { name: 'Checkouts' })
  expect(within(checkouts).getAllByRole('listitem')[0]?.textContent).toMatch(
    /in the cache/,
  )
  const cache = screen.getByRole('list', { name: 'What the cache holds' })
  expect(within(cache).getAllByRole('listitem')[0]?.getAttribute('data-stale')).toBe(
    'true',
  )
  expect(within(cache).getAllByRole('listitem')[1]?.textContent).toMatch(
    /3\.0 MB.*last used just now/,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Clean now · 1 past the rule' }))
  expect(
    await screen.findByText('Removed github.com/shop/old, freed 2.0 KB.'),
  ).toBeTruthy()
  expect(sent.some((one) => one.path === '/api/home/cache/clean')).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: '‹ Back' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'shop/web' })).toBeTruthy()
  expect(bytesText(1536 * 1024 * 1024)).toBe('1.5 GB')
})

test('a checkout kept for a request reviewed there already starts no review: its review opens instead', async () => {
  const { sent, panel } = await noCheckoutOfApi(
    {
      cache: '/c/clones/github.com/shop/api',
      folders: { '/u/dev/api': { ok: true, dir: '/u/dev/api' } },
    },
    { review: { status: 'complete', createdAt: '2026-12-02T12:00:00Z' } },
  )
  fireEvent.change(within(panel).getByLabelText('Folder of the checkout'), {
    target: { value: '/u/dev/api' },
  })
  expect(await within(panel).findByText(/A clone of this project/)).toBeTruthy()
  fireEvent.click(within(panel).getByRole('button', { name: 'Remember and continue' }))
  expect(await screen.findByRole('button', { name: 'Open the review' })).toBeTruthy()
  expect(sent.some((one) => one.path === '/api/home/pick')).toBe(false)
})

test('the session has no Checkouts and cache: only the app changes them', async () => {
  fakeHome(HOME, [PR])
  render(<HomeView />)
  await openNow()
  expect(await screen.findByRole('heading', { level: 1, name: 'shop/web' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Checkouts and cache' })).toBeNull()
})

test('a review that read an older head offers the new one; a head under review is held, and reviewed again anyway', async () => {
  const reviewed: Request = {
    ...PR,
    head: 'b'.repeat(40),
    review: { status: 'complete', createdAt: PR.createdAt, headSha: 'a'.repeat(40) },
  }
  const sent = fakeHome(HOME, [reviewed], {
    pick: {
      status: 409,
      body: {
        error: `a review of ${PR.url} at bbbbbbb is not settled yet`,
        stop: {
          kind: 'held',
          worktree: '/c/worktrees/web-12',
          review: '/s/reviews/r1',
          headSha: 'b'.repeat(40),
        },
      },
    },
  })
  render(<HomeView />)
  await openNow()
  const panel = await screen.findByRole('complementary', { name: '#12 Cart totals' })
  expect(within(panel).getByText(/Commits landed since/)).toBeTruthy()
  fireEvent.click(within(panel).getByRole('button', { name: 'Review the new head' }))
  const box = await within(panel).findByRole('status', { name: 'Its worktree' })
  expect(within(box).getByText('#12 at bbbbbbb is already under review')).toBeTruthy()
  expect(
    within(box).queryByRole('button', { name: 'Review it in a worktree of its own' }),
  ).toBeNull()
  fireEvent.click(within(box).getByRole('button', { name: 'Review it again anyway' }))
  await vi.waitFor(() =>
    expect(sent.findLast((one) => one.path === '/api/home/pick')?.body).toEqual({
      url: PR.url,
      action: 'review',
      again: true,
    }),
  )
  const opens = await within(panel).findByRole('button', { name: 'Open that review' })
  await vi.waitFor(() => expect(opens.hasAttribute('disabled')).toBe(false))
  fireEvent.click(opens)
  await vi.waitFor(() =>
    expect(sent.findLast((one) => one.path === '/api/home/pick')?.body).toEqual({
      url: PR.url,
      action: 'open',
      review: '/s/reviews/r1',
    }),
  )
})

test('an earlier review of another head offers its worktree replaced, or a worktree of its own', async () => {
  const sent = fakeHome(HOME, [PR], {
    pick: {
      status: 409,
      body: {
        error: '/c/worktrees/web-12 holds an earlier review of the request, not settled',
        stop: {
          kind: 'taken',
          worktree: '/c/worktrees/web-12',
          review: '/s/reviews/r1',
          headSha: 'a'.repeat(40),
          command: 'git -C /c/web worktree remove /c/worktrees/web-12',
        },
      },
    },
  })
  render(<HomeView />)
  await openNow()
  const panel = await screen.findByRole('complementary', { name: '#12 Cart totals' })
  fireEvent.click(within(panel).getByRole('button', { name: 'Start the review' }))
  const box = await within(panel).findByRole('alert', { name: 'Its worktree' })
  expect(within(box).getByText('A worktree of #12 is still there')).toBeTruthy()
  expect(within(box).getByText(/A worktree of its own keeps both reviews/)).toBeTruthy()
  expect(
    within(box).getByRole('button', { name: 'Replace its worktree and continue' }),
  ).toBeTruthy()
  fireEvent.click(
    within(box).getByRole('button', { name: 'Review it in a worktree of its own' }),
  )
  await vi.waitFor(() =>
    expect(sent.findLast((one) => one.path === '/api/home/pick')?.body).toEqual({
      url: PR.url,
      action: 'review',
      again: true,
    }),
  )
})

test('a worktree that holds work says so, and offers no replace', async () => {
  const sent = fakeHome(HOME, [PR], {
    pick: {
      status: 409,
      body: {
        error: '/c/worktrees/web-12 is kept, its HEAD moved since it was made',
        stop: {
          kind: 'work',
          worktree: '/c/worktrees/web-12',
          command: 'git -C /c/worktrees/web-12 status',
        },
      },
    },
  })
  render(<HomeView />)
  await openNow()
  const panel = await screen.findByRole('complementary', { name: '#12 Cart totals' })
  fireEvent.click(within(panel).getByRole('button', { name: 'Start the review' }))
  const box = await within(panel).findByRole('alert', { name: 'Its worktree' })
  expect(within(box).getByText('The worktree of #12 holds work')).toBeTruthy()
  expect(within(box).getByText('git -C /c/worktrees/web-12 status')).toBeTruthy()
  expect(within(box).queryByRole('button', { name: /Replace/ })).toBeNull()
  expect(within(box).queryByRole('button', { name: /worktree of its own/ })).toBeNull()
  expect(sent.filter((one) => one.path === '/api/home/pick')).toHaveLength(1)
})

/** Thirteen lenses on, the default group backend, and a process. */
const LENSES: LensesPayload = {
  default: 'backend',
  every: {
    lenses: [
      'abac',
      'money',
      'conventions',
      'react-hooks',
      'correctness',
      'types',
      'accessibility',
      'security',
      'tests',
      'bugs',
      'silent-failures',
      'performance',
      'docs',
    ],
    estimate: { tokens: 1_400_000, reviews: 6, missing: ['abac'] },
  },
  groups: [
    {
      name: 'backend',
      scope: 'local',
      lenses: ['abac', 'money', 'sql'],
      estimate: { tokens: 900_000, reviews: 4, missing: [] },
    },
    {
      name: 'team-review',
      scope: 'global',
      lenses: [],
      stages: ['Scope the change', 'Security pass'],
      estimate: null,
    },
  ],
  files: 4,
}

test('the panel picks the lenses before Start: the default group, every lens that is on, or a process, each with its estimate', async () => {
  const sent = fakeHome(HOME, [PR], { lenses: LENSES })
  render(<HomeView />)
  await openNow()
  const panel = await screen.findByRole('complementary', { name: '#12 Cart totals' })
  const select = await within(panel).findByRole<HTMLSelectElement>('combobox', {
    name: 'Lenses',
  })
  expect(
    sent.some((one) => one.path === `/api/home/lenses?url=${encodeURIComponent(PR.url)}`),
  ).toBe(true)
  // The default group first, its lenses and its estimate, the command carrying it.
  expect(select.value).toBe('backend')
  expect(
    within(select).getByRole('option', { name: 'backend · 3 lenses, the default group' }),
  ).toBeTruthy()
  const running = within(panel).getByRole('list', { name: 'The lenses that run' })
  expect(
    within(running)
      .getAllByRole('listitem')
      .map((one) => one.textContent),
  ).toEqual(['abac', 'money', 'sql'])
  expect(within(panel).getByText('≈ 900k tokens')).toBeTruthy()
  expect(
    within(panel).getByText(
      'From 4 past reviews of this project with these lenses, scaled to this change’s size.',
    ),
  ).toBeTruthy()
  expect(
    within(panel).getByText(`Same as /tranchant review ${PR.url} --group backend`),
  ).toBeTruthy()

  // Every lens that is on: past the default, said as such; 13 reviewers, a group runs fewer.
  fireEvent.change(select, { target: { value: '' } })
  expect(within(panel).getByText('≈ 1.40M tokens')).toBeTruthy()
  expect(
    within(panel).getByText(/Not counted, no past run of them here: abac\./),
  ).toBeTruthy()
  expect(
    within(panel).getByText(/13 reviewers at once\. A group runs fewer/),
  ).toBeTruthy()
  expect(
    within(panel).getByText(`Same as /tranchant review ${PR.url} --no-group`),
  ).toBeTruthy()

  // A process: its stages, and no estimate yet.
  fireEvent.change(select, { target: { value: 'team-review' } })
  const stages = within(panel).getByRole('list', { name: 'Its stages' })
  expect(within(stages).getAllByRole('listitem')).toHaveLength(2)
  expect(
    within(panel).getByText(
      'No estimate yet: this project has no past review with this process. The first one gives it.',
    ),
  ).toBeTruthy()
  fireEvent.click(within(panel).getByRole('button', { name: 'Start the review' }))
  await vi.waitFor(() =>
    expect(sent.findLast((one) => one.path === '/api/home/pick')?.body).toEqual({
      url: PR.url,
      action: 'review',
      group: 'team-review',
    }),
  )
})

test('with no default group, every lens that is on says no flag; lenses that cannot be read leave the review as the project sets it', async () => {
  const sent = fakeHome(HOME, [PR], { lenses: { ...LENSES, default: null } })
  render(<HomeView />)
  await openNow()
  const panel = await screen.findByRole('complementary', { name: '#12 Cart totals' })
  const select = await within(panel).findByRole<HTMLSelectElement>('combobox', {
    name: 'Lenses',
  })
  expect(select.value).toBe('')
  expect(within(panel).getByText(`Same as /tranchant review ${PR.url}`)).toBeTruthy()
  fireEvent.click(within(panel).getByRole('button', { name: 'Start the review' }))
  await vi.waitFor(() =>
    expect(sent.findLast((one) => one.path === '/api/home/pick')?.body).toEqual({
      url: PR.url,
      action: 'review',
    }),
  )
})

test('lenses the server cannot read say so, and Start runs what the project sets', async () => {
  fakeHome(HOME, [PR])
  render(<HomeView />)
  await openNow()
  const panel = await screen.findByRole('complementary', { name: '#12 Cart totals' })
  expect(
    await within(panel).findByText(/The lenses cannot be read here \(not found\)/),
  ).toBeTruthy()
  expect(within(panel).queryByRole('combobox', { name: 'Lenses' })).toBeNull()
})

test('every lens that is on, past a default group, sends null; a stop’s Review it again anyway keeps it; problems are said', async () => {
  const sent = fakeHome(HOME, [PR], {
    lenses: { ...LENSES, problems: ['settings: not JSON'] },
    pick: {
      status: 409,
      body: {
        error: `a review of ${PR.url} is not settled yet`,
        stop: { kind: 'held', worktree: '/c/worktrees/web-12', review: '/s/reviews/r1' },
      },
    },
  })
  render(<HomeView />)
  await openNow()
  const panel = await screen.findByRole('complementary', { name: '#12 Cart totals' })
  const select = await within(panel).findByRole<HTMLSelectElement>('combobox', {
    name: 'Lenses',
  })
  expect(within(panel).getByRole('alert').textContent).toBe('settings: not JSON')
  fireEvent.change(select, { target: { value: '' } })
  fireEvent.click(within(panel).getByRole('button', { name: 'Start the review' }))
  await vi.waitFor(() =>
    expect(sent.findLast((one) => one.path === '/api/home/pick')?.body).toEqual({
      url: PR.url,
      action: 'review',
      group: null,
    }),
  )
  const box = await within(panel).findByRole('status', { name: 'Its worktree' })
  fireEvent.click(within(box).getByRole('button', { name: 'Review it again anyway' }))
  await vi.waitFor(() =>
    expect(sent.findLast((one) => one.path === '/api/home/pick')?.body).toEqual({
      url: PR.url,
      action: 'review',
      again: true,
      group: null,
    }),
  )
})

test('the gear opens the Settings, the same page as a review’s, and Back returns to the list', async () => {
  const sent = fakeHome(HOME)
  render(<HomeView />)
  await openNow()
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
  await openNow()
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
  await openNow()
  await screen.findByRole('button', { name: /Cart totals/ })
  const header = document.querySelector<HTMLElement>('.tr-header')
  fireEvent.click(
    within(header!).getByRole('button', { name: /^Switch to (dark|light) theme$/ }),
  )
  expect(
    await screen.findByText(/The change was not kept: settings\.json is not JSON/),
  ).toBeDefined()
})
