import type { LensGroup } from './settings'

/** Whether a group runs a review in stages: a process of its own, run as written. */
export const inStages = (group: Pick<LensGroup, 'process'> | undefined) =>
  group?.process !== undefined

/** How many stages a group's process shows, as its import read them; undefined when none read them. */
export const stagesOf = (group: Pick<LensGroup, 'process'>) =>
  group.process?.steps?.filter((step) => step.kind === 'stage').length

/** A review in stages, in words: `a review in stages · 5 stages`. */
export const stagesText = (group: Pick<LensGroup, 'process'>) => {
  const count = stagesOf(group)
  return count
    ? `a review in stages · ${count} ${count === 1 ? 'stage' : 'stages'}`
    : 'a review in stages'
}

/** A group as a select's option names it: its name, then its lenses or its stages. */
export const groupOptionText = (group: LensGroup) =>
  inStages(group)
    ? `${group.name} · in stages`
    : `${group.name} · ${group.lenses.length} ${group.lenses.length === 1 ? 'lens' : 'lenses'}`

/**
 * A group's kind, wherever it is named: two circles for a group of lenses, a
 * small brain in the accent colour for a review in stages. Its title says
 * which; `label` makes it an image of its own, else it stands beside a name
 * that says it.
 */
export function GroupIcon({
  stages,
  size = 16,
  label = false,
}: {
  stages: boolean
  size?: number
  label?: boolean
}) {
  const title = stages ? 'A review in stages' : 'A group of lenses'
  return (
    <span
      className={`tr-grp-icon${stages ? ' tr-grp-icon--stages' : ''}`}
      title={title}
      {...(label ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true })}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={size < 16 ? 2 : 1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {stages ? (
          <>
            <path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z" />
            <path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z" />
            <path d="M15 13a4.5 4.5 0 0 1-3-4 4.5 4.5 0 0 1-3 4" />
            <path d="M17.599 6.5a3 3 0 0 0 .399-1.375" />
            <path d="M6.003 5.125A3 3 0 0 0 6.401 6.5" />
          </>
        ) : (
          <>
            <circle cx="9" cy="9" r="5" />
            <circle cx="15" cy="15" r="5" />
          </>
        )}
      </svg>
    </span>
  )
}
