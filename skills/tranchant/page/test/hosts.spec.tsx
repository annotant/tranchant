import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { type HostRow, hostWords, startedText, waitingWords } from '../src/home'
import { Hosts } from '../src/Hosts'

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

test('a host on another version offers Start the host again, and says why it cannot yet', async () => {
  const sent = serving([{ ...HOST, outdated: true }], () =>
    Response.json({ error: '2 agent(s) of it run, 3 wait' }, { status: 409 }),
  )
  render(<Hosts />)
  expect(
    await screen.findByText(/It runs tranchant 0\.12\.0, this app 0\.13\.0/),
  ).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Open its session' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Start the host again' }))
  expect(await screen.findByText('2 agent(s) of it run, 3 wait')).toBeTruthy()
  expect(sent[0]?.path).toBe('/api/home/host/restart')
})
