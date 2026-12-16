import { type ReactNode, useState } from 'react'
import { type Login, type SettingsChange, useAccount, useLogins } from './api'
import {
  CATEGORIES,
  type CategoryId,
  isChanged,
  isSettingsHash,
  KNOWN_MODELS,
  MAX_AGENTS,
  says,
  type SettingKey,
  type SettingsPayload,
  type SettingsValues,
  withSetting,
} from './settings'

interface Props {
  /** undefined while the settings load, or when the server cannot answer them. */
  settings: SettingsPayload | undefined
  /** The server is unreachable: the values show, nothing changes. */
  offline: boolean
  /** The server answers no settings (an older one): nothing to show. */
  unavailable?: boolean | undefined
  /** The server's last refusal of a change. */
  error?: string | undefined
  onDismiss: () => void
  /** Saves the file as `change` makes it from the file as it stands. */
  onSave: (change: SettingsChange) => void
  /** Where it opened: a review's page, or the app's (home.mjs), which cannot change the lenses. */
  from?: 'review' | 'app' | undefined
  /** The category it opens on; Display when none. */
  category?: CategoryId | undefined
}

/** A key whose value is a string the person types. */
type TextKey = 'fixModel' | 'reviewModel' | 'verifyModel' | 'recipe' | 'terminal'
/** A key whose value is one of a few words, shown as a segment of buttons. */
type ChoiceKey = 'theme' | 'view' | 'summary' | 'postWith'
type CapKey = 'maxFixAgents' | 'maxReviewAgents'

/** Each choice key's values and their labels: a value is one the server accepts. */
const CHOICES: { [K in ChoiceKey]: readonly (readonly [SettingsValues[K], string])[] } = {
  theme: [
    ['light', 'Light'],
    ['dark', 'Dark'],
    ['system', 'System'],
  ],
  view: [
    ['diff', 'Diff'],
    ['list', 'List'],
  ],
  summary: [
    ['open', 'Open'],
    ['closed', 'Closed'],
  ],
  postWith: [
    ['auto', 'From the remote'],
    ['glab', 'glab'],
    ['gh', 'gh'],
  ],
}

const KEYS: readonly SettingKey[] = [
  'theme',
  'view',
  'summary',
  'fixModel',
  'reviewModel',
  'verifyModel',
  'maxFixAgents',
  'maxReviewAgents',
  'terminal',
  'recipe',
  'startReview',
  'runProcesses',
  'disabledLenses',
  'lensModels',
  'postWith',
]

const isChoiceKey = (key: SettingKey): key is ChoiceKey => Object.hasOwn(CHOICES, key)

const LABELS: Record<SettingKey, string> = {
  theme: 'Theme',
  view: 'Default view',
  summary: 'Summary at start',
  fixModel: 'Model for fixes',
  reviewModel: 'Model for reviewers',
  verifyModel: 'Model for verifiers',
  maxFixAgents: 'Fix agents at a time',
  maxReviewAgents: 'Review agents at a time',
  terminal: 'Terminal',
  recipe: 'Default recipe',
  startReview: 'Start the review by itself',
  runProcesses: 'Run a group’s process',
  disabledLenses: 'Lenses',
  lensModels: "Lenses' models",
  postWith: 'Lists and posts with',
}

const HELP: Record<SettingKey, string> = {
  theme: "The page's colors. System follows the operating system.",
  view: 'The view a review opens in. The Diff / List toggle still switches it for the session.',
  summary: 'Whether the summary is open when a review opens.',
  fixModel: 'The agent that changes the working tree, one per finding.',
  reviewModel:
    'One per lens of the recipe; the summary agent and a discussion\u2019s too.',
  verifyModel: 'One per finding, re-reading the code. A cheaper model does well here.',
  maxFixAgents: 'The other fixes wait in the queue.',
  maxReviewAgents:
    'Reviewers, verifiers and discussions together; as many lens cleanings, apart.',
  terminal:
    'Where the app (tranchant in a terminal) opens Claude Code when it has no background sessions, or to trust a folder. Empty, Tranchant finds one: Terminal on macOS; $TERMINAL, x-terminal-emulator, gnome-terminal, konsole or kitty on Linux; Windows Terminal on Windows. Name another, or give your own command: {command} is the session, {dir} the project.',
  recipe:
    "A file in the recipe's shape, used when a run names none. --recipe on a run still wins.",
  startReview:
    'Off, /tranchant review builds the lenses, then waits: you check what runs, turn lenses off for this review, and start it. --no-start or --start on a run wins, for that run only.',
  runProcesses:
    'On, a review of a group that holds a process runs it as its source wrote it, by one runner agent, beside the group’s lenses. Off, its lenses run alone, and a group with no lens cannot be reviewed. It needs Claude Code 2.1.332 or later.',
  disabledLenses:
    'One reviewer agent per lens: the recipe’s, and those you add for this project or for every project.',
  lensModels: 'By lens of the recipe, its reviewer’s model.',
  postWith:
    'The CLI that lists the pull or merge requests on the home (/tranchant), opens issues and posts. From the remote reads the project’s origin; name one for a host neither CLI recognises.',
}

