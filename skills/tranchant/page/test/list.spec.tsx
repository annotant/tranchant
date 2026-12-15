import { render, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { groupFindings } from '../src/domain'
import { FindingList } from '../src/FindingList'
import { FINDINGS } from './fixture'

test('a row names the lens that found its finding; one no lens found shows no chip', () => {
  const [first, second] = FINDINGS
  render(
    <FindingList
      groups={groupFindings([{ ...first!, lens: 'silent-failures' }, second!])}
      records={{}}
      cursor={undefined}
      openId={undefined}
      selected={new Set()}
      onOpen={() => {}}
      onToggle={() => {}}
    />,
  )
  const found = document.getElementById(`tr-option-${first!.id}`)!
  const chip = within(found).getByText('silent-failures')
  expect(chip.className).toBe('tr-chip tr-chip--lens')
  expect(chip.title).toBe('Found by the silent-failures lens')
  expect(screen.getAllByRole('option')).toHaveLength(2)
  expect(document.querySelectorAll('.tr-chip--lens')).toHaveLength(1)
})

test('a row’s title, cut by an ellipsis when long, shows whole on hover', () => {
  const [first] = FINDINGS
  render(
    <FindingList
      groups={groupFindings([first!])}
      records={{}}
      cursor={undefined}
      openId={undefined}
      selected={new Set()}
      onOpen={() => {}}
      onToggle={() => {}}
    />,
  )
  const row = document.getElementById(`tr-option-${first!.id}`)!
  expect(row.querySelector('.tr-item-title')?.getAttribute('title')).toBe(first!.title)
})

test('a row says where a process raised its finding; one with no origin says nothing', () => {
  const [first, second] = FINDINGS
  render(
    <FindingList
      groups={groupFindings([{ ...first!, origin: 'Wave · scenario 1' }, second!])}
      records={{}}
      cursor={undefined}
      openId={undefined}
      selected={new Set()}
      onOpen={() => {}}
      onToggle={() => {}}
    />,
  )
  const row = document.getElementById(`tr-option-${first!.id}`)!
  expect(within(row).getByTitle('Raised by Wave · scenario 1').textContent).toBe(
    'Wave · scenario 1',
  )
  expect(document.querySelectorAll('.tr-item-origin')).toHaveLength(1)
})

test('a process review’s row shows its bucket as a chip, under its disposition’s group', () => {
  const [first, second] = FINDINGS
  render(
    <FindingList
      groups={groupFindings([
        { ...first!, disposition: 'Must resolve before MR' },
        second!,
      ])}
      records={{}}
      cursor={undefined}
      openId={undefined}
      selected={new Set()}
      onOpen={() => {}}
      onToggle={() => {}}
    />,
  )
  const group = screen.getByRole('group', { name: 'Must resolve before MR' })
  expect(group.className).toBe('tr-bucket tr-bucket--disposition')
  const chip = within(group).getByTitle('Needs your review')
  expect(chip.textContent).toBe('review')
  expect(chip.className).toBe('tr-chip tr-chip--bucket-review')
  // The bucket's group says it already: no chip there.
  const bucket = screen.getByRole('group', { name: 'Needs your review' })
  expect(bucket.querySelector('.tr-chip--bucket-review')).toBeNull()
})
