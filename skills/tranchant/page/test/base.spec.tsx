// Where the app serves a review (`data-base` on its shell): the page's every request, and its stream, start there.
import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
  document.body.innerHTML = ''
})

/** The page's api module, read as the shell `attributes` describe it. */
async function apiOn(attributes: Record<string, string>) {
  const root = document.createElement('div')
  root.id = 'root'
  for (const [name, value] of Object.entries(attributes)) root.setAttribute(name, value)
  document.body.append(root)
  const asked: string[] = []
  const streams: string[] = []
  vi.stubGlobal('fetch', (input: string) => {
    asked.push(input)
    return Promise.resolve(Response.json({}))
  })
  vi.stubGlobal(
    'EventSource',
    class {
      static CLOSED = 2
      readyState = 0
      constructor(url: string) {
        streams.push(url)
      }
      addEventListener() {}
      close() {}
    },
  )
  vi.resetModules()
  const api = await import('../src/api')
  return { api, asked, streams }
}

test('in the app, a review asks under /reviews/<id>, its stream too, and knows the way back', async () => {
  const { api, asked, streams } = await apiOn({
    'data-base': '/reviews/r1',
    'data-back': 'http://127.0.0.1:4100/',
  })
  expect(api.BACK).toBe('http://127.0.0.1:4100/')
  await api.fetchLensCatalog()
  const { unmount } = renderHook(() => api.useReview())
  await waitFor(() => expect(streams).toEqual(['/reviews/r1/api/events']))
  unmount()
  expect(asked).toContain('/reviews/r1/api/lens/catalog')
  expect(asked).toContain('/reviews/r1/api/review')
  expect(asked.filter((one) => !one.startsWith('/reviews/r1/api/'))).toEqual([])
})

test('on its own server, a review asks at the root, with no way back', async () => {
  const { api, asked, streams } = await apiOn({})
  expect(api.BACK).toBeUndefined()
  await api.fetchLensCatalog()
  const { unmount } = renderHook(() => api.useReview())
  await waitFor(() => expect(streams).toEqual(['/api/events']))
  unmount()
  expect(asked).toContain('/api/lens/catalog')
  expect(asked).toContain('/api/review')
})