/** Each category's title and what it holds, as its section's head says. */
const CATEGORY_TEXT: Record<CategoryId, { title: string; about: string }> = {
  display: { title: 'Display', about: 'How the page looks, and how a review opens.' },
  agents: {
    title: 'Agents',
    about:
      'The models the agents run on, how many run at once, and the terminal the app opens Claude Code in. A change applies to the next agent started.',
  },
  review: { title: 'Review', about: 'What a review runs, and when it starts.' },
  forge: {
    title: 'Forge',
    about:
      'The CLI that lists the pull or merge requests, posts comments and opens issues, logged in as you. Tranchant never asks for a token and keeps none.',
  },
}

const GROUPS_HELP =
  'Named sets of lenses; a group may run a team’s review process as written. --group runs one.'
const LOGINS_HELP =
  'Read with glab auth status and gh auth status. A CLI not logged in lists nothing and posts nothing.'
const ACCOUNT_HELP =
  'The login of that CLI. Change it with glab auth login or gh auth login.'
/** Why the app shows the lenses and groups without changing them. */
const FROM_A_REVIEW =
  'Changed from a review’s Settings: adding a lens starts an agent, which a review’s session runs.'

/** One setting as the page lists it: what the search reads, and whether it differs from its default. */
interface Option {
  id: string
  label: string
  help: string
  changed: boolean
  node: ReactNode
}

