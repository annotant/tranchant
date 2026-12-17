import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import type { Estimate, LensesProgress, StartChoices } from '../src/domain'
import { ReadyCenter } from '../src/LensesStep'
import { LensesView } from '../src/LensesView'
import type { GroupsPayload, LensEntry, StoredSettings } from '../src/settings'
import { groupHistoryOf, lensHistoryOf } from '../src/tokens'
import { settingsPayload } from './fixture'

const cleaned = {
  at: '2026-11-12T09:12:00Z',
  sourceHash: 'a'.repeat(64),
  removed: [],
  added: [],
}

const lens = (
  name: string,
  scope: LensEntry['scope'],
  more: Partial<LensEntry> = {},
): LensEntry => ({
  name,
  scope,
  on: true,
  runs: true,
  source: scope === 'recipe' ? `tranchant:${name}` : `${name}.md`,
  paths: ['**'],
  ...(scope !== 'recipe' && { rules: '', cleaned, origin: 'custom' as const }),
  ...more,
})

const LENSES: LensEntry[] = [
  lens('money', 'local'),
  lens('conventions', 'local', { replaces: true }),
  lens('sql', 'global', { on: false, runs: false }),
  lens('bugs', 'recipe'),
  lens('tests', 'recipe'),
  lens('conventions', 'recipe', { runs: false }),
]

const GROUPS: GroupsPayload = {
  file: '/me/.config/tranchant/groups.json',
  local: '/me/.config/tranchant/projects/3c1e/groups.json',
  default: 'backend',
  list: [
    {
      name: 'backend',
      scope: 'local',
      lenses: [
        { scope: 'local', name: 'money' },
        { scope: 'global', name: 'sql' },
        { scope: 'recipe', name: 'bugs' },
      ],
    },
    { name: 'frontend', scope: 'global', lenses: [{ scope: 'recipe', name: 'tests' }] },
  ],
}

function renderLenses(
  focus?: string,
  groups: GroupsPayload = GROUPS,
  lenses: LensEntry[] = LENSES,
  stored: StoredSettings = {},
) {
  const onLens = vi.fn(() => Promise.resolve({}))
  const view = (shown: GroupsPayload) => (
    <LensesView
      settings={settingsPayload(stored, {
        recipeFrom: 'plugin',
        lensSet: {
          dirs: {
            global: '/me/.config/tranchant/lenses',
            local: '/me/.config/tranchant/projects/3c1e/lenses',
          },
          lenses,
        },
        cleanings: [],
        groups: shown,
      })}
      focus={focus}
      offline={false}
      onDismiss={() => undefined}
      onSave={() => undefined}
      onLens={onLens}
    />
  )
  const { rerender } = render(view(groups))
  /** The groups as the server answers them anew. */
  const answer = (next: GroupsPayload) => rerender(view(next))
  return { onLens, answer }
}

const tab = (name: RegExp) => screen.getByRole('tab', { name })

/** The list item `element` lies in. */
function itemOf(element: HTMLElement) {
  const item = element.closest('li')
  if (!item) throw new Error('not in a list item')
  return item
}

/** The `index`th of `elements`. */
function nth(elements: HTMLElement[], index: number) {
  const element = elements[index]
  if (!element) throw new Error(`no element ${index}`)
  return element
}

test('the Lenses tab names the groups of each lens, filters on one, and a chip opens that group', () => {
  renderLenses()
  expect(tab(/^Lenses/).getAttribute('aria-selected')).toBe('true')
  expect(tab(/^Groups/).textContent).toBe('Groups2')
  const money = itemOf(screen.getByText('money'))
  expect(within(money).getByRole('button', { name: 'backend' })).toBeTruthy()
  // In frontend: its one lens alone.
  fireEvent.change(screen.getByLabelText('Group'), { target: { value: 'frontend' } })
  const names = Array.from(document.querySelectorAll('.tr-lns-name')).map(
    (one) => one.textContent,
  )
  expect(names).toEqual(['tests'])
  expect(screen.getByText('1 of 6 lenses')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'frontend' }))
  expect(tab(/^Groups/).getAttribute('aria-selected')).toBe('true')
  expect(screen.getByRole('region', { name: 'frontend' })).toBeTruthy()
})

