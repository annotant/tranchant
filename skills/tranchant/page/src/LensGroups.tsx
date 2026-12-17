import { useState } from 'react'
import type { LensDone, LensRoute } from './api'
import { GroupIcon, groupOptionText, inStages, stagesText } from './GroupIcon'
import { StatusWord } from './ProcessReports'
import type {
  CleaningEntry,
  GroupMember,
  GroupProcess,
  GroupScope,
  GroupsPayload,
  LensEntry,
  LensGroup,
  LensScope,
  ProcessStep,
  ProcessTable,
  Slot,
  SlotName,
  StepsChanged,
} from './settings'
import { FollowsField } from './Follows'
import { groupHistoryOf } from './tokens'

/** A group's name, as a lens's: `--group <name>`. */
const GROUP_NAME = /^[\w-]{1,40}$/

/** Past this many lenses in a group, the editor warns of their cost, as the lenses' list does. */
const MANY = 12

/** How a row names a lens's scope after its name: `conventions of this project`. */
const SCOPE_WORDS: Record<LensScope, string> = {
  local: 'of this project',
  global: 'global',
  recipe: 'built-in',
}

const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`

const keyOf = (one: GroupMember) => `${one.scope}:${one.name}`

const isMember = (members: readonly GroupMember[], one: GroupMember) =>
  members.some((member) => member.scope === one.scope && member.name === one.name)

/** The groups `lens` is in, by name. */
export const groupsOf = (groups: readonly LensGroup[], lens: GroupMember) =>
  groups.filter((group) => isMember(group.lenses, lens)).map((group) => group.name)

/** A member's chip: a built-in lens by its name, another with its scope. */
const chipOf = (one: GroupMember) =>
  one.scope === 'recipe'
    ? one.name
    : `${one.name} · ${one.scope === 'local' ? 'project' : 'global'}`

/** Where a group lies, as its row and its editor say it. */
const KIND_WORDS: Record<GroupScope, string> = {
  local: 'this project',
  global: 'global',
}

/**
 * A draft's lenses as a group keeps them: those here, and in a global group
 * a built-in lens not here, which another project's recipe may have, unless
 * a lens of its name is checked; any other lens not here is gone.
 */
const keptOf = (
  members: readonly GroupMember[],
  scope: GroupScope,
  known: (one: GroupMember) => boolean,
) =>
  members.filter(
    (one) =>
      known(one) ||
      (scope === 'global' &&
        one.scope === 'recipe' &&
        !members.some((other) => other.name === one.name && known(other))),
  )

/** The lens of the same name as `lens`, another one, among `among`: one lens per name in a group. */
const twinOf = (lens: LensEntry, among: readonly GroupMember[]) =>
  among.find((one) => one.name === lens.name && !isMember([lens], one))

/** Who does a slot's work: Tranchant's own step, the process's, or both. */
type SlotChoice = Slot | 'tranchant'

type Slots = Record<SlotName, SlotChoice>

interface Draft {
  name: string
  /** Undefined for a group being made until the person picks where it lies. */
  scope: GroupScope | undefined
  members: GroupMember[]
  /** The slots of the group's process the person chose anew: the others stay as saved. */
  slots?: Partial<Slots> | undefined
}

const slotsOf = (process: GroupProcess): Slots => ({
  summary: process.summary ?? 'tranchant',
  verification: process.verification ?? 'tranchant',
})

const draftOf = (group: LensGroup): Draft => ({
  name: group.name,
  scope: group.scope,
  members: [...group.lenses],
})

/** What Tranchant does with a step of each kind, and its chip. */
const STEP_ROLES: Record<ProcessStep['kind'], readonly [string, string]> = {
  stage: ['watched, run as written', 'tr-chip tr-chip--ready'],
  setup: ['run as written, not shown', 'tr-chip tr-chip--tag-suggestion'],
  output: ['taken over by the page', 'tr-chip tr-chip--ours'],
  other: ['not part of a first review', 'tr-chip tr-chip--tag-suggestion'],
}

const SLOT_BADGES: Record<SlotName, string> = {
  summary: 'summary',
  verification: 'verifies',
}

/** Each slot's label, its help, Tranchant's own step and what each choice does. */
const SLOT_TEXTS: Record<
  SlotName,
  {
    label: string
    help: string
    ours: string
    choices: Record<SlotChoice, readonly [string, string]>
    locked: string
  }
> = {
  summary: {
    label: 'Summary',
    help: 'What the page shows first: what the change does, and where to look.',
    ours: 'summary agent',
    choices: {
      tranchant: [
        'Tranchant’s summary agent',
        'It writes the summary. The process’s own such step still runs, as written.',
      ],
      process: [
        'The process’s',
        'Shown as the review’s summary. Tranchant’s summary agent does not run.',
      ],
      both: [
        'Tranchant’s summary too',
        'Its summary agent runs as well as the process’s step: the last one to write is the summary shown.',
      ],
    },
    locked: 'The process writes no summary: Tranchant’s summary agent writes it.',
  },
  verification: {
    label: 'Verification',
    help: 'Who decides which candidates become findings.',
    ours: 'verifier',
    choices: {
      tranchant: [
        'Tranchant’s verifier',
        'One verifier per finding the process adds. The process’s own verification still runs, as written.',
      ],
      process: [
        'The process’s',
        'Its verdicts are final: the findings it keeps land with them.',
      ],
      both: [
        'Tranchant’s verifier too',
        'After the process’s own verification, one more verifier per finding it kept: its verdict stands.',
      ],
    },
    locked:
      'The process does not verify its candidates: Tranchant’s verifier checks each one.',
  },
}

const SLOT_NAMES = ['summary', 'verification'] as const
const SLOT_CHOICES = ['tranchant', 'process', 'both'] as const

interface Props {
  lenses: LensEntry[]
  groups: GroupsPayload
  frozen: boolean
  /** The titles of the lenses' scopes, as the Lenses tab heads them. */
  titles: Record<LensScope, string>
  originText: (lens: LensEntry) => string | undefined
  onLens: (route: LensRoute, body: Record<string, unknown>) => Promise<LensDone>
  /** The group whose editor opens first: a chip of the Lenses tab. */
  focus?: string | undefined
  /** The settings' `runProcesses`: off, a group's process does not run. */
  runProcesses: boolean
  /** Opens the import form, on this tab. */
  onImport: () => void
  /** While the import form is open: Import a review waits. */
  importing: boolean
  /** The import form and what is being added, under the intro. */
  children?: React.ReactNode
}

/**
 * Settings › Lenses › Groups: the groups of lenses, every project's, each one
 * review's lenses, their editor, and the default group.
 */
export function GroupsTab({
  lenses,
  groups,
  frozen,
  titles,
  originText,
  onLens,
  focus,
  runProcesses,
  onImport,
  importing,
  children,
}: Props) {
  const opened = groups.list.find((group) => group.name === focus)
  // The group being edited, `new` for one being made; its draft.
  const [editing, setEditing] = useState<string | undefined>(opened?.name)
  const [draft, setDraft] = useState<Draft | undefined>(opened && draftOf(opened))
  const [filter, setFilter] = useState('')
  const [note, setNote] = useState('')
  const [removed, setRemoved] = useState('')
  const [busy, setBusy] = useState(false)
  const locked = frozen || groups.problem !== undefined || busy
  const known = (one: GroupMember) => lenses.some((lens) => isMember([lens], one))
  const open = (key: string, next: Draft) => {
    setEditing(key)
    setDraft(next)
    setFilter('')
    setNote('')
    setRemoved('')
  }
  const close = () => {
    setEditing(undefined)
    setDraft(undefined)
    setNote('')
  }
  const act = (route: LensRoute, body: Record<string, unknown>, after: () => void) => {
    setBusy(true)
    onLens(route, body)
      .then(after, () => undefined)
      .finally(() => setBusy(false))
  }
  const onCount = lenses.filter((lens) => lens.runs).length
  const rows: { group: LensGroup; existing: boolean }[] = [
    ...(editing === 'new'
      ? [
          {
            group: { name: '', scope: draft?.scope ?? 'local', lenses: [] },
            existing: false,
          },
        ]
      : []),
    ...groups.list.map((group) => ({ group, existing: true })),
  ]
  return (
    <section className="tr-section tr-lns" role="tabpanel" aria-label="Groups">
      <div className="tr-lns-intro">
        <p>
          A group is a set of lenses one review runs:{' '}
          <code>/tranchant review --group backend</code>, or the Group select before
          Start. A lens can be in several groups. A group is this project&rsquo;s, or
          global: every project offers a global group, which holds only global and
          built-in lenses. Groups stay on this machine; the default group is this
          project&rsquo;s. A team&rsquo;s review that runs in stages becomes a group of
          its own when you import it: one agent runs it as written.
        </p>
        <div className="tr-lns-intro-actions">
          <button
            type="button"
            className="tr-btn"
            disabled={locked || importing}
            onClick={onImport}
          >
            Import a review
          </button>
          <button
            type="button"
            className="tr-btn tr-btn--primary"
            disabled={locked || editing !== undefined}
            onClick={() => open('new', { name: '', scope: undefined, members: [] })}
          >
            New group
          </button>
        </div>
      </div>
      {children}
      {groups.problem && (
        <p className="tr-notice" role="alert">
          A groups file cannot be read, so nothing is written until it is mended or
          removed: {groups.problem}
        </p>
      )}
      {groups.notes?.map((line) => (
        <p key={line} className="tr-notice" role="status">
          {line}
        </p>
      ))}
      <div className="tr-field">
        <label className="tr-field-label" htmlFor="tr-grp-default">
          Default group
        </label>
        <div className="tr-field-body">
          <select
            id="tr-grp-default"
            className="tr-input tr-select"
            value={groups.default ?? ''}
            disabled={locked}
            onChange={(event) =>
              act('group/default', { name: event.currentTarget.value || null }, () => {})
            }
          >
            <option value="">Every lens that is on · {onCount}</option>
            {groups.list.map((group) => (
              <option key={group.name} value={group.name}>
                {groupOptionText(group)} · {KIND_WORDS[group.scope]}
              </option>
            ))}
          </select>
          <span className="tr-field-help">
            What <code>/tranchant review</code> runs with no <code>--group</code>.{' '}
            <em>Every lens that is on</em> follows the switches of the Lenses tab.
          </span>
        </div>
      </div>
      {!rows.length && (
        <div className="tr-lns-empty tr-grp-empty">
          <strong>No group yet.</strong>
          <span className="tr-muted">
            Every review runs every lens that is on. Make a group for a kind of change
            (backend, frontend), or two to compare (A and B): each review then runs the
            group you name.
          </span>
          <button
            type="button"
            className="tr-btn tr-btn--secondary tr-btn--small"
            disabled={locked}
            onClick={() => open('new', { name: '', scope: undefined, members: [] })}
          >
            New group
          </button>
        </div>
      )}
      {rows.length > 0 && (
        <ul className="tr-lns-list" aria-label="Groups">
          {rows.map(({ group, existing }) => {
            const key = existing ? group.name : 'new'
            const isOpen = editing === key && draft !== undefined
            const members = isOpen ? draft.members : group.lenses
            const gone = members.filter((one) => !known(one))
            // Its lenses' averages, as they stand in the draft while it is edited.
            const history = groupHistoryOf(
              members.flatMap((one) => {
                const lens = lenses.find((entry) => isMember([entry], one))
                return lens ? [{ name: lens.name, history: lens.history }] : []
              }),
            )
            const id = `tr-grp-${key}`
            const chosen = isOpen && group.process ? chosenSlots(draft.slots) : undefined
            return (
              <li
                key={key}
                className={`tr-lns-item${isOpen ? ' tr-lns-item--open' : ''}`}
              >
                <div className="tr-lns-row tr-grp-row">
                  <span className="tr-lns-name tr-grp-name" id={id}>
                    <GroupIcon stages={inStages(group)} />
                    {existing ? group.name : draft?.name.trim() || 'New group'}
                  </span>
                  <span className="tr-lns-meta">
                    <span className="tr-lns-facts">
                      {inStages(group)
                        ? [
                            stagesText(group),
                            members.length > gone.length &&
                              plural(members.length - gone.length, 'lens', 'lenses'),
                          ]
                            .filter(Boolean)
                            .join(' · ')
                        : plural(members.length - gone.length, 'lens', 'lenses')}
                      {gone.length > 0 && (
                        <span
                          title={`Not among this project's lenses, so not run here: ${gone.map(chipOf).join(', ')}`}
                        >
                          {members.length === gone.length
                            ? ' · none of its lenses is here'
                            : ` · ${gone.length} not here: ${gone.map((one) => one.name).join(', ')}`}
                        </span>
                      )}
                    </span>
                    {existing && (
                      <span
                        className="tr-chip"
                        title={
                          group.scope === 'global'
                            ? 'Every project offers it'
                            : 'Only this project offers it'
                        }
                      >
                        {KIND_WORDS[group.scope]}
                      </span>
                    )}
                    {existing && groups.default === group.name && (
                      <span className="tr-chip tr-chip--ready">default</span>
                    )}
                    {existing && group.process && !runProcesses && (
                      <span
                        className="tr-chip tr-chip--warn"
                        title="Its process does not run: Run a group’s process is off in Settings"
                      >
                        process · off
                      </span>
                    )}
                    <span className="tr-grp-members">
                      {members
                        .filter((one) => known(one))
                        .map((one) => (
                          <span
                            key={keyOf(one)}
                            className="tr-chip"
                            title={`${one.name} ${SCOPE_WORDS[one.scope]}`}
                          >
                            {chipOf(one)}
                          </span>
                        ))}
                    </span>
                  </span>
                  <code className="tr-lns-state">
                    {existing ? `--group ${group.name}` : ''}
                  </code>
                  <button
                    type="button"
                    className="tr-btn tr-btn--small"
                    aria-expanded={isOpen}
                    aria-controls={`${id}-edit`}
                    disabled={editing !== undefined && !isOpen}
                    onClick={() => (isOpen ? close() : open(key, draftOf(group)))}
                  >
                    {isOpen ? 'Close' : 'Edit'}
                  </button>
                  {history && (
                    <p className="tr-lns-history" title={history.title}>
                      {history.text}
                    </p>
                  )}
                </div>
                {isOpen && (
                  <GroupEditor
                    id={`${id}-edit`}
                    labelId={id}
                    draft={draft}
                    from={existing ? group.name : undefined}
                    process={existing ? group.process : undefined}
                    runProcesses={runProcesses}
                    taken={groups.list
                      .map((one) => one.name)
                      .filter((name) => !existing || name !== group.name)}
                    lenses={lenses}
                    titles={titles}
                    originText={originText}
                    filter={filter}
                    note={note}
                    locked={locked}
                    onFilter={setFilter}
                    onDraft={(next, said = '') => {
                      setDraft(next)
                      setNote(said)
                    }}
                    onSave={() =>
                      draft.scope &&
                      act(
                        'group/save',
                        {
                          ...(existing && { name: group.name }),
                          group: {
                            name: draft.name.trim(),
                            scope: draft.scope,
                            lenses: keptOf(draft.members, draft.scope, known),
                            ...(existing && chosen && { process: chosen }),
                          },
                        },
                        close,
                      )
                    }
                    onCancel={close}
                    onReadAgain={() =>
                      act('group/clean', { name: group.name, scope: group.scope }, close)
                    }
                    onDuplicate={() =>
                      open('new', {
                        name: `${group.name.slice(0, 35)}-copy`,
                        scope: group.scope,
                        members: keptOf(draft.members, group.scope, known),
                      })
                    }
                    onRemove={() =>
                      act('group/remove', { name: group.name }, () => {
                        close()
                        setRemoved(
                          `Group ${group.name} deleted: its lenses stay.${groups.default === group.name ? ' The default is Every lens that is on again.' : ''}`,
                        )
                      })
                    }
                  />
                )}
              </li>
            )
          })}
        </ul>
      )}
      {removed && (
        <p className="tr-muted" role="status">
          {removed}
        </p>
      )}
    </section>
  )
}

