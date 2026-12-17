import { useEffect } from 'react'
import {
  BUCKET_LABELS,
  type Finding,
  type FindingGroup,
  NO_ORIGIN,
  plural,
  type Records,
  STATE_DETAILS,
  stateClass,
  stateLabel,
  stateOf,
  tagOf,
} from './domain'

interface Props {
  groups: FindingGroup[]
  records: Records
  /** The finding the keyboard is on. */
  cursor: string | undefined
  /** The finding the detail shows. */
  openId: string | undefined
  selected: ReadonlySet<string>
  /** The findings no verifier confirmed yet: dimmed. */
  unverified?: ReadonlySet<string>
  /** The findings with a comment ready to post: marked. */
  commented?: ReadonlySet<string>
  /** By finding, the messages of its discussion: marked with their count. */
  discussed?: ReadonlyMap<string, number>
  /** In a battle: who found it, `A + B`, `also B` or `only A`. */
  who?: ((id: string) => Who | undefined) | undefined
  onOpen: (id: string) => void
  onToggle: (id: string) => void
}

/** Who found a finding of a battle, as its row says it. */
interface Who {
  label: string
  /** Both groups did: marked. */
  both: boolean
  title: string
}

const optionId = (id: string) => `tr-option-${id}`

const BUCKET_CHIPS = { review: 'review', auto: 'auto-fix' } as const

/** Two bubbles and their count: the finding has a discussion. */
export function DiscussionMark({ count }: { count: number }) {
  const words = `${plural(count, 'message')} in its discussion`
  return (
    <span className="tr-discussion-mark" role="img" aria-label={words} title={words}>
      <svg
        viewBox="0 0 24 24"
        width="13"
        height="13"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2Z" />
        <path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1" />
      </svg>
      {count}
    </span>
  )
}

/** The lens that found the finding, by its name. */
export function LensChip({ lens }: { lens: string }) {
  return (
    <span className="tr-chip tr-chip--lens" title={`Found by the ${lens} lens`}>
      {lens}
    </span>
  )
}

/** A speech bubble: the finding has a comment ready to post. */
export function CommentMark() {
  return (
    <span
      className="tr-comment-mark"
      role="img"
      aria-label="Has a comment"
      title="Has a comment to post"
    >
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path
          fill="currentColor"
          d="M2.75 2h10.5c.97 0 1.75.78 1.75 1.75v6.5c0 .97-.78 1.75-1.75 1.75H8.06l-2.78 2.78A.75.75 0 0 1 4 14.25V12H2.75C1.78 12 1 11.22 1 10.25v-6.5C1 2.78 1.78 2 2.75 2Zm0 1.5a.25.25 0 0 0-.25.25v6.5c0 .14.11.25.25.25h2a.75.75 0 0 1 .75.75v1.19l1.72-1.72a.75.75 0 0 1 .53-.22h5.5a.25.25 0 0 0 .25-.25v-6.5a.25.25 0 0 0-.25-.25H2.75Z"
        />
      </svg>
    </span>
  )
}

function Row({
  finding,
  records,
  focused,
  open,
  checked,
  unverified,
  commented,
  discussed,
  who,
  onOpen,
  onToggle,
}: {
  finding: Finding
  who: Who | undefined
  records: Records
  focused: boolean
  open: boolean
  checked: boolean
  unverified: boolean
  commented: boolean
  /** The messages of its discussion; none, 0. */
  discussed: number
  onOpen: () => void
  onToggle: () => void
}) {
  const state = stateOf(records, finding.id)
  const tag = tagOf(finding)
  return (
    <li
      id={optionId(finding.id)}
      role="option"
      aria-selected={focused}
      aria-current={open ? 'true' : undefined}
      className={`tr-item ${focused ? 'tr-item--focused' : ''} ${open ? 'tr-item--open' : ''} ${unverified ? 'tr-unverified' : ''}`}
    >
      <input
        type="checkbox"
        className="tr-check"
        checked={checked}
        onChange={onToggle}
        aria-label={`Select ${finding.title}`}
      />
      <button type="button" className="tr-item-main" onClick={onOpen} tabIndex={-1}>
        <span className="tr-item-line">
          <span className={stateClass(state)} title={STATE_DETAILS[state]}>
            {stateLabel(state)}
          </span>
          {who && (
            <span
              className={`tr-bt-who${who.both ? ' tr-bt-who--both' : ''}`}
              title={who.title}
            >
              {who.label}
            </span>
          )}
          {finding.lens && <LensChip lens={finding.lens} />}
          {tag !== 'concern' && (
            <span className={`tr-chip tr-chip--tag-${tag}`}>{tag}</span>
          )}
          {finding.disposition !== undefined && (
            <span
              className={`tr-chip tr-chip--bucket-${finding.bucket}`}
              title={BUCKET_LABELS[finding.bucket]}
            >
              {BUCKET_CHIPS[finding.bucket]}
            </span>
          )}
          {unverified && <span className="tr-chip">unverified</span>}
          <span className="tr-item-title" title={finding.title}>
            {finding.title}
          </span>
          {commented && <CommentMark />}
          {discussed > 0 && <DiscussionMark count={discussed} />}
        </span>
        <span className="tr-item-anchor">
          {finding.path}:{finding.line}
        </span>
        {finding.origin && (
          <span className="tr-item-origin" title={`Raised by ${finding.origin}`}>
            {finding.origin}
          </span>
        )}
      </button>
    </li>
  )
}

