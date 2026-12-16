// What a host says it does (lib/hosts.mjs's activityOf): held to its shape before it is written.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { activityOf } from '../skills/tranchant/scripts/lib/hosts.mjs'

test('what a host says it does is held to its shape: counts, one-line words, absolute folders', () => {
  for (const none of [undefined, null, 'idle', {}, { status: 'sleeping' }])
    assert.equal(activityOf(none), undefined)
  const held = activityOf({
    status: 'waiting',
    waitingFor: `permission\nprompt ${'x'.repeat(100)}`,
    agents: 1e9,
    queued: -1,
    reviews: [
      {
        dir: '/s/h/reviews/r1',
        title: `Add\nretries ${'y'.repeat(300)}`,
        running: 1.5,
        queued: '3',
        pages: 'yes',
      },
      { dir: 'relative/reviews/r2', title: 'no' },
      { dir: 7 },
      null,
      ...Array.from({ length: 60 }, (_, i) => ({
        dir: `/s/h/reviews/n${i}`,
        title: '',
        running: 0,
        queued: 0,
        pages: true,
      })),
    ],
  })
  assert.ok(held)
  assert.equal(held.status, 'waiting')
  assert.equal(held.waitingFor?.length, 40)
  assert.ok(!held.waitingFor?.includes('\n'))
  assert.deepEqual([held.agents, held.queued], [10_000, 0])
  // The first fifty given, less those that name no folder.
  assert.equal(held.reviews.length, 47)
  const [first] = held.reviews
  assert.deepEqual(
    { ...first, title: first?.title.length },
    { dir: '/s/h/reviews/r1', title: 200, running: 0, queued: 0, pages: false },
  )
  assert.ok(!first?.title.includes('\n'))
  assert.equal(typeof held.at, 'number')
  // What it waits on is said only while it waits.
  assert.equal(
    activityOf({ status: 'busy', waitingFor: 'permission prompt' })?.waitingFor,
    undefined,
  )
})