test('the Groups tab lists each group with its lenses, where it lies, its --group and the default; the default select saves', async () => {
  const { onLens } = renderLenses('groups')
  const list = within(screen.getByRole('list', { name: 'Groups' }))
  const backend = itemOf(list.getByText('backend'))
  expect(within(backend).getByText('3 lenses')).toBeTruthy()
  expect(within(backend).getByText('this project')).toBeTruthy()
  expect(within(itemOf(list.getByText('frontend'))).getByText('global')).toBeTruthy()
  expect(screen.getByRole('option', { name: 'frontend · 1 lens · global' })).toBeTruthy()
  expect(within(backend).getByText('default')).toBeTruthy()
  expect(within(backend).getByText('--group backend')).toBeTruthy()
  expect(within(backend).getByText('money · project')).toBeTruthy()
  expect(within(backend).getByText('sql · global')).toBeTruthy()
  expect(within(backend).getByText('bugs')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Default group'), { target: { value: '' } })
  await waitFor(() =>
    expect(onLens).toHaveBeenCalledWith('group/default', { name: null }),
  )
})

test('Groups imports a review with the same form: one button, its agent decides', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ inside: null, name: 'd5-build-review' })),
      ),
    ),
  )
  try {
    const { onLens } = renderLenses('groups')
    fireEvent.click(screen.getByRole('button', { name: 'Import a review' }))
    const form = within(screen.getByRole('form', { name: 'Import a review' }))
    expect(screen.getByRole('button', { name: 'Import a review' })).toHaveProperty(
      'disabled',
      true,
    )
    expect(form.queryByLabelText('Name')).toBeNull()
    expect(form.queryByRole('button', { name: 'Run it as written' })).toBeNull()
    fireEvent.change(form.getByLabelText('Source'), {
      target: { value: 'qohash-sdlc:d5-build-review' },
    })
    const run = form.getByRole('button', { name: 'Import' })
    expect(run.getAttribute('type')).toBe('submit')
    fireEvent.click(form.getByRole('button', { name: 'Global' }))
    fireEvent.click(run)
    expect(onLens).toHaveBeenLastCalledWith('import', {
      source: 'qohash-sdlc:d5-build-review',
      scope: 'global',
    })
  } finally {
    vi.unstubAllGlobals()
  }
})

test('a new group: one lens per name, the N shown checked at once, a scope by its heading, then created', async () => {
  const { onLens } = renderLenses('groups')
  fireEvent.click(nth(screen.getAllByRole('button', { name: 'New group' }), 0))
  const editor = within(screen.getByRole('region', { name: 'New group' }))
  const create = editor.getByRole('button', { name: 'Create the group' })
  expect(create).toHaveProperty('disabled', true)
  // Where it lies comes first: nothing else until it is chosen.
  expect(editor.getByText('Choose where the group lies.')).toBeTruthy()
  expect(editor.queryByLabelText('Name')).toBeNull()
  fireEvent.click(editor.getByRole('radio', { name: /^This project/ }))
  fireEvent.change(editor.getByLabelText('Name'), { target: { value: 'A' } })
  // The project's conventions, then the built-in one: it takes its place.
  const box = (scope: string, name: string) => {
    const input = within(editor.getByRole('group', { name: scope }))
      .getByText(name)
      .closest('label')
      ?.querySelector('input')
    if (!input) throw new Error(`no checkbox for ${name}`)
    return input
  }
  fireEvent.click(box('This project', 'conventions'))
  fireEvent.click(box('Built-in', 'conventions'))
  expect(box('This project', 'conventions').checked).toBe(false)
  expect(box('Built-in', 'conventions').checked).toBe(true)
  expect(
    editor.getByText(
      'conventions built-in checked: the conventions of this project is unchecked. One lens per name in a group.',
    ),
  ).toBeTruthy()
  // A lens off in the settings runs in a group: said on its row.
  expect(editor.getByText('off in your settings: runs in this group')).toBeTruthy()
  // Filtered on "t": the shown ones checked at once, the first of a name kept.
  fireEvent.change(editor.getByLabelText('Filter the lenses by name'), {
    target: { value: 't' },
  })
  fireEvent.click(editor.getByRole('button', { name: 'Check the 3 shown' }))
  expect(box('Built-in', 'tests').checked).toBe(true)
  expect(editor.getByRole('button', { name: 'Uncheck the 3 shown' })).toBeTruthy()
  fireEvent.change(editor.getByLabelText('Filter the lenses by name'), {
    target: { value: '' },
  })
  // Every lens of Global by its heading.
  fireEvent.click(editor.getByRole('checkbox', { name: 'Check every lens of Global' }))
  expect(box('Global', 'sql').checked).toBe(true)
  expect(editor.getByText('3 checked · 3 reviewers at most')).toBeTruthy()
  fireEvent.click(create)
  await waitFor(() =>
    expect(onLens).toHaveBeenCalledWith('group/save', {
      group: {
        name: 'A',
        scope: 'local',
        lenses: [
          { scope: 'recipe', name: 'conventions' },
          { scope: 'recipe', name: 'tests' },
          { scope: 'global', name: 'sql' },
        ],
      },
    }),
  )
})