const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`

const SESSION_MODEL = "The session's model"
const PLUGIN_RECIPE = "The plugin's (agents/review/recipe.json)"

/** What the default of `key` reads as, under its control. */
function defaultText(key: SettingKey, defaults: SettingsValues, lenses: number): string {
  if (isChoiceKey(key)) {
    const choices: readonly (readonly [string, string])[] = CHOICES[key]
    return choices.find(([value]) => value === defaults[key])?.[1] ?? defaults[key]
  }
  if (key === 'disabledLenses') return lenses ? `all ${lenses}` : 'all'
  if (key === 'startReview' || key === 'runProcesses') return defaults[key] ? 'On' : 'Off'
  if (key === 'lensModels') return 'the reviewers’'
  if (key === 'recipe') return "the plugin's"
  if (key === 'terminal') return 'found by itself'
  if (key === 'fixModel' || key === 'reviewModel' || key === 'verifyModel')
    return "the session's"
  return String(defaults[key])
}

const LOCK = (
  <svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">
    <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </g>
  </svg>
)

/**
 * A text or number the person types, kept until Enter or the field loses
 * focus. Mounted anew (its key) when the server's value changes.
 */
function Field({
  id,
  labelledBy,
  type,
  value,
  placeholder,
  list,
  min,
  max,
  disabled,
  onCommit,
}: {
  id: string
  labelledBy: string
  type: 'text' | 'number'
  value: string
  placeholder?: string | undefined
  list?: string | undefined
  min?: number | undefined
  max?: number | undefined
  disabled: boolean
  onCommit: (value: string) => void
}) {
  const [draft, setDraft] = useState(value)
  // Back to the value in force: a change accepted mounts the field anew with the new one.
  const commit = () => {
    if (draft.trim() !== value) onCommit(draft.trim())
    setDraft(value)
  }
  return (
    <input
      id={id}
      type={type}
      className={`tr-input ${type === 'number' ? 'tr-number' : 'tr-text'}`}
      aria-labelledby={labelledBy}
      value={draft}
      placeholder={placeholder}
      list={list}
      min={min}
      max={max}
      disabled={disabled}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          commit()
        } else if (event.key === 'Escape') setDraft(value)
      }}
    />
  )
}

/** A setting's row: its label and help beside its control. */
function row(
  id: string,
  label: string,
  help: string,
  control: ReactNode,
  changed = false,
): Option {
  return {
    id,
    label,
    help,
    changed,
    node: (
      <div className="tr-setting" key={id}>
        <div>
          <div className="tr-setting-label" id={`tr-setting-${id}`}>
            {label}
          </div>
          <p className="tr-setting-help">{help}</p>
        </div>
        <div className="tr-setting-control">{control}</div>
      </div>
    ),
  }
}

export function SettingsView({
  settings,
  offline,
  unavailable = false,
  error,
  onDismiss,
  onSave,
  from = 'review',
  category: initial,
}: Props) {
  const [category, setCategory] = useState<CategoryId>(initial ?? 'display')
  const [query, setQuery] = useState('')
  // The hash moved (a link, the browser's back): its category shows, the search ends.
  const [opened, setOpened] = useState(initial)
  if (opened !== initial) {
    setOpened(initial)
    setCategory(initial ?? 'display')
    setQuery('')
  }
  const searching = query.trim() !== ''
  // gh and glab are asked only once Forge shows, or a search may show its rows.
  const logins = useLogins(settings !== undefined && (category === 'forge' || searching))
  if (!settings) {
    return (
      <main className="tr-settings" aria-labelledby="tr-settings-title">
        <div className="tr-settings-head">
          <Back from={from} />
          <h2 id="tr-settings-title">Settings</h2>
        </div>
        <p className="tr-muted">
          {offline
            ? 'The settings cannot be read while the server is unreachable.'
            : unavailable
              ? from === 'app'
                ? 'This app answers no settings: it runs an older Tranchant. Quit it, then run tranchant again.'
                : 'This server answers no settings: it runs an older Tranchant. /tranchant stop, then open the review again.'
              : 'Loading the settings…'}
        </p>
      </main>
    )
  }
  const { values, defaults, locked, lenses } = settings
  const stored = settings.settings
  // A file this Tranchant cannot read is never written over: read-only until mended.
  const frozen = offline || settings.problem !== undefined
  // From the file as it stands when the save runs: two quick changes both land.
  const set = <K extends SettingKey>(key: K, value: SettingsValues[K] | null) =>
    onSave((current) => withSetting(current, defaults, key, value))
  const lockedKeys = new Set<string>(KEYS.filter((key) => locked[key] !== undefined))
  // What the environment sets, the page cannot show: a reset leaves it as the file has it.
  const resetAll = () =>
    onSave((current) =>
      Object.fromEntries(Object.entries(current).filter(([key]) => lockedKeys.has(key))),
    )
  const changedKey = (key: SettingKey) => !locked[key] && isChanged(key, stored, defaults)
  const anyChanged = KEYS.some(changedKey)

  /** A key's row: its control, then its lock, or its default and Reset. */
  function keyRow(key: SettingKey, control: ReactNode): Option {
    const lock = locked[key]
    const changed = changedKey(key)
    return row(
      key,
      LABELS[key],
      HELP[key],
      <>
        {control}
        {lock ? (
          <span className="tr-setting-lock">
            {LOCK}
            Set by {lock} in this session: unset it to change it here.
          </span>
        ) : (
          <span className="tr-setting-default">
            Default: {defaultText(key, defaults, lenses.length)}
            {changed && (
              <button
                type="button"
                className="tr-btn tr-btn--link"
                aria-label={`Reset ${LABELS[key]} to its default`}
                disabled={frozen}
                onClick={() => set(key, null)}
              >
                Reset
              </button>
            )}
          </span>
        )}
      </>,
      changed,
    )
  }

  const segment = (key: ChoiceKey) =>
    keyRow(
      key,
      <div className="tr-segment" role="group" aria-labelledby={`tr-setting-${key}`}>
        {CHOICES[key].map(([value, label]) => {
          const pressed = values[key] === value
          return (
            <button
              key={value}
              type="button"
              className={`tr-btn tr-btn--small ${pressed ? 'tr-btn--primary' : ''}`}
              aria-pressed={pressed}
              disabled={frozen || !!locked[key]}
              onClick={() => set(key, value)}
            >
              {label}
            </button>
          )
        })}
      </div>,
    )

  const onOff = (key: 'startReview' | 'runProcesses') =>
    keyRow(
      key,
      <div className="tr-segment" role="group" aria-labelledby={`tr-setting-${key}`}>
        {(
          [
            [true, 'On'],
            [false, 'Off'],
          ] as const
        ).map(([value, label]) => {
          const pressed = values[key] === value
          return (
            <button
              key={label}
              type="button"
              className={`tr-btn tr-btn--small ${pressed ? 'tr-btn--primary' : ''}`}
              aria-pressed={pressed}
              disabled={frozen || !!locked[key]}
              onClick={() => set(key, value)}
            >
              {label}
            </button>
          )
        })}
      </div>,
    )

  const text = (key: TextKey, placeholder: string, list?: string) =>
    keyRow(
      key,
      <Field
        key={values[key] ?? ''}
        id={`tr-field-${key}`}
        labelledBy={`tr-setting-${key}`}
        type="text"
        value={values[key] ?? ''}
        placeholder={placeholder}
        list={list}
        disabled={frozen || !!locked[key]}
        onCommit={(value) => set(key, value || null)}
      />,
    )

  const cap = (key: CapKey) =>
    keyRow(
      key,
      <Field
        key={values[key]}
        id={`tr-field-${key}`}
        labelledBy={`tr-setting-${key}`}
        type="number"
        value={String(values[key])}
        min={1}
        max={MAX_AGENTS}
        disabled={frozen || !!locked[key]}
        onCommit={(value) => {
          const number = Number(value)
          // Out of range or not a number: the server would refuse it; the field shows the value kept.
          if (Number.isInteger(number) && number >= 1 && number <= MAX_AGENTS)
            set(key, number)
        }}
      />,
    )

  const running = settings.lensSet?.lenses.filter((lens) => lens.runs).length
  const all = settings.lensSet?.lenses.length
  const lensesRow = row(
    'lenses',
    'Lenses',
    HELP.disabledLenses,
    <>
      {settings.recipeProblem && (
        <p className="tr-setting-value tr-error">
          The recipe cannot be read: {settings.recipeProblem}
        </p>
      )}
      {from === 'review' && (
        <a className="tr-btn tr-btn--small" href="#settings/lenses">
          Manage the lenses
        </a>
      )}
      <span className="tr-setting-default">
        {running === undefined
          ? `${lenses.length} in the recipe`
          : `${running} of ${all ?? running} run on this project`}
      </span>
      {from === 'app' && <span className="tr-setting-default">{FROM_A_REVIEW}</span>}
    </>,
    changedKey('disabledLenses') || changedKey('lensModels'),
  )

  const groups = settings.groups
  const groupsRow = row(
    'groups',
    'Groups',
    GROUPS_HELP,
    <>
      {groups?.problem && (
        <p className="tr-setting-value tr-error">
          The groups cannot be read: {groups.problem}
        </p>
      )}
      {from === 'review' && (
        <a className="tr-btn tr-btn--small" href="#settings/lenses/groups">
          Manage the groups
        </a>
      )}
      <span className="tr-setting-default">
        {!groups?.list.length
          ? 'No group yet: a review runs every lens that is on.'
          : `${plural(groups.list.length, 'group', 'groups')}${groups.default ? `, default ${groups.default}` : ', no default'}`}
      </span>
      {from === 'app' && <span className="tr-setting-default">{FROM_A_REVIEW}</span>}
    </>,
  )

  const known = logins.logins
  const loggedIn = known?.logins.filter((one) => one.ok) ?? []
  const loggedOut = known?.logins.find((one) => !one.ok)
  // One CLI logged in, the one the project's origin asks for, and none named: nothing to choose.
  const only =
    loggedIn.length === 1 &&
    loggedIn[0]?.tool === known?.uses &&
    values.postWith === 'auto' &&
    !locked.postWith
      ? loggedIn[0]
      : undefined
  const postWithRow = only
    ? row(
        'postWith',
        LABELS.postWith,
        HELP.postWith,
        <>
          <span className="tr-setting-value" aria-labelledby="tr-setting-postWith">
            {only.tool} · the only CLI logged in
          </span>
          {loggedOut && (
            <span className="tr-setting-default">
              No choice to make: it shows once {loggedOut.tool} is logged in too.
            </span>
          )}
        </>,
      )
    : segment('postWith')

  const loginsRow = row(
    'logins',
    'Logged in',
    LOGINS_HELP,
    <>
      {logins.error ? (
        <span className="tr-setting-value">Not known: {logins.error}</span>
      ) : known ? (
        <ul className="tr-sx-logins" aria-labelledby="tr-setting-logins">
          {known.logins.map((one) => (
            <LoginLine key={one.tool} login={one} />
          ))}
        </ul>
      ) : (
        <span className="tr-setting-value">Asking glab and gh…</span>
      )}
      <button
        type="button"
        className="tr-btn tr-btn--small"
        disabled={offline || (!known && !logins.error)}
        onClick={logins.reload}
      >
        Check again
      </button>
    </>,
  )

  const accountRow = row(
    'account',
    'Posts as',
    ACCOUNT_HELP,
    <AccountValue key={values.postWith} postWith={values.postWith} />,
  )

  const options: Record<CategoryId, Option[]> = {
    display: [segment('theme'), segment('view'), segment('summary')],
    agents: [
      text('fixModel', SESSION_MODEL, 'tr-models'),
      text('reviewModel', SESSION_MODEL, 'tr-models'),
      text('verifyModel', SESSION_MODEL, 'tr-models'),
      cap('maxFixAgents'),
      cap('maxReviewAgents'),
      text('terminal', 'Found by itself'),
    ],
    review: [
      text('recipe', PLUGIN_RECIPE),
      onOff('startReview'),
      onOff('runProcesses'),
      lensesRow,
      groupsRow,
    ],
    forge: [postWithRow, loginsRow, accountRow],
  }

  const built = CATEGORIES.map((id) => {
    const rows = options[id]
    return {
      id,
      rows,
      hits: rows.filter((one) => says(query, one.label, one.help)),
      changed: rows.filter((one) => one.changed).length,
    }
  })
  const shown = searching
    ? built.filter((one) => one.hits.length > 0)
    : built.filter((one) => one.id === category)
  const found = built.reduce((sum, one) => sum + one.hits.length, 0)

  return (
    <div className="tr-settings tr-sx">
      <nav className="tr-sx-nav" aria-label="Settings">
        <Back from={from} />
        <h2 id="tr-settings-title">Settings</h2>
        <div className="tr-sx-find">
          {SEARCH}
          <label className="tr-sr" htmlFor="tr-sx-q">
            Find a setting
          </label>
          <input
            id="tr-sx-q"
            className="tr-input"
            type="search"
            value={query}
            placeholder="Find a setting"
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
        </div>
        <ul className="tr-sx-cats">
          {built.map((one) => {
            const changedText = `${plural(one.changed, 'setting', 'settings')} changed`
            return (
              <li key={one.id}>
                <button
                  type="button"
                  className="tr-sx-cat"
                  aria-current={!searching && one.id === category ? 'page' : undefined}
                  data-dim={searching && one.hits.length === 0 ? 'true' : undefined}
                  onClick={() => {
                    setCategory(one.id)
                    setQuery('')
                    // The hash follows where the page routes by it: a reload, or the browser's back, opens it again.
                    if (isSettingsHash(location.hash))
                      location.hash = `#settings/${one.id}`
                  }}
                >
                  <span>{CATEGORY_TEXT[one.id].title}</span>
                  <span className="tr-sx-badge">
                    {one.changed > 0 && (
                      <>
                        <span className="tr-sx-dot" title={changedText} />
                        <span className="tr-sr">{changedText}, </span>
                      </>
                    )}
                    {searching ? one.hits.length : one.rows.length}
                    <span className="tr-sr"> settings</span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
        <p className="tr-sx-kept">
          The same page from a review and from the app.{' '}
          {offline ? (
            'Read-only while the server is unreachable: nothing you change here would be kept.'
          ) : (
            <>
              Kept in <code>{settings.path}</code>, for every review on this machine.
            </>
          )}
        </p>
      </nav>

      <main
        className="tr-sx-main"
        aria-label={
          searching
            ? `Settings matching ${query.trim()}`
            : `Settings: ${CATEGORY_TEXT[category].title}`
        }
      >
        {settings.problem && (
          <p className="tr-notice" role="alert">
            The settings file cannot be read, so the defaults apply and nothing is written
            until it is mended or removed: {settings.problem}
          </p>
        )}
        {error && (
          <p className="tr-notice" role="status">
            The change was not kept: {error}
            <button type="button" className="tr-btn tr-btn--link" onClick={onDismiss}>
              dismiss
            </button>
          </p>
        )}
        {searching && (
          <p className="tr-sx-found" role="status">
            {plural(found, 'setting matches', 'settings match')} “{query.trim()}”, in{' '}
            {plural(shown.length, 'category', 'categories')}.{' '}
            <button
              type="button"
              className="tr-btn tr-btn--link"
              onClick={() => setQuery('')}
            >
              Clear
            </button>
          </p>
        )}
        {searching && found === 0 && (
          <div className="tr-sx-empty">
            No setting says “{query.trim()}” in its name or its help.
          </div>
        )}
        <datalist id="tr-models">
          {KNOWN_MODELS.map((model) => (
            <option key={model} value={model} />
          ))}
        </datalist>
        {shown.map((one) => (
          <section
            key={one.id}
            className="tr-section"
            aria-labelledby={`tr-settings-${one.id}`}
          >
            <div className="tr-sx-head">
              <h3 id={`tr-settings-${one.id}`}>{CATEGORY_TEXT[one.id].title}</h3>
              <p>{CATEGORY_TEXT[one.id].about}</p>
            </div>
            {(searching ? one.hits : one.rows).map((option) => option.node)}
          </section>
        ))}
        <div className="tr-settings-foot">
          <button
            type="button"
            className="tr-btn"
            disabled={frozen || !anyChanged}
            onClick={resetAll}
          >
            Reset everything to defaults
          </button>
          <span className="tr-muted">
            {offline
              ? 'Read-only while the server is unreachable: nothing you change here would be kept.'
              : 'A change applies to the next agent, review or post; agents already running keep the settings they started with.'}
          </span>
        </div>
      </main>
    </div>
  )
}