const ALL_ORIGINS = 'all'

/** Narrows the findings to those one step of the process raised, or to those none raised (`NO_ORIGIN`). */
export function OriginFilter({
  origins,
  value,
  onChange,
}: {
  /** As `originsOf` lists them. */
  origins: readonly { origin: string; count: number }[]
  /** The origin picked; none, every finding shows. */
  value: string | undefined
  onChange: (origin: string | undefined) => void
}) {
  const total = origins.reduce((sum, one) => sum + one.count, 0)
  const picked = origins.findIndex((one) => one.origin === value)
  return (
    <div className="tr-ps-filter">
      <label htmlFor="tr-origin" className="tr-muted">
        Origin
      </label>
      <select
        id="tr-origin"
        className="tr-select"
        value={picked === -1 ? ALL_ORIGINS : String(picked)}
        onChange={(event) => onChange(origins[Number(event.target.value)]?.origin)}
      >
        <option value={ALL_ORIGINS}>All origins ({total})</option>
        {origins.map((one, index) => (
          <option key={one.origin} value={index}>
            {one.origin === NO_ORIGIN ? 'Not from the process' : one.origin} ({one.count})
          </option>
        ))}
      </select>
    </div>
  )
}

export function FindingList({
  groups,
  records,
  cursor,
  openId,
  selected,
  unverified,
  commented,
  discussed,
  who,
  onOpen,
  onToggle,
}: Props) {
  useEffect(() => {
    if (!cursor) return
    const element = document.getElementById(optionId(cursor))
    // happy-dom lays nothing out and has no scrollIntoView.
    if (typeof element?.scrollIntoView === 'function') {
      element.scrollIntoView({ block: 'nearest' })
    }
  }, [cursor])

  return (
    <ul
      className="tr-list"
      role="listbox"
      aria-label="Findings"
      tabIndex={0}
      aria-activedescendant={cursor ? optionId(cursor) : undefined}
    >
      {groups.map((group) => (
        <li
          key={group.key}
          role="group"
          aria-label={group.label}
          className={`tr-bucket tr-bucket--${group.bucket ?? 'disposition'}`}
        >
          <h2 className="tr-bucket-title">
            <span className="tr-bucket-dot" aria-hidden="true" />
            {group.label}
            <span className="tr-muted">
              {' '}
              {group.topics.reduce((sum, topic) => sum + topic.findings.length, 0)}
            </span>
          </h2>
          {group.topics.map((topic) => (
            <ul key={topic.topic} role="none" className="tr-topic">
              <li role="none" className="tr-topic-title">
                {topic.topic}
              </li>
              {topic.findings.map((finding) => (
                <Row
                  key={finding.id}
                  finding={finding}
                  records={records}
                  focused={cursor === finding.id}
                  open={openId === finding.id}
                  checked={selected.has(finding.id)}
                  unverified={unverified?.has(finding.id) ?? false}
                  commented={commented?.has(finding.id) ?? false}
                  discussed={discussed?.get(finding.id) ?? 0}
                  who={who?.(finding.id)}
                  onOpen={() => onOpen(finding.id)}
                  onToggle={() => onToggle(finding.id)}
                />
              ))}
            </ul>
          ))}
        </li>
      ))}
    </ul>
  )
}