test('a group edited is saved under its name; Duplicate starts B from A; Delete never deletes its lenses', async () => {
  const { onLens } = renderLenses('group:frontend')
  const editor = within(screen.getByRole('region', { name: 'frontend' }))
  fireEvent.change(editor.getByLabelText('Name'), { target: { value: 'backend' } })
  expect(editor.getByText('A group is already named backend.')).toBeTruthy()
  fireEvent.change(editor.getByLabelText('Name'), { target: { value: 'web' } })
  fireEvent.click(editor.getByRole('button', { name: 'Save the group' }))
  await waitFor(() =>
    expect(onLens).toHaveBeenCalledWith('group/save', {
      name: 'frontend',
      group: {
        name: 'web',
        scope: 'global',
        lenses: [{ scope: 'recipe', name: 'tests' }],
      },
    }),
  )
  fireEvent.click(nth(screen.getAllByRole('button', { name: 'Edit' }), 1))
  fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }))
  const copy = within(screen.getByRole('region', { name: 'frontend-copy' }))
  expect(copy.getByLabelText('Name')).toHaveProperty('value', 'frontend-copy')
  expect(copy.getByRole('radio', { name: /^Global/ })).toHaveProperty('checked', true)
  fireEvent.click(copy.getByRole('button', { name: 'Cancel' }))
  fireEvent.click(nth(screen.getAllByRole('button', { name: 'Edit' }), 1))
  fireEvent.click(screen.getByRole('button', { name: 'Delete the group' }))
  await waitFor(() =>
    expect(onLens).toHaveBeenCalledWith('group/remove', { name: 'frontend' }),
  )
  expect(await screen.findByText('Group frontend deleted: its lenses stay.')).toBeTruthy()
})

test('a new global group offers no lens of this project, and unchecks those checked before', async () => {
  const { onLens } = renderLenses('groups')
  fireEvent.click(nth(screen.getAllByRole('button', { name: 'New group' }), 0))
  const editor = within(screen.getByRole('region', { name: 'New group' }))
  fireEvent.click(editor.getByRole('radio', { name: /^This project/ }))
  fireEvent.change(editor.getByLabelText('Name'), { target: { value: 'shared' } })
  const money = within(editor.getByRole('group', { name: 'This project' }))
    .getByText('money')
    .closest('label')
    ?.querySelector('input')
  if (!money) throw new Error('no checkbox for money')
  fireEvent.click(money)
  fireEvent.click(editor.getByRole('radio', { name: /^Global/ }))
  expect(
    editor.getByText('Unchecked, a global group holds no lens of this project: money.'),
  ).toBeTruthy()
  expect(editor.queryByRole('group', { name: 'This project' })).toBeNull()
  fireEvent.click(editor.getByRole('checkbox', { name: 'Check every lens of Global' }))
  fireEvent.click(editor.getByRole('button', { name: 'Create the group' }))
  await waitFor(() =>
    expect(onLens).toHaveBeenCalledWith('group/save', {
      group: {
        name: 'shared',
        scope: 'global',
        lenses: [{ scope: 'global', name: 'sql' }],
      },
    }),
  )
})

test("a group names its lenses not here; saved, a global one keeps another recipe's lens, not a lens gone", async () => {
  const groups: GroupsPayload = {
    ...GROUPS,
    list: [
      {
        name: 'shared',
        scope: 'global',
        lenses: [
          { scope: 'recipe', name: 'bugs' },
          { scope: 'recipe', name: 'arch' },
          { scope: 'global', name: 'gone' },
        ],
      },
      { name: 'old', scope: 'local', lenses: [{ scope: 'local', name: 'cents' }] },
    ],
  }
  const { onLens } = renderLenses('group:shared', groups)
  expect(screen.getByText(/2 not here: arch, gone/)).toBeTruthy()
  expect(screen.getByText(/none of its lenses is here/)).toBeTruthy()
  const editor = within(screen.getByRole('region', { name: 'shared' }))
  expect(editor.queryByRole('radio')).toBeNull()
  fireEvent.click(editor.getByRole('button', { name: 'Save the group' }))
  await waitFor(() =>
    expect(onLens).toHaveBeenCalledWith('group/save', {
      name: 'shared',
      group: {
        name: 'shared',
        scope: 'global',
        lenses: [
          { scope: 'recipe', name: 'bugs' },
          { scope: 'recipe', name: 'arch' },
        ],
      },
    }),
  )
})

test("the groups' notes show: a global group hidden by one of this project's", () => {
  renderLenses('groups', {
    ...GROUPS,
    notes: [
      "the global group backend is hidden here by this project's group of its name: rename one",
    ],
  })
  expect(screen.getByText(/the global group backend is hidden here/)).toBeTruthy()
})

test('no group yet: every review runs every lens that is on', () => {
  renderLenses('groups', { file: '/g.json', local: '/l.json', list: [] })
  expect(screen.getByText('No group yet.')).toBeTruthy()
  expect(screen.getByLabelText('Default group')).toHaveProperty('value', '')
  expect(screen.getByRole('option', { name: 'Every lens that is on · 4' })).toBeTruthy()
})

const WAITING: LensesProgress = {
  state: 'waiting',
  wait: 'setting',
  changed: 4,
  group: 'backend',
  notes: ["lens abac (this project's) was removed: group backend runs without it"],
  lenses: [
    { name: 'bugs', source: 'tranchant:bugs', state: 'ready', files: 4 },
    {
      name: 'sql',
      source: 'dba:sql',
      state: 'ready',
      files: 1,
      scope: 'global',
      offInSettings: true,
    },
  ],
}

const REVIEW = { branch: 'feature/x', base: 'origin/main', ownership: 'ours' } as const

