import type { Follow } from './settings'

const STATE_WORDS: Record<Follow['state'], string> = {
  unchanged: 'unchanged',
  changed: 'changed since',
  gone: 'gone',
}

/**
 * The files a lens or a group's process follows besides its source, as its
 * cleaning agent read them: each path and whether it changed since. `what`
 * says what a change does: the lens cleaned again, the group read again.
 */
export function FollowsField({
  id,
  follows,
  what,
}: {
  id: string
  follows: Follow[]
  what: string
}) {
  const moved = follows.filter((one) => one.state !== 'unchanged')
  return (
    <div className="tr-field">
      <span className="tr-field-label" id={id}>
        Follows
      </span>
      <div className="tr-field-body">
        <ul className="tr-follows" aria-labelledby={id}>
          {follows.map((one) => (
            <li key={one.path}>
              <code title={one.path}>{one.path}</code>
              <span className={`tr-follows-state tr-follows-state--${one.state}`}>
                {STATE_WORDS[one.state]}
              </span>
            </li>
          ))}
        </ul>
        <span className="tr-field-help">
          The files its agent read besides its source.{' '}
          {moved.length
            ? `${moved.map((one) => one.path.split('/').pop()).join(', ')} ${moved.length === 1 ? 'changed' : 'changed'}: ${what} before your next review starts.`
            : `When one changes, ${what} before your next review starts.`}
        </span>
      </div>
    </div>
  )
}
