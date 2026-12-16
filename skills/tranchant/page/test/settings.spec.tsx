import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { SettingsChange } from '../src/api'
import App from '../src/App'
import type { CategoryId, StoredSettings } from '../src/settings'
import { SettingsView } from '../src/SettingsView'
import { fakeEvents, fakeServer, LENSES, payload, settingsPayload } from './fixture'

const TITLE = 'Classification overview page'

/**
 * The Settings view on its own; `saved` holds each file a change would
 * write, applied to the file the view was given.
 */
function renderSettings(
  settings = settingsPayload(),
  {
    offline = false,
    error,
    category,
    from,
  }: {
    offline?: boolean
    error?: string
    category?: CategoryId
    from?: 'review' | 'app'
  } = {},
) {
  const saved: StoredSettings[] = []
  const onSave = vi.fn((change: SettingsChange) => {
    saved.push(change(settings.settings))
  })
  const onDismiss = vi.fn()
  const server = fakeServer(payload())
  render(
    <SettingsView
      settings={settings}
      offline={offline}
      error={error}
      onDismiss={onDismiss}
      onSave={onSave}
      category={category}
      from={from}
    />,
  )
  return { onSave, onDismiss, saved, server }
}

/** The side menu's button of the category titled `title`. */
const category = (title: string) =>
  within(screen.getByRole('navigation', { name: 'Settings' })).getByRole('button', {
    name: new RegExp(`^${title}`),
  })

/** Shows the category titled `title`, as a click in the side menu does. */
const show = (title: string) => fireEvent.click(category(title))

/** The row of the setting labelled `label`. */
const row = (label: string) => {
  const found = screen.getByText(label).closest<HTMLElement>('.tr-setting')
  if (!found) throw new Error(`no row ${label}`)
  return within(found)
}

/** The page on `#settings`, opened from the review. */
async function renderPage(settings = settingsPayload()) {
  const server = fakeServer(payload())
  server.answerSettings(settings)
  location.hash = '#settings'
  render(<App />)
  await screen.findByRole('heading', { name: TITLE })
  await screen.findByRole('heading', { name: 'Settings' })
  return server
}

test('the side menu lists four categories with their counts; Display opens first', () => {
  renderSettings()
  const nav = within(screen.getByRole('navigation', { name: 'Settings' }))
  const names = nav
    .getAllByRole('button')
    .map((one) => one.textContent?.replace(/ settings$/, ''))
  expect(names).toEqual(['Display3', 'Agents5', 'Review5', 'Forge3'])
  expect(category('Display').getAttribute('aria-current')).toBe('page')
  expect(screen.getByRole('heading', { name: 'Display' })).toBeDefined()
  expect(screen.queryByRole('heading', { name: 'Agents' })).toBeNull()
  expect(screen.queryByText('Fix agents at a time')).toBeNull()
  show('Agents')
  expect(category('Agents').getAttribute('aria-current')).toBe('page')
  expect(category('Display').getAttribute('aria-current')).toBeNull()
  expect(screen.getByText('Fix agents at a time')).toBeDefined()
  expect(screen.queryByText('Theme')).toBeNull()
})

test('each category lists its options, their values, defaults and help', () => {
  renderSettings(
    settingsPayload({ theme: 'dark', maxFixAgents: 5, fixModel: 'claude-haiku-5-5' }),
  )
  expect(row('Theme').getByRole('button', { name: 'Dark', pressed: true })).toBeDefined()
  expect(row('Theme').getByText('Default: System')).toBeDefined()
  expect(
    row('Default view').getByRole('button', { name: 'Diff', pressed: true }),
  ).toBeDefined()
  show('Agents')
  expect(row('Fix agents at a time').getByRole('spinbutton')).toHaveProperty('value', '5')
  expect(row('Fix agents at a time').getByText('Default: 3')).toBeDefined()
  // A text with suggestions (a datalist) is a combobox to assistive tech.
  expect(row('Model for fixes').getByRole('combobox')).toHaveProperty(
    'value',
    'claude-haiku-5-5',
  )
  expect(row('Model for reviewers').getByRole('combobox')).toHaveProperty(
    'placeholder',
    "The session's model",
  )
  show('Review')
  expect(
    row('Lenses').getByRole('link', { name: 'Manage the lenses' }).getAttribute('href'),
  ).toBe('#settings/lenses')
  expect(row('Lenses').getByText(`${LENSES.length} in the recipe`)).toBeDefined()
  expect(
    row('Groups').getByRole('link', { name: 'Manage the groups' }).getAttribute('href'),
  ).toBe('#settings/lenses/groups')
  show('Forge')
  expect(
    row('Lists and posts with').getByRole('button', {
      name: 'From the remote',
      pressed: true,
    }),
  ).toBeDefined()
  expect(
    screen.getByText(/A change applies to the next agent, review or post/),
  ).toBeDefined()
  expect(
    screen.getByText('/Users/me/.config/tranchant/settings.json').closest('p')
      ?.textContent,
  ).toBe(
    'The same page from a review and from the app. Kept in /Users/me/.config/tranchant/settings.json, for every review on this machine.',
  )
})