function renderReady(
  step: LensesProgress,
  groups: GroupsPayload = GROUPS,
  first: StartChoices = { lenses: {}, remember: false },
  estimate?: Estimate,
) {
  const onStart = vi.fn((_build: boolean, _next?: StartChoices) => Promise.resolve())
  function Held() {
    const [choices, setChoices] = useState<StartChoices>(first)
    return (
      <ReadyCenter
        step={step}
        review={REVIEW}
        estimate={estimate}
        choices={choices}
        cap={3}
        model={null}
        groups={groups}
        onChoices={setChoices}
        onStart={onStart}
      />
    )
  }
  render(<Held />)
  return { onStart }
}

test('the ready screen names the group, its lenses alone, and a group picked builds its lenses before Start', async () => {
  const { onStart } = renderReady(WAITING)
  expect(screen.getByText(/was removed: group backend runs without it/)).toBeTruthy()
  expect(screen.getByRole('radio', { name: 'A group' })).toHaveProperty('checked', true)
  expect(screen.getByRole('option', { name: 'backend · 3 lenses' })).toBeTruthy()
  expect(screen.getByRole('option', { name: 'frontend · 1 lens' })).toBeTruthy()
  expect(screen.queryByRole('option', { name: /Every lens/ })).toBeNull()
  expect(screen.getByText('2 run on this change')).toBeTruthy()
  expect(screen.queryByText(/not in backend/)).toBeNull()
  expect(
    screen.getByText(
      'ready · reads 1 of 4 files · off in your settings, on in this group',
    ),
  ).toBeTruthy()
  fireEvent.click(
    screen.getByRole('checkbox', { name: 'Save these switches in the group backend' }),
  )
  fireEvent.click(screen.getByRole('switch', { name: 'sql: on for this review' }))
  expect(screen.getByText('off · removed from backend on Start')).toBeTruthy()
  expect(screen.getByText(/On Start, 1 lens leaves backend/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Group'), { target: { value: 'frontend' } })
  await waitFor(() =>
    expect(onStart).toHaveBeenCalledWith(true, {
      lenses: {},
      remember: false,
      group: 'frontend',
    }),
  )
  // Its lenses not built yet: no Start on backend's rows.
  expect(screen.getByRole('button', { name: 'Start the review' })).toHaveProperty(
    'disabled',
    true,
  )
  expect(screen.getByText('Building the lenses of this group…')).toBeTruthy()
})

test('lenses picked one by one and a group are two choices: each builds its own plan', async () => {
  const { group: _group, ...ungrouped } = WAITING
  const { onStart } = renderReady({
    ...ungrouped,
    notes: [],
    lenses: [
      { name: 'bugs', source: 'tranchant:bugs', state: 'ready', files: 4 },
      { name: 'tests', source: 'tranchant:tests', state: 'idle', files: 2, off: true },
    ],
  })
  expect(screen.getByRole('radio', { name: 'Lenses, picked one by one' })).toHaveProperty(
    'checked',
    true,
  )
  expect(screen.queryByLabelText('Group')).toBeNull()
  expect(screen.getByRole('switch', { name: 'tests: off for this review' })).toBeTruthy()
  fireEvent.click(screen.getByRole('radio', { name: 'A group' }))
  await waitFor(() =>
    expect(onStart).toHaveBeenCalledWith(true, {
      lenses: {},
      remember: false,
      group: 'backend',
    }),
  )
})

const STAGED: GroupsPayload = {
  ...GROUPS,
  list: [
    ...GROUPS.list,
    {
      name: 'd5',
      scope: 'local',
      lenses: [],
      process: {
        file: '/p/review.md',
        verification: 'process',
        steps: [
          { name: 'Plan', kind: 'stage', shown: 'Plan' },
          { name: 'Verify', kind: 'stage', shown: 'Verify', slot: 'verification' },
          { name: 'Post', kind: 'output' },
        ],
      },
    },
  ],
}

test('a group in stages with no lens shows its steps, counts its runner, and starts on it alone', async () => {
  const { onStart } = renderReady(
    { ...WAITING, group: 'd5', notes: [], lenses: [], process: { name: 'd5' } },
    STAGED,
  )
  expect(
    screen.getByText('d5’s process runs as written, 2 stages · no lens of its own'),
  ).toBeTruthy()
  expect(
    screen.getByText(
      'the process’s runner and the agents its steps start, 3 at a time, then the process’s “Verify”',
    ),
  ).toBeTruthy()
  expect(screen.getByRole('table', { name: /The process of d5/ })).toBeTruthy()
  expect(
    screen.getByText(
      'The summary: Tranchant’s summary agent. The verification: the process’s “Verify”.',
    ),
  ).toBeTruthy()
  expect(screen.queryByRole('list', { name: /one per row/ })).toBeNull()
  expect(screen.queryByRole('checkbox', { name: /Save these switches/ })).toBeNull()
  expect(screen.getByText('d5’s process starts, 3 at a time.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Start the review' }))
  await waitFor(() => expect(onStart).toHaveBeenCalledWith(false))
})

const STAGED_WITH_LENS: GroupsPayload = {
  ...STAGED,
  list: STAGED.list.map((one) => {
    if (one.name !== 'd5' || !one.process) return one
    const { steps: _steps, ...process } = one.process
    return {
      ...one,
      lenses: [{ scope: 'recipe', name: 'bugs' }],
      process: { ...process, summary: 'both' },
    }
  }),
}

test('a group in stages with lenses counts both, its process left out of the tokens', () => {
  renderReady(
    {
      ...WAITING,
      group: 'd5',
      notes: [],
      lenses: [{ name: 'bugs', source: 'tranchant:bugs', state: 'ready', files: 4 }],
      process: { name: 'd5' },
    },
    STAGED_WITH_LENS,
    { lenses: {}, remember: false },
    {
      recorded: true,
      summary: null,
      lenses: [{ name: 'bugs', tokens: 1000, perFile: 250, runs: 2, reviews: ['r1'] }],
    },
  )
  expect(
    screen.getByText('d5’s process runs as written · beside it, 1 run on this change'),
  ).toBeTruthy()
  expect(
    screen.getByText(
      'the process’s runner and the agents its steps start, 1 reviewer beside it, 3 at a time, then the process',
    ),
  ).toBeTruthy()
  expect(screen.getByText(/No step was read from this process/)).toBeTruthy()
  expect(
    screen.getByText(
      'The summary: the process, and Tranchant’s summary agent as well. The verification: the process.',
    ),
  ).toBeTruthy()
  expect(screen.getByText(/· the process not counted/)).toBeTruthy()
  expect(
    screen.getByText(/^d5’s process and 1 reviewer start, 3 at a time · about/),
  ).toBeTruthy()
  expect(
    screen.getByRole('checkbox', { name: 'Save these switches in the group d5' }),
  ).toBeTruthy()
  // Every lens off and saved, the process still runs.
  fireEvent.click(
    screen.getByRole('checkbox', { name: 'Save these switches in the group d5' }),
  )
  fireEvent.click(screen.getByRole('switch', { name: 'bugs: on for this review' }))
  expect(screen.getByText('off · removed from d5 on Start')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Start the review' })).toHaveProperty(
    'disabled',
    false,
  )
})

test('a group in stages whose process does not run says so, and cannot start with no lens', () => {
  renderReady({ ...WAITING, group: 'd5', notes: [], lenses: [] }, STAGED)
  expect(screen.getByText('d5’s process does not run:')).toBeTruthy()
  expect(screen.getByText(/this review, which has no lens, cannot start/)).toBeTruthy()
  expect(
    screen.getByText(
      'd5’s process does not run, and no lens of it reads the change: turn on Run a group’s process in Settings.',
    ),
  ).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Start the review' })).toHaveProperty(
    'disabled',
    true,
  )
})

