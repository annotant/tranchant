import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import {
  type HostRow,
  hostWords,
  standingWords,
  startedText,
  waitingWords,
} from '../src/home'
import { Hosts } from '../src/Hosts'
import { Update, type UpdatePayload } from '../src/Update'

const HOST: HostRow = {
  checkout: '/work/web',
  name: 'web',
  id: 'abcd1234',
  version: '0.12.0',
  outdated: false,
  blocked: false,
  status: 'busy',
  agents: 2,
  queued: 3,
  reviews: [
    {
      id: 'r1',
      title: 'Add retries',
      running: 2,
      queued: 3,
      open: 'http://localhost:4100/reviews/r1/',
    },
  ],
}

afterEach(() => vi.unstubAllGlobals())

/** A home that answers `hosts`, and each POST as `posted` says. */
function serving(hosts: HostRow[], posted: (path: string) => Response) {
  const sent: { path: string; body: unknown }[] = []
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      sent.push({
        path: input,
        body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
      })
      return Promise.resolve(posted(input))
    }
    return Promise.resolve(Response.json({ version: '0.13.0', hosts }))
  })
  return sent
}

test('what a host does, and what it waits on, in words', () => {
  expect(hostWords(HOST)).toBe('2 agents at work, 3 waiting')
  expect(hostWords({ ...HOST, agents: 1, queued: 0 })).toBe('1 agent at work')
  expect(hostWords({ ...HOST, agents: 0, queued: 0 })).toBe('no agent at work')
  expect(hostWords({ ...HOST, agents: 0, queued: 0, reviews: [] })).toBe('idle')
  expect(waitingWords(HOST)).toBeUndefined()
  expect(
    waitingWords({ ...HOST, status: 'waiting', waitingFor: 'permission prompt' }),
  ).toBe('Waiting for you: a permission.')
  expect(waitingWords({ ...HOST, status: 'waiting', waitingFor: 'input needed' })).toBe(
    'Waiting for you: an input.',
  )
  // The host stopped writing: `claude agents` says it waits.
  expect(waitingWords({ ...HOST, blocked: true })).toBe('Waiting for you in its session.')
})

test('a pick handed to a host opens here; one handed to the session, in a tab', () => {
  const answer = { started: 'review', command: '/tranchant review x' } as const
  expect(startedText({ ...answer, via: 'host' })).toMatch(/opens here once it is ready/)
  expect(startedText({ ...answer, via: 'session' })).toMatch(/opens in a new tab/)
})

test('no host that runs: nothing shown', async () => {
  serving([], () => Response.json({}))
  const { container } = render(<Hosts />)
  await waitFor(() => expect(container.textContent).toBe(''))
})

test('a host that waits is said with Open its session, its reviews linked where the app shows them', async () => {
  const sent = serving(
    [{ ...HOST, status: 'waiting', waitingFor: 'permission prompt' }],
    () => Response.json({ terminal: 'Ghostty' }),
  )
  render(<Hosts />)
  expect(await screen.findByText('web')).toBeTruthy()
  expect(screen.getByText('2 agents at work, 3 waiting')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Add retries' }).getAttribute('href')).toBe(
    'http://localhost:4100/reviews/r1/',
  )
  expect(screen.getByText(/Waiting for you: a permission\./)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Start the host again' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Open its session' }))
  expect(screen.getByRole('img', { name: 'working' })).toBeTruthy()
  expect(await screen.findByText('Its session opened in Ghostty.')).toBeTruthy()
  expect(sent).toEqual([
    { path: '/api/home/host/attach', body: { checkout: '/work/web' } },
  ])
})

test('a host on another version takes no pick: the next review replaces it, or Start the host again does, which says why it cannot yet', async () => {
  const sent = serving([{ ...HOST, outdated: true, standing: 'other' }], () =>
    Response.json({ error: '2 agent(s) of it run, 3 wait' }, { status: 409 }),
  )
  render(<Hosts />)
  expect(
    await screen.findByText(
      'It runs Tranchant 0.12.0, this app 0.13.0: the next review replaces it once its agents ended.',
    ),
  ).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Open its session' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Start the host again' }))
  expect(await screen.findByText('2 agent(s) of it run, 3 wait')).toBeTruthy()
  expect(sent[0]?.path).toBe('/api/home/host/restart')
})

test('why a host is not the app’s own: another version, another plugin loaded, or a newer Tranchant', () => {
  const idle = { ...HOST, outdated: true, agents: 0, queued: 0 }
  expect(standingWords(HOST, '0.13.0')).toBeUndefined()
  expect(standingWords({ ...idle, standing: 'other' }, '0.13.0')).toEqual({
    text: 'It runs Tranchant 0.12.0, this app 0.13.0: the next review replaces it.',
    restart: true,
  })
  expect(
    standingWords({ ...idle, standing: 'foreign', root: '/cache/tranchant' }, '0.13.0'),
  ).toEqual({
    text: 'Its Claude Code loaded Tranchant 0.12.0 from /cache/tranchant, not this app’s 0.13.0: update Claude Code, or uninstall that plugin.',
    restart: true,
  })
  expect(standingWords({ ...idle, standing: 'newer' }, '0.13.0')).toEqual({
    text: 'A newer Tranchant started it: update this app (tranchant update).',
    restart: false,
  })
})

test('Update is offered when npm has a newer release, runs tranchant update, and reloads on the app that replaced this one', async () => {
  const reload = vi.fn()
  vi.stubGlobal('location', { reload })
  let answer: UpdatePayload = { version: '0.13.0', updating: false, latest: '0.14.0' }
  const posted: string[] = []
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      posted.push(input)
      answer = { ...answer, updating: true }
      return Promise.resolve(Response.json({ updating: true }, { status: 202 }))
    }
    return Promise.resolve(Response.json(answer))
  })
  vi.useFakeTimers({ shouldAdvanceTime: true })
  render(<Update />)
  expect(
    await screen.findByText(/Tranchant 0\.14\.0 is out; this app is 0\.13\.0\./),
  ).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Update' }))
  expect(await screen.findByText(/Updating Tranchant to 0\.14\.0/)).toBeTruthy()
  expect(posted).toEqual(['/api/home/update'])
  expect(screen.queryByRole('button', { name: 'Update' })).toBeNull()
  // The new app answers on the same port.
  answer = { version: '0.14.0', updating: false }
  await vi.advanceTimersByTimeAsync(2100)
  await waitFor(() => expect(reload).toHaveBeenCalled())
  vi.useRealTimers()
})

test('no newer release: nothing shown; an update that failed says why, and can be asked again', async () => {
  vi.stubGlobal('fetch', () =>
    Promise.resolve(Response.json({ version: '0.13.0', updating: false })),
  )
  const { container, unmount } = render(<Update />)
  await waitFor(() => expect(container.textContent).toBe(''))
  unmount()
  vi.stubGlobal('fetch', () =>
    Promise.resolve(
      Response.json({
        version: '0.13.0',
        updating: false,
        latest: '0.14.0',
        failed: 'tranchant update exited 1: see /state/apps/update.log',
      }),
    ),
  )
  render(<Update />)
  expect(await screen.findByText(/tranchant update exited 1/)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Update' })).toBeTruthy()
})