test('a category with a setting changed from its default carries a dot', () => {
  renderSettings(
    settingsPayload(
      { theme: 'dark', view: 'list', fixModel: 'claude-opus-5-5', disabledLenses: ['x'] },
      { locked: { fixModel: 'TRANCHANT_MODEL' } },
    ),
  )
  expect(within(category('Display')).getByText('2 settings changed,')).toBeDefined()
  // What the environment sets is not the file's change: no dot.
  expect(category('Agents').querySelector('.tr-sx-dot')).toBeNull()
  // A lens turned off counts for Review, whose Lenses row holds it.
  expect(within(category('Review')).getByText('1 setting changed,')).toBeDefined()
  expect(category('Forge').querySelector('.tr-sx-dot')).toBeNull()
})

test('Find a setting searches every label and help: the matches by category, the others dimmed', () => {
  renderSettings()
  const find = screen.getByRole('searchbox', { name: 'Find a setting' })
  fireEvent.change(find, { target: { value: 'AGENT' } })
  expect(screen.getByRole('status').textContent).toMatch(
    /^\d+ settings match “AGENT”, in 2 categories\. Clear$/,
  )
  expect(screen.getByRole('heading', { name: 'Agents' })).toBeDefined()
  expect(screen.getByRole('heading', { name: 'Review' })).toBeDefined()
  expect(screen.queryByRole('heading', { name: 'Display' })).toBeNull()
  // Its help says it: "The agent that changes the working tree".
  expect(screen.getByText('Model for fixes')).toBeDefined()
  expect(screen.getByText('Lenses')).toBeDefined()
  // A row whose label and help do not say it stays out.
  expect(screen.queryByText('Model for verifiers')).toBeNull()
  expect(screen.queryByText('Default recipe')).toBeNull()
  expect(category('Display').getAttribute('data-dim')).toBe('true')
  expect(category('Agents').getAttribute('data-dim')).toBeNull()
  // No category is the one shown while searching.
  expect(category('Display').getAttribute('aria-current')).toBeNull()
  fireEvent.change(find, { target: { value: 'nothing says this' } })
  expect(
    screen.getByText('No setting says “nothing says this” in its name or its help.'),
  ).toBeDefined()
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
  expect(find).toHaveProperty('value', '')
  expect(screen.getByRole('heading', { name: 'Display' })).toBeDefined()
  // A category picked ends the search, and opens it.
  fireEvent.change(find, { target: { value: 'theme' } })
  show('Forge')
  expect(find).toHaveProperty('value', '')
  expect(screen.getByRole('heading', { name: 'Forge' })).toBeDefined()
})

test('a choice, a number and a text are saved as the whole file, a default unsetting its key', () => {
  const { onSave, saved } = renderSettings(settingsPayload({ theme: 'dark' }))
  fireEvent.click(row('Default view').getByRole('button', { name: 'List' }))
  expect(saved.at(-1)).toEqual({ theme: 'dark', view: 'list' })
  // Back to the default: the key leaves the file, not set to its default.
  fireEvent.click(row('Theme').getByRole('button', { name: 'System' }))
  expect(saved.at(-1)).toEqual({})
  show('Agents')
  const cap = row('Review agents at a time').getByRole('spinbutton')
  fireEvent.change(cap, { target: { value: '6' } })
  expect(onSave).toHaveBeenCalledTimes(2)
  fireEvent.blur(cap)
  expect(saved.at(-1)).toEqual({ theme: 'dark', maxReviewAgents: 6 })
  const model = row('Model for verifiers').getByRole('combobox')
  fireEvent.change(model, { target: { value: ' claude-haiku-5-5 ' } })
  fireEvent.keyDown(model, { key: 'Enter' })
  expect(saved.at(-1)).toEqual({ theme: 'dark', verifyModel: 'claude-haiku-5-5' })
  // Out of range: not sent (the server would refuse it), and the value in force shows again.
  fireEvent.change(cap, { target: { value: '12' } })
  fireEvent.blur(cap)
  expect(onSave).toHaveBeenCalledTimes(4)
  expect(cap).toHaveProperty('value', '3')
  // Escape gives up what was typed.
  fireEvent.change(model, { target: { value: 'opus' } })
  fireEvent.keyDown(model, { key: 'Escape' })
  expect(model).toHaveProperty('value', '')
  expect(onSave).toHaveBeenCalledTimes(4)
})