test('a group in stages whose process does not run runs its lenses alone', () => {
  renderReady(
    {
      ...WAITING,
      group: 'd5',
      notes: [],
      lenses: [{ name: 'bugs', source: 'tranchant:bugs', state: 'ready', files: 4 }],
    },
    STAGED_WITH_LENS,
  )
  expect(screen.getByText(/this review runs its lenses alone/)).toBeTruthy()
  expect(screen.getByText('1 reviewer of d5 starts, 3 at a time.')).toBeTruthy()
})

test('back to lenses picked one by one from a group builds every lens again', async () => {
  const { onStart } = renderReady(WAITING)
  fireEvent.click(screen.getByRole('radio', { name: 'Lenses, picked one by one' }))
  await waitFor(() =>
    expect(onStart).toHaveBeenCalledWith(true, {
      lenses: {},
      remember: false,
      group: null,
    }),
  )
  expect(screen.queryByLabelText('Group')).toBeNull()
  expect(screen.getByText('Building the lenses…')).toBeTruthy()
})

/** The lenses with a history: money and bugs; the others none. */
const WITH_HISTORY = LENSES.map((one) =>
  one.name === 'money'
    ? { ...one, history: { tokens: 140_000, confirmed: 0.8, runs: 10 } }
    : one.name === 'bugs' && one.scope === 'recipe'
      ? { ...one, history: { tokens: 300_000, confirmed: 1.3, runs: 4 } }
      : one,
)

test("a lens's average shows under its row, a lens with no history shows none", () => {
  renderLenses(undefined, GROUPS, WITH_HISTORY)
  const money = itemOf(screen.getByText('money'))
  const line = within(money).getByText(
    '~140k tokens · 0.8 confirmed findings a review · ~175k tokens per confirmed finding',
  )
  expect(line.className).toBe('tr-lns-history')
  expect(line.getAttribute('title')).toMatch(/last 10 complete reviews in this project/)
  expect(within(itemOf(screen.getByText('sql'))).queryByText(/ a review/)).toBeNull()
  expect(document.querySelectorAll('.tr-lns-history')).toHaveLength(2)
})

test("a group's average sums its lenses', those with none said; a group with none shows none", () => {
  renderLenses('groups', GROUPS, WITH_HISTORY)
  const list = within(screen.getByRole('list', { name: 'Groups' }))
  const backend = itemOf(list.getByText('backend'))
  expect(
    within(backend).getByText(
      '~440k tokens · 2.1 confirmed findings a review · ~210k tokens per confirmed finding · sql has no history yet, not counted',
    ),
  ).toBeTruthy()
  const frontend = itemOf(list.getByText('frontend'))
  expect(within(frontend).queryByText(/ a review/)).toBeNull()
})

