import { render, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { Preparation } from '../src/Preparation'

const REVIEW = {
  status: 'preparing' as const,
  project: '/c/worktrees/web-12',
  checkout: '/repo/web',
  mr: { project: 'shop/web', iid: 12, url: 'https://x/12', author: 'jdoe' },
  preparation: [
    { step: 'read' as const, detail: 'glab mr view 12 · head 9c41e07, fix → main' },
    { step: 'fetch' as const, detail: 'git fetch origin merge-requests/12/head' },
    {
      step: 'worktree' as const,
      detail: 'git worktree add --detach /c/worktrees/web-12 9c41e07',
    },
  ],
}

test('a request’s review shows its steps: three done, the lenses building, the reviewers not yet', () => {
  render(<Preparation review={REVIEW} lenses={{ state: 'resolving', lenses: [] }} />)
  const steps = within(screen.getByRole('region', { name: 'Preparation' })).getAllByRole(
    'listitem',
  )
  expect(steps.map((one) => one.className)).toEqual([
    'tr-sp-step tr-sp-step--done',
    'tr-sp-step tr-sp-step--done',
    'tr-sp-step tr-sp-step--done',
    'tr-sp-step tr-sp-step--running',
    'tr-sp-step tr-sp-step--waiting',
  ])
  expect(screen.getByText('Read the merge request')).toBeTruthy()
  expect(screen.getByText('git fetch origin merge-requests/12/head')).toBeTruthy()
  expect(
    screen.getByText(/The files of your checkout, \/repo\/web, are not touched/),
  ).toBeTruthy()
})

test('a review waiting for Start holds its last step; a refused one fails its lenses; a branch’s shows none', () => {
  const { rerender, container } = render(
    <Preparation review={REVIEW} lenses={{ state: 'waiting', lenses: [] }} />,
  )
  expect(screen.getByText(/the review waits for Start the review/)).toBeTruthy()
  expect(screen.getByRole('img', { name: 'held' })).toBeTruthy()
  rerender(<Preparation review={{ ...REVIEW, status: 'refused' }} lenses={undefined} />)
  expect(screen.getByRole('img', { name: 'failed' })).toBeTruthy()
  rerender(<Preparation review={{ ...REVIEW, preparation: [] }} lenses={undefined} />)
  expect(container.innerHTML).toBe('')
})