/** A slot as `group/save` takes it: `null`, Tranchant's step alone. */
const storedSlot = (choice: SlotChoice) => (choice === 'tranchant' ? null : choice)

/** The slots chosen anew, as `group/save` takes them; none chosen, nothing to send. */
function chosenSlots(chosen: Partial<Slots> = {}) {
  const slots = SLOT_NAMES.flatMap((slot) => {
    const choice = chosen[slot]
    return choice ? [[slot, storedSlot(choice)] as const] : []
  })
  return slots.length ? Object.fromEntries(slots) : undefined
}

/** A process's steps, as its import read them: what the page shows of each, and what Tranchant does with it. */
export function StepsTable({
  steps,
  labelledBy,
  changed,
}: {
  steps: ProcessStep[]
  labelledBy: string
  /** What its last read again changed: those steps marked new or changed. */
  changed?: StepsChanged | undefined
}) {
  return (
    <table className="tr-tk-table tr-grp-steps" aria-labelledby={labelledBy}>
      <caption className="tr-sr">The process, as the import read it</caption>
      <thead>
        <tr>
          <th scope="col">In the source</th>
          <th scope="col">On the page</th>
          <th scope="col">Tranchant</th>
        </tr>
      </thead>
      <tbody>
        {steps.map((step, i) => {
          const [role, chip] = STEP_ROLES[step.kind]
          return (
            // oxlint-disable-next-line react/no-array-index-key -- a process's steps never move, and two may be named alike
            <tr key={i}>
              <th scope="row">
                <strong>{step.name}</strong>
                {changed?.added.includes(step.name) && (
                  <span className="tr-chip tr-chip--fixed tr-grp-step-mark">new</span>
                )}
                {changed?.changed.includes(step.name) && (
                  <span className="tr-chip tr-chip--ready tr-grp-step-mark">changed</span>
                )}
                {step.where && (
                  <div className="tr-muted tr-grp-step-where">{step.where}</div>
                )}
              </th>
              <td>
                {step.shown ?? <span className="tr-tk-dim">not shown</span>}
                {step.slot && (
                  <>
                    {' '}
                    <span className="tr-kind">{SLOT_BADGES[step.slot]}</span>
                  </>
                )}
              </td>
              <td>
                <span className={chip}>{role}</span>
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

/** The tables a process publishes, as its import read them: their columns, and the tone of each status word. */
function TablesField({ id, reports }: { id: string; reports: ProcessTable[] }) {
  return (
    <div className="tr-field">
      <span className="tr-field-label" id={id}>
        Tables
      </span>
      <div className="tr-field-body">
        <TablesList reports={reports} labelledBy={id} />
      </div>
    </div>
  )
}

function TablesList({
  reports,
  labelledBy,
}: {
  reports: ProcessTable[]
  labelledBy: string
}) {
  return (
    <ul className="tr-grp-tables" aria-labelledby={labelledBy}>
      {reports.map((report) => (
        <li key={report.title}>
          <strong>{report.title}</strong>{' '}
          <span className="tr-muted">{report.columns.join(' · ')}</span>
          {report.statuses && (
            <span className="tr-grp-table-words">
              {Object.entries(report.statuses).map(([word, tone]) => (
                <StatusWord key={word} word={word} tone={tone} />
              ))}
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}

/** One slot of a process: who does its work, or why there is nothing to choose. */
function SlotPicker({
  id,
  slot,
  step,
  value,
  fixed,
  locked,
  onChange,
}: {
  id: string
  slot: SlotName
  /** The step of the process that fills the slot, when its import read one. */
  step: ProcessStep | undefined
  value: SlotChoice
  /** Its import read no step for the slot, and its file gives it to none: Tranchant's. */
  fixed: boolean
  locked: boolean
  onChange: (choice: SlotChoice) => void
}) {
  const texts = SLOT_TEXTS[slot]
  const labelOf = (choice: SlotChoice) => {
    const [label] = texts.choices[choice]
    if (choice !== 'process') return label
    return step ? `${label} “${step.name}”` : `${label} own step`
  }
  return (
    <div className="tr-setting">
      <div>
        <div className="tr-setting-label" id={id}>
          {texts.label}
        </div>
        <p className="tr-setting-help">{texts.help}</p>
      </div>
      <div className="tr-setting-control">
        {fixed ? (
          <span className="tr-setting-lock">{texts.locked}</span>
        ) : (
          <ul className="tr-options" role="radiogroup" aria-labelledby={id}>
            {SLOT_CHOICES.map((choice) => (
              <li key={choice}>
                <label className="tr-option">
                  <input
                    type="radio"
                    name={id}
                    checked={value === choice}
                    disabled={locked}
                    onChange={() => onChange(choice)}
                  />
                  <span>
                    <strong>{labelOf(choice)}</strong>
                    <span className="tr-setting-help tr-grp-option-help">
                      {texts.choices[choice][1]}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

/**
 * A group's process: its file, its steps when its import read them, with
 * what the page shows of each, and its two slots, changed with the group.
 */
function ProcessSection({
  id,
  process,
  slots,
  runProcesses,
  hasLenses,
  locked,
  onSlot,
  onReadAgain,
}: {
  id: string
  process: GroupProcess
  slots: Slots
  runProcesses: boolean
  /** The group has a lens to run when its process does not. */
  hasLenses: boolean
  locked: boolean
  onSlot: (slot: SlotName, choice: SlotChoice) => void
  /** Reads its source again now; absent for a process with no source recorded. */
  onReadAgain?: (() => void) | undefined
}) {
  const [marked, setMarked] = useState(true)
  const changed = process.changed
  const moved = changed
    ? changed.added.length + changed.removed.length + changed.changed.length
    : 0
  const steps = process.steps
  const ours = SLOT_NAMES.filter((slot) => slots[slot] !== 'process').map(
    (slot) => SLOT_TEXTS[slot].ours,
  )
  return (
    <div className="tr-grp-process" role="group" aria-labelledby={`${id}-process`}>
      {changed && (
        <p className="tr-grp-note" role="status">
          <strong>Read again {new Date(changed.at).toLocaleString()}.</strong>{' '}
          {moved
            ? [
                changed.changed.length &&
                  `${plural(changed.changed.length, 'step', 'steps')} changed`,
                changed.added.length &&
                  `${plural(changed.added.length, 'step is', 'steps are')} new`,
                changed.removed.length &&
                  `${changed.removed.join(', ')} ${changed.removed.length === 1 ? 'is' : 'are'} gone`,
              ]
                .filter(Boolean)
                .join(', ')
            : 'Its steps are the same'}
          ; its name, its summary and its verification are as you chose them.{' '}
          {moved > 0 && (
            <button
              type="button"
              className="tr-btn tr-btn--link"
              aria-pressed={marked}
              onClick={() => setMarked(!marked)}
            >
              {marked ? 'Hide the changes' : 'Show the changes'}
            </button>
          )}
        </p>
      )}
      {process.failedCleaning && process.stale === 'failed' && (
        <p className="tr-notice" role="alert">
          <strong>It could not be read again:</strong> {process.failedCleaning.reason}.
          Its last version runs until it reads.
        </p>
      )}
      {process.gone && (
        <p className="tr-notice" role="alert">
          <strong>Its source cannot be found:</strong> {process.gone}. Its last version
          runs.
        </p>
      )}
      {process.source ? (
        <div className="tr-field">
          <span className="tr-field-label">Source</span>
          <div className="tr-field-body">
            <code>
              {process.source}
              {process.version && ` ${process.version}`}
            </code>
            <span className="tr-field-help">
              Looked up at each review, never pinned to a version: a new version of its
              plugin counts as a change, and the group is read again.
              {process.stale === 'stale' &&
                ' It changed: it is read again before your next review.'}
            </span>
            {onReadAgain && (
              <button
                type="button"
                className="tr-btn tr-btn--link"
                disabled={locked}
                onClick={onReadAgain}
              >
                Read it again now
              </button>
            )}
          </div>
        </div>
      ) : (
        <p className="tr-field-help">
          Imported before Tranchant followed its source: a change to it is not seen.
          Import it again to follow it.
        </p>
      )}
      {process.follows && process.follows.length > 0 && (
        <FollowsField
          id={`${id}-follows`}
          follows={process.follows}
          what="the group is read again"
        />
      )}
      <div className="tr-field">
        <span className="tr-field-label" id={`${id}-process`}>
          Process
        </span>
        <div className="tr-field-body">
          <span>
            <code>{process.file}</code>{' '}
            <span className="tr-chip tr-chip--ours">process as written</span>
          </span>
          {!runProcesses && (
            <p className="tr-grp-note tr-grp-note--warn" role="note">
              <strong>This process does not run:</strong> Run a group&rsquo;s process is
              off, so{' '}
              {hasLenses
                ? 'a review of this group runs its lenses alone'
                : 'a review of this group, which has no lens, is refused'}
              . <a href="#settings/review">Turn it on in Settings</a>.
            </p>
          )}
          <span className="tr-field-help">
            This group runs its process as its source wrote it. Tranchant never removes,
            reorders or adds a step inside it. It watches each step, shows it, and takes
            over only what the process does once its review is done.
          </span>
        </div>
      </div>
      <div className="tr-field">
        <span className="tr-field-label" id={`${id}-steps`}>
          Steps
        </span>
        <div className="tr-field-body">
          {steps ? (
            <StepsTable
              steps={steps}
              labelledBy={`${id}-steps`}
              changed={marked ? changed : undefined}
            />
          ) : (
            <span className="tr-field-help">
              No step was read from this process: it was set in the groups file, not
              imported. It runs whole all the same, and a review shows the stages it
              names.
            </span>
          )}
        </div>
      </div>
      {process.reports && <TablesField id={`${id}-tables`} reports={process.reports} />}
      <div className="tr-field">
        <span className="tr-field-label" id={`${id}-slots`}>
          Tranchant&rsquo;s own steps
        </span>
        <div className="tr-field-body">
          <span className="tr-field-help">
            A review in Tranchant has a summary and a verification. When the process has
            its own, it can fill that place, and Tranchant&rsquo;s step then does not run;
            you can still have Tranchant&rsquo;s step run as well. Either way, the process
            runs whole.
          </span>
          {SLOT_NAMES.map((slot) => {
            const step = steps?.find((one) => one.slot === slot)
            return (
              <SlotPicker
                key={slot}
                id={`${id}-slot-${slot}`}
                slot={slot}
                step={step}
                value={slots[slot]}
                // From the group as saved, never the draft: a choice made stays one to unmake.
                fixed={steps !== undefined && !step && process[slot] === undefined}
                locked={locked}
                onChange={(choice) => onSlot(slot, choice)}
              />
            )
          })}
          <span className="tr-field-help" role="status">
            {ours.length
              ? `On top of the process, Tranchant runs its ${ours.join(' and its ')}.`
              : 'Tranchant adds no step of its own: the process does it all.'}
          </span>
        </div>
      </div>
    </div>
  )
}

/** A group's editor: its name, its process when it holds one, and its lenses checked in one list laid out by scope. */
function GroupEditor({
  id,
  labelId,
  draft,
  from,
  process,
  runProcesses,
  taken,
  lenses,
  titles,
  originText,
  filter,
  note,
  locked,
  onFilter,
  onDraft,
  onSave,
  onCancel,
  onDuplicate,
  onRemove,
  onReadAgain,
}: {
  id: string
  labelId: string
  draft: Draft
  /** The group's name as saved; undefined for a new one. */
  from: string | undefined
  /** The group's process, as saved; a group with one may have no lens. */
  process: GroupProcess | undefined
  runProcesses: boolean
  /** The names of the other groups. */
  taken: string[]
  lenses: LensEntry[]
  titles: Record<LensScope, string>
  originText: (lens: LensEntry) => string | undefined
  filter: string
  note: string
  locked: boolean
  onFilter: (filter: string) => void
  /** The draft changed, with what the change says, when it says something. */
  onDraft: (draft: Draft, note?: string) => void
  onSave: () => void
  onCancel: () => void
  onDuplicate: () => void
  onRemove: () => void
  /** Reads its process's source again now. */
  onReadAgain: () => void
}) {
  const name = draft.name.trim()
  const nameProblem = !name
    ? 'Give the group a name.'
    : !GROUP_NAME.test(name)
      ? 'Letters, digits, - and _ only, 40 at most.'
      : taken.includes(name)
        ? `A group is already named ${name}.`
        : ''
  const members = draft.members.filter((one) =>
    lenses.some((lens) => isMember([lens], one)),
  )
  const saveProblem = !draft.scope
    ? 'Choose where the group lies.'
    : nameProblem || (members.length || process ? '' : 'Check at least one lens.')
  // A global group offers no lens of this project: another project has not got it.
  const pickable =
    draft.scope === 'global' ? lenses.filter((lens) => lens.scope !== 'local') : lenses
  const query = filter.trim().toLowerCase()
  const shown = pickable.filter(
    (lens) => !query || lens.name.toLowerCase().includes(query),
  )
  const pickScope = (scope: GroupScope) => {
    const own =
      scope === 'global' ? draft.members.filter((one) => one.scope === 'local') : []
    onDraft(
      {
        ...draft,
        scope,
        members: draft.members.filter((one) => !own.includes(one)),
      },
      own.length
        ? `Unchecked, a global group holds no lens of this project: ${own.map((one) => one.name).join(', ')}.`
        : '',
    )
  }
  // A lens left unchecked because its name is taken counts as done.
  const done = (lens: LensEntry) =>
    isMember(draft.members, lens) || twinOf(lens, draft.members) !== undefined
  const allShown = shown.length > 0 && shown.every(done)
  const toggle = (lens: LensEntry) => {
    const member = { scope: lens.scope, name: lens.name }
    if (isMember(draft.members, lens))
      return onDraft({
        ...draft,
        members: draft.members.filter((one) => keyOf(one) !== keyOf(member)),
      })
    const twin = twinOf(lens, draft.members)
    onDraft(
      {
        ...draft,
        members: [...draft.members.filter((one) => one !== twin), member],
      },
      twin
        ? `${lens.name} ${SCOPE_WORDS[lens.scope]} checked: the ${twin.name} ${SCOPE_WORDS[twin.scope]} is unchecked. One lens per name in a group.`
        : '',
    )
  }
  // Several at once, one lens per name: a name checked already stays, else the first in precedence wins.
  const checkMany = (some: LensEntry[]) => {
    const next = [...draft.members]
    const skipped: string[] = []
    for (const lens of some) {
      if (isMember(next, lens)) continue
      const twin = twinOf(lens, next)
      if (twin) {
        skipped.push(
          `${lens.name} ${SCOPE_WORDS[lens.scope]} (the ${twin.name} ${SCOPE_WORDS[twin.scope]} is checked)`,
        )
        continue
      }
      next.push({ scope: lens.scope, name: lens.name })
    }
    onDraft(
      { ...draft, members: next },
      skipped.length
        ? `Left unchecked, one lens per name in a group: ${skipped.join(', ')}.`
        : '',
    )
  }
  const uncheckMany = (some: LensEntry[]) =>
    onDraft({
      ...draft,
      members: draft.members.filter((one) => !some.some((lens) => isMember([lens], one))),
    })
  const scopes = (['local', 'global', 'recipe'] as const).flatMap((scope) => {
    const all = pickable.filter((lens) => lens.scope === scope)
    const items = shown.filter((lens) => lens.scope === scope)
    return items.length ? [{ scope, all, items }] : []
  })
  return (
    <div className="tr-lns-edit" id={id} role="region" aria-labelledby={labelId}>
      <form
        className="tr-lns-fields"
        onSubmit={(event) => {
          event.preventDefault()
          if (!saveProblem && !locked) onSave()
        }}
      >
        {from === undefined ? (
          <fieldset className="tr-field tr-grp-kind">
            <legend className="tr-field-label">Where</legend>
            <div className="tr-field-body">
              {(['local', 'global'] as const).map((scope) => (
                <label key={scope} className="tr-inline-check">
                  <input
                    type="radio"
                    className="tr-check"
                    name={`${id}-kind`}
                    checked={draft.scope === scope}
                    disabled={locked}
                    onChange={() => pickScope(scope)}
                  />
                  {scope === 'local' ? (
                    <span>
                      <strong>This project</strong>: any of its lenses, offered here only.
                    </span>
                  ) : (
                    <span>
                      <strong>Global</strong>: global and built-in lenses only, offered in
                      every project.
                    </span>
                  )}
                </label>
              ))}
              <span className="tr-field-help">
                Chosen once: a group keeps where it was made.
              </span>
            </div>
          </fieldset>
        ) : (
          <p className="tr-field-help">
            {draft.scope === 'global'
              ? 'A global group: every project offers it, and it holds only global and built-in lenses.'
              : 'A group of this project: only this project offers it.'}
          </p>
        )}
        {draft.scope && (
          <>
            <div className="tr-field">
              <label className="tr-field-label" htmlFor={`${id}-name`}>
                Name
              </label>
              <div className="tr-field-body">
                <input
                  id={`${id}-name`}
                  className="tr-input tr-text"
                  value={draft.name}
                  placeholder="backend"
                  disabled={locked}
                  aria-describedby={`${id}-name-help`}
                  onChange={(event) =>
                    onDraft({ ...draft, name: event.currentTarget.value })
                  }
                />
                {draft.name !== '' && nameProblem && (
                  <span className="tr-lns-reason" role="alert">
                    {nameProblem}
                  </span>
                )}
                <span id={`${id}-name-help`} className="tr-field-help">
                  Letters, digits, <code>-</code> and <code>_</code>, 40 at most:{' '}
                  <code>--group {name || 'backend'}</code>.
                </span>
              </div>
            </div>
            {process && (
              <ProcessSection
                id={id}
                process={process}
                slots={{ ...slotsOf(process), ...draft.slots }}
                runProcesses={runProcesses}
                hasLenses={members.length > 0}
                locked={locked}
                onSlot={(slot, choice) =>
                  onDraft({ ...draft, slots: { ...draft.slots, [slot]: choice } })
                }
                onReadAgain={process.source && from ? onReadAgain : undefined}
              />
            )}
            <div className="tr-field">
              <span className="tr-field-label" id={`${id}-lenses`}>
                Lenses
              </span>
              <div className="tr-field-body">
                <div className="tr-grp-pickhead">
                  <label className="tr-sr" htmlFor={`${id}-filter`}>
                    Filter the lenses by name
                  </label>
                  <input
                    id={`${id}-filter`}
                    className="tr-input tr-text"
                    type="search"
                    value={filter}
                    placeholder="Filter by name"
                    onChange={(event) => onFilter(event.currentTarget.value)}
                  />
                  {query && shown.length > 0 && (
                    <button
                      type="button"
                      className="tr-btn tr-btn--small tr-btn--secondary"
                      disabled={locked}
                      onClick={() => (allShown ? uncheckMany(shown) : checkMany(shown))}
                    >
                      {allShown
                        ? `Uncheck the ${shown.length} shown`
                        : `Check the ${shown.length} shown`}
                    </button>
                  )}
                  <span role="status">
                    {members.length} checked ·{' '}
                    {plural(members.length, 'reviewer', 'reviewers')} at most
                  </span>
                </div>
                {note && (
                  <p className="tr-grp-note" role="status">
                    {note}
                  </p>
                )}
                {members.length > MANY && (
                  <p className="tr-grp-note tr-grp-note--warn" role="note">
                    <strong>{plural(members.length, 'reviewer', 'reviewers')}.</strong>{' '}
                    Each one reads the change on its own: a review of this group spends
                    many tokens.
                  </p>
                )}
                {scopes.map(({ scope, all, items }) => {
                  const sectionAll = items.every(done)
                  const what = query
                    ? `the ${items.length} shown of ${titles[scope]}`
                    : `every lens of ${titles[scope]}`
                  const label = sectionAll ? `Uncheck ${what}` : `Check ${what}`
                  return (
                    <div
                      key={scope}
                      className="tr-grp-pickgroup"
                      role="group"
                      aria-labelledby={`${id}-${scope}`}
                    >
                      <div className="tr-lns-group-head tr-grp-pickgroup-head">
                        <label className="tr-inline-check">
                          <input
                            type="checkbox"
                            className="tr-check"
                            checked={sectionAll}
                            disabled={locked}
                            aria-label={label}
                            title={label}
                            onChange={() =>
                              sectionAll ? uncheckMany(items) : checkMany(items)
                            }
                          />
                          <strong id={`${id}-${scope}`}>{titles[scope]}</strong>
                        </label>
                        <span className="tr-muted">
                          {all.filter((lens) => isMember(draft.members, lens)).length} of{' '}
                          {all.length} checked
                        </span>
                      </div>
                      <ul className="tr-lns-list">
                        {items.map((lens) => {
                          const checked = isMember(draft.members, lens)
                          const twin = !checked && twinOf(lens, draft.members)
                          const noteId = `${id}-n-${lens.scope}-${lens.name}`
                          const said = twin
                            ? `the ${twin.name} ${SCOPE_WORDS[twin.scope]} is checked`
                            : lens.problem
                              ? `cannot be built: ${lens.problem}`
                              : !lens.on
                                ? 'off in your settings: runs in this group'
                                : !lens.runs
                                  ? 'replaced outside groups, by a lens of the same name'
                                  : ''
                          return (
                            <li
                              key={keyOf(lens)}
                              className={`tr-lns-item${checked ? ' tr-grp-item--on' : ''}`}
                            >
                              <label className="tr-grp-pick">
                                <input
                                  type="checkbox"
                                  className="tr-check"
                                  checked={checked}
                                  disabled={locked}
                                  aria-describedby={said ? noteId : undefined}
                                  onChange={() => toggle(lens)}
                                />
                                <span className="tr-lns-name">{lens.name}</span>
                                <code className="tr-lns-source">
                                  {lens.source}
                                  {lens.version && ` ${lens.version}`}
                                </code>
                                <span className="tr-lns-origin">{originText(lens)}</span>
                                {said && (
                                  <span className="tr-grp-pick-note" id={noteId}>
                                    {said}
                                  </span>
                                )}
                              </label>
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  )
                })}
                {!scopes.length && (
                  <p className="tr-lns-empty">No lens matches “{filter}”.</p>
                )}
                <span className="tr-field-help">
                  A lens in a group runs in its review whether its switch is on or off:
                  the switches are <em>Every lens that is on</em>. It still reads only the
                  files its paths match. One lens per name: a lens of this project and a
                  built-in one of the same name cannot be in one group.
                </span>
              </div>
            </div>
          </>
        )}
        <div className="tr-lns-foot">
          <button
            type="submit"
            className="tr-btn tr-btn--primary"
            disabled={locked || saveProblem !== ''}
          >
            {from === undefined ? 'Create the group' : 'Save the group'}
          </button>
          <button type="button" className="tr-btn" onClick={onCancel}>
            Cancel
          </button>
          {from !== undefined && (
            <button
              type="button"
              className="tr-btn"
              disabled={locked}
              title="A new group with the same lenses: B starting from A"
              onClick={onDuplicate}
            >
              Duplicate
            </button>
          )}
          {/* A name typed that is refused says so under it, once. */}
          {saveProblem && !(draft.name !== '' && nameProblem) && (
            <span className="tr-muted">{saveProblem}</span>
          )}
          {from !== undefined && (
            <button
              type="button"
              className="tr-btn tr-btn--danger"
              disabled={locked}
              onClick={onRemove}
            >
              Delete the group
            </button>
          )}
        </div>
      </form>
    </div>
  )
}

/**
 * A source read again otherwise, `as`: one more cleaning, which takes this
 * card's place once it is made.
 */
export const readAgain = (
  onLens: (route: LensRoute, body: Record<string, unknown>) => Promise<LensDone>,
  one: CleaningEntry,
  as: 'process' | 'lenses',
) =>
  onLens('import', { source: one.source, scope: one.scope, as, instead: one.id }).catch(
    () => undefined,
  )

/** The slots a process read to run as written starts with: the process's where one of its steps fills them. */
const stagedSlots = (steps: readonly ProcessStep[]): Slots => {
  const fills = (slot: SlotName) =>
    steps.some((one) => one.slot === slot) ? 'process' : 'tranchant'
  return { summary: fills('summary'), verification: fills('verification') }
}

/**
 * A source its cleaning agent read as a review in stages: how it runs, its
 * steps, its tables and its file, and the group to add, its name and its two
 * slots. Add the group writes its file and makes the group. Read so by its
 * agent alone, Make lenses of it instead reads it again for lenses.
 */
export function StagedForm({
  one,
  frozen,
  runProcesses,
  labelledBy,
  onLens,
  children,
}: {
  one: CleaningEntry
  frozen: boolean
  runProcesses: boolean
  labelledBy: string
  onLens: (route: LensRoute, body: Record<string, unknown>) => Promise<LensDone>
  children: React.ReactNode
}) {
  const steps = one.steps ?? []
  const [name, setName] = useState(one.name)
  const [slots, setSlots] = useState<Slots>(() => stagedSlots(steps))
  const [busy, setBusy] = useState(false)
  const id = `${labelledBy}-staged`
  const valid = GROUP_NAME.test(name.trim())
  return (
    <form
      className="tr-lns-edit tr-grp-process"
      aria-labelledby={labelledBy}
      onSubmit={(event) => {
        event.preventDefault()
        if (!valid) return
        setBusy(true)
        void onLens('process', {
          id: one.id,
          group: {
            name: name.trim(),
            summary: storedSlot(slots.summary),
            verification: storedSlot(slots.verification),
          },
        })
          .catch(() => undefined)
          .finally(() => setBusy(false))
      }}
    >
      <p className="tr-grp-note" role="note">
        <strong>A review in stages.</strong> {one.staged}
        {one.staged && !/[.!?]$/.test(one.staged) ? '.' : ''} One agent runs it as written
        and starts the others; you see each stage, and Tranchant takes over posting and
        fixing.
      </p>
      <div className="tr-field">
        <label className="tr-field-label" htmlFor={`${id}-name`}>
          Group
        </label>
        <div className="tr-field-body">
          <input
            id={`${id}-name`}
            className="tr-input tr-text"
            value={name}
            aria-invalid={valid ? undefined : true}
            onChange={(event) => setName(event.currentTarget.value)}
          />
          <span className="tr-field-help">
            {valid
              ? `A group of its own, ${one.scope === 'global' ? 'offered in every project' : "this project's"}, that runs this process as written: /tranchant review --group ${name.trim()}.`
              : 'Letters, digits, - and _ only, 40 at most.'}
          </span>
          {!runProcesses && (
            <p className="tr-grp-note tr-grp-note--warn" role="note">
              <strong>Run a group&rsquo;s process is off:</strong> a review of this group,
              which has no lens, is refused until it is on.{' '}
              <a href="#settings/review">Turn it on in Settings</a>.
            </p>
          )}
        </div>
      </div>
      <div className="tr-field">
        <span className="tr-field-label" id={`${id}-steps`}>
          Steps
        </span>
        <div className="tr-field-body">
          <StepsTable steps={steps} labelledBy={`${id}-steps`} />
          <span className="tr-field-help">
            Tranchant never removes, reorders or adds a step inside it. It watches each
            stage, and takes over only what the process does once its review is done.
          </span>
        </div>
      </div>
      {one.reports && <TablesField id={`${id}-tables`} reports={one.reports} />}
      {one.written && (
        <details className="tr-grp-written">
          <summary>The process&rsquo;s file, as the group runs it</summary>
          <pre>{one.written}</pre>
        </details>
      )}
      <div className="tr-field">
        <span className="tr-field-label" id={`${id}-slots`}>
          Tranchant&rsquo;s own steps
        </span>
        <div className="tr-field-body">
          {SLOT_NAMES.map((slot) => {
            const step = steps.find((each) => each.slot === slot)
            return (
              <SlotPicker
                key={slot}
                id={`${id}-slot-${slot}`}
                slot={slot}
                step={step}
                value={slots[slot]}
                fixed={!step}
                locked={frozen}
                onChange={(choice) => setSlots({ ...slots, [slot]: choice })}
              />
            )
          })}
        </div>
      </div>
      <div className="tr-lns-foot">
        <button
          type="submit"
          className="tr-btn tr-btn--primary"
          disabled={frozen || busy || !valid}
        >
          Add the group
        </button>
        {!one.readAs && (
          <button
            type="button"
            className="tr-btn"
            disabled={frozen || busy}
            onClick={() => {
              setBusy(true)
              void readAgain(onLens, one, 'lenses').finally(() => setBusy(false))
            }}
          >
            Make lenses of it instead
          </button>
        )}
        {children}
        {!one.readAs && (
          <span className="tr-muted">
            Make lenses of it: an agent reads it again, about a minute; its stages are
            left out.
          </span>
        )}
      </div>
    </form>
  )
}