test('a line says findings, one when exactly one, its tokens per confirmed finding when one is, and names the lenses with no history', () => {
  const one = { tokens: 100_000, confirmed: 1, runs: 2 }
  expect(lensHistoryOf(one)?.text).toBe(
    '~100k tokens · 1 confirmed finding a review · ~100k tokens per confirmed finding',
  )
  expect(lensHistoryOf({ ...one, confirmed: 0 })?.text).toBe(
    '~100k tokens · 0 confirmed findings a review',
  )
  expect(
    groupHistoryOf([{ name: 'bugs', history: one }, { name: 'docs' }, { name: 'tests' }])
      ?.text,
  ).toBe(
    '~100k tokens · 1 confirmed finding a review · ~100k tokens per confirmed finding · docs and tests have no history yet, not counted',
  )
  expect(
    groupHistoryOf([
      { name: 'bugs', history: one },
      ...['a', 'b', 'c', 'd'].map((name) => ({ name })),
    ])?.text,
  ).toBe(
    '~100k tokens · 1 confirmed finding a review · ~100k tokens per confirmed finding · 4 lenses have no history yet, not counted',
  )
  expect(groupHistoryOf([{ name: 'docs' }])).toBeUndefined()
})

test('with no history at all, no lens and no group shows an average', () => {
  renderLenses()
  expect(document.querySelectorAll('.tr-lns-history')).toHaveLength(0)
  fireEvent.click(tab(/^Groups/))
  expect(document.querySelectorAll('.tr-lns-history')).toHaveLength(0)
})

test("a group's line follows its draft while edited, and reads each member's own scope", () => {
  const lenses = WITH_HISTORY.map((one) =>
    one.name === 'conventions' && one.scope === 'local'
      ? { ...one, history: { tokens: 50_000, confirmed: 0.5, runs: 3 } }
      : one,
  )
  const groups: GroupsPayload = {
    ...GROUPS,
    list: [
      ...GROUPS.list,
      // The built-in conventions: the project's has the history, not this one.
      {
        name: 'style',
        scope: 'local',
        lenses: [{ scope: 'recipe', name: 'conventions' }],
      },
    ],
  }
  renderLenses('group:backend', groups, lenses)
  const list = within(screen.getByRole('list', { name: 'Groups' }))
  expect(within(itemOf(list.getByText('style'))).queryByText(/ a review/)).toBeNull()
  const editor = within(screen.getByRole('region', { name: 'backend' }))
  const bugs = within(editor.getByRole('group', { name: 'Built-in' }))
    .getByText('bugs')
    .closest('label')
    ?.querySelector('input')
  if (!bugs) throw new Error('no checkbox for bugs')
  fireEvent.click(bugs)
  const backend = itemOf(editor.getByLabelText('Name'))
  expect(
    within(backend).getByText(
      '~140k tokens · 0.8 confirmed findings a review · ~175k tokens per confirmed finding · sql has no history yet, not counted',
    ),
  ).toBeTruthy()
})

const PROCESS_GROUPS: GroupsPayload = {
  ...GROUPS,
  list: [
    {
      name: 'team',
      scope: 'local',
      lenses: [],
      process: {
        file: '/me/review/process.md',
        summary: 'process',
        steps: [
          { name: 'Compute the diff', where: 'loop.md § 2', kind: 'setup' },
          {
            name: 'Build the change map',
            kind: 'stage',
            shown: 'Stage “Change map”',
            slot: 'summary',
          },
          { name: 'Post the threads', kind: 'output', shown: 'The page: Post' },
        ],
      },
    },
    {
      name: 'byhand',
      scope: 'local',
      lenses: [{ scope: 'recipe', name: 'bugs' }],
      process: { file: '/me/review/other.md', verification: 'both' },
    },
  ],
}

test("a group's process shows step by step, with what the page shows of each and what Tranchant does with it", () => {
  renderLenses('group:team', PROCESS_GROUPS, LENSES, { runProcesses: true })
  const row = itemOf(nth(screen.getAllByText('team'), 0))
  expect(within(row).getAllByText('process as written').length).toBeGreaterThan(0)
  const editor = within(screen.getByRole('region', { name: 'team' }))
  expect(editor.getByText('/me/review/process.md')).toBeTruthy()
  expect(editor.queryByText(/This process does not run/)).toBeNull()
  const steps = within(editor.getByRole('table', { name: 'Steps' }))
  const cells = (name: string) =>
    Array.from(itemRow(steps.getByText(name)).children).map((cell) => cell.textContent)
  expect(cells('Compute the diff')).toEqual([
    'Compute the diffloop.md § 2',
    'not shown',
    'run as written, not shown',
  ])
  expect(cells('Build the change map')).toEqual([
    'Build the change map',
    'Stage “Change map” summary',
    'watched, run as written',
  ])
  expect(cells('Post the threads')).toEqual([
    'Post the threads',
    'The page: Post',
    'taken over by the page',
  ])
})

/** The table row `element` lies in. */
function itemRow(element: HTMLElement) {
  const found = element.closest('tr')
  if (!found) throw new Error('not in a table row')
  return found
}