const CHECK = (
  <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true">
    <path
      d="M5 12.5l4.5 4.5L19 7.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
)

const SEARCH = (
  <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
    <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="11" cy="11" r="6.5" />
      <path d="M20 20l-4.2-4.2" />
    </g>
  </svg>
)

/** One CLI's login: who the user is on its host, or the command that logs in. */
function LoginLine({ login }: { login: Login }) {
  return (
    <li>
      <span className={`tr-hm-who ${login.ok ? '' : 'tr-sx-out'}`}>
        {login.ok && CHECK}
        {login.tool}
      </span>{' '}
      {login.ok ? (
        `${login.who ?? 'logged in'} on ${login.host}`
      ) : login.command ? (
        <>
          not logged in on {login.host} · run <code>{login.command}</code>
        </>
      ) : (
        `not logged in on ${login.host}: ${login.said ?? 'it does not answer'}`
      )}
    </li>
  )
}

/** Who the server posts as, asked again (its key) when the CLI changes. */
function AccountValue({ postWith }: { postWith: SettingsValues['postWith'] }) {
  const account = useAccount(true)
  const tool = account?.tool ?? (postWith === 'auto' ? 'glab' : postWith)
  return (
    <span className="tr-setting-value" aria-labelledby="tr-setting-account">
      {account === undefined
        ? 'Asking…'
        : account.username
          ? `${account.username} · ${tool}`
          : `Not logged in, or ${tool} is not installed`}
    </span>
  )
}

/** Back to where the Settings opened from: the review, or the app's list. */
function Back({ from }: { from: 'review' | 'app' }) {
  return (
    <a className="tr-btn tr-btn--link tr-settings-back" href="#">
      <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
        <path
          d="M15 6l-6 6 6 6"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {from === 'app' ? 'Back to the list' : 'Back to the review'}
    </a>
  )
}