test('Reset shows on a changed option only, and resets it; Reset everything sends an empty file', () => {
  const { saved } = renderSettings(
    settingsPayload({ theme: 'dark', recipe: '/me/recipe.json' }),
  )
  expect(row('Default view').queryByRole('button', { name: /^Reset/ })).toBeNull()
  show('Review')
  fireEvent.click(
    row('Default recipe').getByRole('button', {
      name: 'Reset Default recipe to its default',
    }),
  )
  expect(saved.at(-1)).toEqual({ theme: 'dark' })
  fireEvent.click(screen.getByRole('button', { name: 'Reset everything to defaults' }))
  expect(saved.at(-1)).toEqual({})
})

test('Reset everything keeps what an environment variable locks: the page cannot show it', () => {
  const { saved } = renderSettings(
    settingsPayload(
      { theme: 'dark', fixModel: 'claude-opus-5-5' },
      { locked: { fixModel: 'TRANCHANT_MODEL' } },
    ),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Reset everything to defaults' }))
  expect(saved.at(-1)).toEqual({ fixModel: 'claude-opus-5-5' })
})

test('nothing changed: Reset everything is disabled', () => {
  renderSettings(settingsPayload())
  expect(
    screen.getByRole('button', { name: 'Reset everything to defaults' }),
  ).toHaveProperty('disabled', true)
})

test('an option an environment variable sets is read-only, the variable named', () => {
  renderSettings(
    settingsPayload(
      { fixModel: 'claude-haiku-5-5' },
      {
        locked: {
          fixModel: 'TRANCHANT_MODEL',
          reviewModel: 'TRANCHANT_MODEL',
          verifyModel: 'TRANCHANT_MODEL',
        },
      },
    ),
    { category: 'agents' },
  )
  for (const label of ['Model for fixes', 'Model for reviewers', 'Model for verifiers']) {
    const field = row(label).getByRole('combobox')
    expect(field).toHaveProperty('disabled', true)
    // The environment's value shows, not the file's.
    expect(field).toHaveProperty('value', 'claude-sonnet-5-5')
    expect(
      row(label).getByText(
        'Set by TRANCHANT_MODEL in this session: unset it to change it here.',
      ),
    ).toBeDefined()
    expect(row(label).queryByText(/^Default:/)).toBeNull()
  }
  // Locked keys count for nothing: Reset everything has nothing to reset.
  expect(
    screen.getByRole('button', { name: 'Reset everything to defaults' }),
  ).toHaveProperty('disabled', true)
  expect(row('Fix agents at a time').getByRole('spinbutton')).toHaveProperty(
    'disabled',
    false,
  )
})

test('offline, the values show read-only and the page says why', () => {
  renderSettings(settingsPayload({ theme: 'dark', maxFixAgents: 5 }), { offline: true })
  expect(
    row('Theme').getByRole('button', { name: 'Dark', pressed: true }),
  ).toHaveProperty('disabled', true)
  show('Agents')
  expect(row('Fix agents at a time').getByRole('spinbutton')).toHaveProperty(
    'disabled',
    true,
  )
  expect(row('Fix agents at a time').getByRole('spinbutton')).toHaveProperty('value', '5')
  expect(
    row('Fix agents at a time').getByRole('button', { name: /^Reset/ }),
  ).toHaveProperty('disabled', true)
  expect(
    screen.getByRole('button', { name: 'Reset everything to defaults' }),
  ).toHaveProperty('disabled', true)
  expect(
    screen.getAllByText(/Read-only while the server is unreachable/).length,
  ).toBeGreaterThan(0)
})

test('a settings file the server cannot read is said, and nothing is written', () => {
  const { onSave } = renderSettings(
    settingsPayload(
      {},
      {
        problem:
          '/Users/me/.config/tranchant/settings.json: theme: one of light, dark, system',
      },
    ),
  )
  expect(screen.getByRole('alert').textContent).toContain(
    'theme: one of light, dark, system',
  )
  expect(row('Theme').getByRole('button', { name: 'Dark' })).toHaveProperty(
    'disabled',
    true,
  )
  expect(onSave).not.toHaveBeenCalled()
})

test('a refusal shows until dismissed; an unreadable recipe shows in place of its lenses', () => {
  const { onDismiss } = renderSettings(
    settingsPayload(
      { recipe: '/me/none.json' },
      { lenses: [], recipeProblem: '/me/none.json: no such file' },
    ),
    { error: 'maxFixAgents: a whole number from 1 to 8', category: 'review' },
  )
  expect(screen.getByRole('status').textContent).toContain(
    'The change was not kept: maxFixAgents: a whole number from 1 to 8',
  )
  fireEvent.click(screen.getByRole('button', { name: 'dismiss' }))
  expect(onDismiss).toHaveBeenCalled()
  expect(
    row('Lenses').getByText(/The recipe cannot be read: \/me\/none\.json/),
  ).toBeDefined()
})

test('Posts as names the account of the CLI in force', async () => {
  const server = fakeServer(payload())
  server.answerAccount({ username: 'reviewer-bot', tool: 'gh' })
  render(
    <SettingsView
      settings={settingsPayload({ postWith: 'gh' })}
      category="forge"
      offline={false}
      onDismiss={() => undefined}
      onSave={() => undefined}
    />,
  )
  expect(await row('Posts as').findByText('reviewer-bot · gh')).toBeDefined()
})

test('on the page, a change is PUT, the answer shows, and a refusal is said', async () => {
  const server = await renderPage()
  fireEvent.click(row('Theme').getByRole('button', { name: 'Dark' }))
  await waitFor(() => expect(server.settingsPut()).toEqual({ theme: 'dark' }))
  await waitFor(() =>
    expect(
      row('Theme').getByRole('button', { name: 'Dark', pressed: true }),
    ).toBeDefined(),
  )
  // The theme applies at once, to this page too.
  expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
  server.refuseSettings('recipe: an absolute path to a recipe file, or ~/…')
  show('Review')
  const recipe = row('Default recipe').getByRole('textbox')
  fireEvent.change(recipe, { target: { value: 'relative.json' } })
  fireEvent.blur(recipe)
  expect((await screen.findByRole('status')).textContent).toContain(
    'The change was not kept: recipe: an absolute path to a recipe file, or ~/…',
  )
  // The file stays as it was: the theme still dark, the recipe unset.
  show('Display')
  expect(row('Theme').getByRole('button', { name: 'Dark', pressed: true })).toBeDefined()
  location.hash = ''
  document.documentElement.removeAttribute('data-theme')
})

test('a server without the settings route says so; the review still opens, its theme switch for the visit', async () => {
  const server = fakeServer(payload())
  server.answerSettings(undefined)
  location.hash = '#settings'
  render(<App />)
  await screen.findByRole('heading', { name: 'Settings' })
  expect(
    await screen.findByText(
      /This server answers no settings: it runs an older Tranchant/,
    ),
  ).toBeDefined()
  location.hash = ''
  await screen.findByRole('navigation', { name: 'Findings' })
  const header = document.querySelector<HTMLElement>('.tr-header')
  const toggle = within(header!).getByRole('button', {
    name: /^Switch to (dark|light) theme$/,
  })
  const other = /dark/.test(toggle.getAttribute('aria-label') ?? '') ? 'dark' : 'light'
  fireEvent.click(toggle)
  expect(document.documentElement.getAttribute('data-theme')).toBe(other)
  expect(server.settingsPut()).toBeUndefined()
  document.documentElement.removeAttribute('data-theme')
})

test('the settings changed under the page: the stream says so, and the page reads them again', async () => {
  const events = fakeEvents()
  const server = await renderPage()
  expect(
    row('Theme').getByRole('button', { name: 'System', pressed: true }),
  ).toBeDefined()
  server.answerSettings(settingsPayload({ theme: 'dark', maxFixAgents: 5 }))
  events.send('settings')
  await waitFor(() =>
    expect(
      row('Theme').getByRole('button', { name: 'Dark', pressed: true }),
    ).toBeDefined(),
  )
  show('Agents')
  expect(row('Fix agents at a time').getByRole('spinbutton')).toHaveProperty('value', '5')
  // The theme follows, as if picked here.
  expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
  location.hash = ''
  document.documentElement.removeAttribute('data-theme')
})

test('a refused theme switch on the review is said there too', async () => {
  const server = fakeServer(payload())
  server.refuseSettings(
    '/Users/me/.config/tranchant/settings.json: theme: one of light, dark, system',
  )
  render(<App />)
  await screen.findByRole('navigation', { name: 'Findings' })
  const header = document.querySelector<HTMLElement>('.tr-header')
  fireEvent.click(
    within(header!).getByRole('button', { name: /^Switch to (dark|light) theme$/ }),
  )
  expect((await screen.findByRole('status')).textContent).toContain(
    'The change was not kept: /Users/me/.config/tranchant/settings.json: theme: one of light, dark, system',
  )
  fireEvent.click(screen.getByRole('button', { name: 'dismiss' }))
  expect(screen.queryByRole('status')).toBeNull()
})

test("Run a group's process is off by default, and On saves it", () => {
  const { saved } = renderSettings(settingsPayload(), { category: 'review' })
  const setting = row('Run a group’s process')
  expect(setting.getByRole('button', { name: 'Off', pressed: true })).toBeDefined()
  expect(setting.getByText('Default: Off')).toBeDefined()
  fireEvent.click(setting.getByRole('button', { name: 'On' }))
  expect(saved).toEqual([{ runProcesses: true }])
})

test("Run a group's process, on in the file, is reset to its default", () => {
  const { saved } = renderSettings(settingsPayload({ runProcesses: true }), {
    category: 'review',
  })
  const setting = row('Run a group’s process')
  expect(setting.getByRole('button', { name: 'On', pressed: true })).toBeDefined()
  fireEvent.click(
    setting.getByRole('button', { name: 'Reset Run a group’s process to its default' }),
  )
  expect(saved).toEqual([{}])
})

test('#settings/<category> opens the page on that category', async () => {
  const server = fakeServer(payload())
  server.answerSettings(settingsPayload())
  location.hash = '#settings/agents'
  render(<App />)
  await screen.findByRole('heading', { name: 'Agents' })
  expect(category('Agents').getAttribute('aria-current')).toBe('page')
  location.hash = '#settings/forge'
  await screen.findByRole('heading', { name: 'Forge' })
  location.hash = ''
})

test('Forge: both CLIs logged in, each says who; the choice of CLI shows', async () => {
  renderSettings(settingsPayload(), { category: 'forge' })
  const logins = row('Logged in')
  expect(await logins.findByText('me on gitlab.com')).toBeDefined()
  expect(logins.getByText('me on github.com')).toBeDefined()
  expect(
    row('Lists and posts with').getByRole('button', { name: 'gh', pressed: false }),
  ).toBeDefined()
})

test('Forge: one CLI logged in, no choice to make; Check again asks again', async () => {
  const server = fakeServer(payload())
  server.answerLogins({
    uses: 'glab',
    logins: [
      { tool: 'glab', host: 'gitlab.com', ok: true, who: 'neolitec' },
      {
        tool: 'gh',
        host: 'github.com',
        ok: false,
        said: 'You are not logged into any GitHub hosts.',
        command: 'gh auth login',
      },
    ],
  })
  render(
    <SettingsView
      settings={settingsPayload()}
      category="forge"
      offline={false}
      onDismiss={() => undefined}
      onSave={() => undefined}
    />,
  )
  const cli = row('Lists and posts with')
  expect(await cli.findByText('glab · the only CLI logged in')).toBeDefined()
  expect(
    cli.getByText('No choice to make: it shows once gh is logged in too.'),
  ).toBeDefined()
  expect(cli.queryByRole('button', { name: 'gh' })).toBeNull()
  const logins = row('Logged in')
  expect(logins.getByText('neolitec on gitlab.com')).toBeDefined()
  expect(logins.getByText('gh auth login')).toBeDefined()
  const asked = () =>
    server.fetch.mock.calls.filter(([url]) => url === '/api/logins').length
  const before = asked()
  server.answerLogins({
    uses: 'glab',
    logins: [
      { tool: 'glab', host: 'gitlab.com', ok: true, who: 'neolitec' },
      { tool: 'gh', host: 'github.com', ok: true, who: 'neolitec' },
    ],
  })
  fireEvent.click(logins.getByRole('button', { name: 'Check again' }))
  expect(
    await row('Lists and posts with').findByRole('button', { name: 'gh' }),
  ).toBeDefined()
  expect(asked()).toBe(before + 1)
})

test('Forge: one CLI logged in but another named in the file, the choice stays to change it back', async () => {
  const server = fakeServer(payload())
  server.answerLogins({
    uses: 'glab',
    logins: [
      { tool: 'glab', host: 'gitlab.com', ok: true },
      { tool: 'gh', host: 'github.com', ok: false, said: 'not logged in' },
    ],
  })
  render(
    <SettingsView
      settings={settingsPayload({ postWith: 'gh' })}
      category="forge"
      offline={false}
      onDismiss={() => undefined}
      onSave={() => undefined}
    />,
  )
  expect(await row('Logged in').findByText('logged in on gitlab.com')).toBeDefined()
  expect(
    row('Lists and posts with').getByRole('button', { name: 'gh', pressed: true }),
  ).toBeDefined()
})

test('Forge: a server without the logins route says it does not know', async () => {
  const server = fakeServer(payload())
  server.answerLogins(undefined)
  render(
    <SettingsView
      settings={settingsPayload()}
      category="forge"
      offline={false}
      onDismiss={() => undefined}
      onSave={() => undefined}
    />,
  )
  expect(await row('Logged in').findByText('Not known: not found')).toBeDefined()
  expect(
    row('Lists and posts with').getByRole('button', { name: 'From the remote' }),
  ).toBeDefined()
})

test('from the app: back to the list, the lenses and groups counted, not changed', () => {
  renderSettings(settingsPayload(), { from: 'app', category: 'review' })
  expect(
    screen.getByRole('link', { name: 'Back to the list' }).getAttribute('href'),
  ).toBe('#')
  expect(row('Lenses').queryByRole('link')).toBeNull()
  expect(row('Groups').queryByRole('link')).toBeNull()
  expect(row('Lenses').getByText(/adding a lens starts an agent/)).toBeDefined()
  expect(row('Lenses').getByText(`${LENSES.length} in the recipe`)).toBeDefined()
})

test.each(['glab', null] as const)(
  'Forge: the one CLI logged in is not the one the origin asks for (%s), the choice stays',
  async (uses) => {
    const server = fakeServer(payload())
    server.answerLogins({
      uses,
      ...(uses === null && { reason: 'neither GitHub nor GitLab' }),
      logins: [
        { tool: 'glab', host: 'gitlab.com', ok: false, said: 'not logged in' },
        { tool: 'gh', host: 'github.com', ok: true, who: 'me' },
      ],
    })
    render(
      <SettingsView
        settings={settingsPayload()}
        category="forge"
        offline={false}
        onDismiss={() => undefined}
        onSave={() => undefined}
      />,
    )
    expect(await row('Logged in').findByText('me on github.com')).toBeDefined()
    // Only glab could post to a GitLab origin; an unknown host needs one named.
    expect(
      row('Lists and posts with').getByRole('button', { name: 'glab' }),
    ).toBeDefined()
    expect(screen.queryByText(/the only CLI logged in/)).toBeNull()
  },
)

test('gh and glab are asked only once Forge shows, and not again on each category', async () => {
  const { server } = renderSettings()
  const asked = () =>
    server.fetch.mock.calls.filter(([url]) => url === '/api/logins').length
  show('Agents')
  expect(asked()).toBe(0)
  show('Forge')
  await row('Logged in').findByText('me on github.com')
  show('Display')
  show('Forge')
  await row('Logged in').findByText('me on github.com')
  expect(asked()).toBe(1)
})

test('on the page, a category picked moves the hash; a link to another opens it', async () => {
  await renderPage()
  location.hash = '#settings'
  show('Forge')
  expect(location.hash).toBe('#settings/forge')
  await screen.findByRole('heading', { name: 'Forge' })
  location.hash = '#settings/review'
  await screen.findByRole('heading', { name: 'Review' })
  expect(category('Review').getAttribute('aria-current')).toBe('page')
  location.hash = ''
})