test("a process's slots are changed with the group: the step that fills one is named, one no step fills is Tranchant's", async () => {
  const { onLens } = renderLenses('group:team', PROCESS_GROUPS, LENSES, {
    runProcesses: true,
  })
  const editor = within(screen.getByRole('region', { name: 'team' }))
  const summary = within(editor.getByRole('radiogroup', { name: 'Summary' }))
  expect(
    summary.getByRole('radio', { name: /^The process’s “Build the change map”/ }),
  ).toHaveProperty('checked', true)
  // The import read no step that verifies: nothing to choose.
  expect(editor.queryByRole('radiogroup', { name: 'Verification' })).toBeNull()
  expect(editor.getByText(/The process does not verify its candidates/)).toBeTruthy()
  expect(
    editor.getByText('On top of the process, Tranchant runs its verifier.'),
  ).toBeTruthy()
  fireEvent.click(summary.getByRole('radio', { name: /^Tranchant’s summary too/ }))
  expect(
    editor.getByText(
      'On top of the process, Tranchant runs its summary agent and its verifier.',
    ),
  ).toBeTruthy()
  // A group with a process may have no lens.
  fireEvent.click(editor.getByRole('button', { name: 'Save the group' }))
  await waitFor(() =>
    expect(onLens).toHaveBeenCalledWith('group/save', {
      name: 'team',
      group: {
        name: 'team',
        scope: 'local',
        lenses: [],
        process: { summary: 'both' },
      },
    }),
  )
})

test('a process set by hand shows no step and offers each slot its three choices; off in the settings, it says it does not run', async () => {
  const { onLens } = renderLenses('group:byhand', PROCESS_GROUPS)
  const row = itemOf(nth(screen.getAllByText('byhand'), 0))
  expect(within(row).getByText('process · off')).toBeTruthy()
  const editor = within(screen.getByRole('region', { name: 'byhand' }))
  expect(editor.getByText(/This process does not run/)).toBeTruthy()
  expect(
    editor.getByRole('link', { name: 'Turn it on in Settings' }).getAttribute('href'),
  ).toBe('#settings/review')
  expect(editor.queryByRole('table')).toBeNull()
  expect(editor.getByText(/No step was read from this process/)).toBeTruthy()
  const verification = within(editor.getByRole('radiogroup', { name: 'Verification' }))
  expect(verification.getAllByRole('radio')).toHaveLength(3)
  expect(
    verification.getByRole('radio', { name: /^Tranchant’s verifier too/ }),
  ).toHaveProperty('checked', true)
  const summary = within(editor.getByRole('radiogroup', { name: 'Summary' }))
  expect(
    summary.getByRole('radio', { name: /^Tranchant’s summary agent/ }),
  ).toHaveProperty('checked', true)
  fireEvent.click(verification.getByRole('radio', { name: /^The process’s own step/ }))
  expect(
    editor.getByText('On top of the process, Tranchant runs its summary agent.'),
  ).toBeTruthy()
  fireEvent.click(editor.getByRole('button', { name: 'Save the group' }))
  await waitFor(() =>
    expect(onLens).toHaveBeenCalledWith('group/save', {
      name: 'byhand',
      group: {
        name: 'byhand',
        scope: 'local',
        lenses: [{ scope: 'recipe', name: 'bugs' }],
        process: { verification: 'process' },
      },
    }),
  )
})

test('a group with no process shows none, and saves none; a process whose slots stay as saved sends none either', async () => {
  const plain = renderLenses('group:frontend')
  const editor = within(screen.getByRole('region', { name: 'frontend' }))
  expect(editor.queryByText('Process')).toBeNull()
  expect(editor.queryByRole('radiogroup')).toBeNull()
  fireEvent.click(editor.getByRole('button', { name: 'Save the group' }))
  await waitFor(() =>
    expect(plain.onLens).toHaveBeenCalledWith('group/save', {
      name: 'frontend',
      group: {
        name: 'frontend',
        scope: 'global',
        lenses: [{ scope: 'recipe', name: 'tests' }],
      },
    }),
  )
  cleanup()
  // Opened by its Edit button, and saved untouched: a slot changed elsewhere meanwhile stays.
  const held = renderLenses('groups', PROCESS_GROUPS)
  fireEvent.click(nth(screen.getAllByRole('button', { name: 'Edit' }), 1))
  const byhand = within(screen.getByRole('region', { name: 'byhand' }))
  expect(
    within(byhand.getByRole('radiogroup', { name: 'Verification' })).getByRole('radio', {
      name: /^Tranchant’s verifier too/,
    }),
  ).toHaveProperty('checked', true)
  fireEvent.click(byhand.getByRole('button', { name: 'Save the group' }))
  await waitFor(() =>
    expect(held.onLens).toHaveBeenCalledWith('group/save', {
      name: 'byhand',
      group: {
        name: 'byhand',
        scope: 'local',
        lenses: [{ scope: 'recipe', name: 'bugs' }],
      },
    }),
  )
})

test('a slot no step fills, given to the process in the file, keeps its choices once given back to Tranchant', () => {
  const [team] = PROCESS_GROUPS.list
  if (!team?.process) throw new Error('no process group')
  const groups: GroupsPayload = {
    ...PROCESS_GROUPS,
    list: [{ ...team, process: { ...team.process, verification: 'both' } }],
  }
  renderLenses('group:team', groups)
  const editor = within(screen.getByRole('region', { name: 'team' }))
  const verification = () =>
    within(editor.getByRole('radiogroup', { name: 'Verification' }))
  expect(
    verification().getByRole('radio', { name: /^The process’s own step/ }),
  ).toBeTruthy()
  fireEvent.click(
    verification().getByRole('radio', { name: /^Tranchant’s verifier(?! too)/ }),
  )
  expect(verification().getAllByRole('radio')).toHaveLength(3)
  expect(editor.queryByText(/The process does not verify its candidates/)).toBeNull()
})

test('off in the settings, a process group with no lens says its review is refused; frozen, its slots cannot change', () => {
  renderLenses('group:team', { ...PROCESS_GROUPS, problem: 'groups.json is not JSON' })
  const editor = within(screen.getByRole('region', { name: 'team' }))
  expect(
    editor.getByText(/a review of this group, which has no lens, is refused/),
  ).toBeTruthy()
  for (const radio of editor.getAllByRole('radio'))
    expect(radio).toHaveProperty('disabled', true)
})

test('a slot changed elsewhere while the editor is open shows, and a save of the name alone leaves it', async () => {
  const { onLens, answer } = renderLenses('group:byhand', PROCESS_GROUPS)
  const editor = within(screen.getByRole('region', { name: 'byhand' }))
  const [team, byhand] = PROCESS_GROUPS.list
  if (!team || !byhand?.process) throw new Error('no process group')
  answer({
    ...PROCESS_GROUPS,
    list: [team, { ...byhand, process: { ...byhand.process, verification: 'process' } }],
  })
  expect(
    within(editor.getByRole('radiogroup', { name: 'Verification' })).getByRole('radio', {
      name: /^The process’s own step/,
    }),
  ).toHaveProperty('checked', true)
  fireEvent.change(editor.getByLabelText('Name'), { target: { value: 'renamed' } })
  fireEvent.click(editor.getByRole('button', { name: 'Save the group' }))
  await waitFor(() =>
    expect(onLens).toHaveBeenCalledWith('group/save', {
      name: 'byhand',
      group: {
        name: 'renamed',
        scope: 'local',
        lenses: [{ scope: 'recipe', name: 'bugs' }],
      },
    }),
  )
})

test('a review in stages says its kind, the files it follows and what its last read again changed; Read it again now asks the server', () => {
  const [team, byhand] = PROCESS_GROUPS.list
  if (!team?.process || !byhand) throw new Error('no process group')
  const groups: GroupsPayload = {
    ...PROCESS_GROUPS,
    list: [
      {
        ...team,
        process: {
          ...team.process,
          source: 'qohash-sdlc:d5-build-review',
          version: '0.21.0',
          follows: [
            { path: 'references/review/loop.md', state: 'changed' },
            { path: 'references/review/seams.md', state: 'unchanged' },
          ],
          stale: 'stale',
          changed: {
            at: '2026-12-02T10:00:00Z',
            added: ['Post the threads'],
            removed: ['Resolve the target'],
            changed: ['Build the change map'],
          },
        },
      },
      byhand,
    ],
  }
  const { onLens } = renderLenses('group:team', groups)
  const list = within(screen.getByRole('list', { name: 'Groups' }))
  const row = itemOf(list.getByText('team'))
  expect(within(row).getByText('a review in stages · 1 stage')).toBeTruthy()
  // Its option in the default select says so too.
  expect(
    screen.getByRole('option', { name: 'team · in stages · this project' }),
  ).toBeTruthy()
  const editor = within(screen.getByRole('region', { name: 'team' }))
  expect(
    editor.getByText(/1 step changed, 1 step is new, Resolve the target is gone/),
  ).toBeTruthy()
  expect(editor.getByText('new')).toBeTruthy()
  expect(editor.getByText('changed')).toBeTruthy()
  const follows = within(editor.getByRole('list', { name: 'Follows' }))
  expect(follows.getByText('changed since')).toBeTruthy()
  expect(editor.getByText(/loop\.md changed: the group is read again/)).toBeTruthy()
  fireEvent.click(editor.getByRole('button', { name: 'Hide the changes' }))
  expect(editor.queryByText('new')).toBeNull()
  fireEvent.click(editor.getByRole('button', { name: 'Read it again now' }))
  expect(onLens).toHaveBeenLastCalledWith('group/clean', { name: 'team', scope: 'local' })
})

test('a group imported before Tranchant followed its source says it follows nothing, with no Read it again now', () => {
  renderLenses('group:team', PROCESS_GROUPS)
  const editor = within(screen.getByRole('region', { name: 'team' }))
  expect(editor.getByText(/Imported before Tranchant followed its source/)).toBeTruthy()
  expect(editor.queryByRole('button', { name: 'Read it again now' })).toBeNull()
})
