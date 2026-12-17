// The settings the page shows and changes: what /api/settings answers
// (lib/settings.mjs is the reference) and what a change to them means.

import type { ReportTone } from './domain'

export type Theme = 'light' | 'dark' | 'system'
export type View = 'diff' | 'list'
type PostWith = 'auto' | 'glab' | 'gh'

/** The settings in force: every key set, `null` where nothing is chosen. */
export interface SettingsValues {
  theme: Theme
  view: View
  summary: 'open' | 'closed'
  fixModel: string | null
  reviewModel: string | null
  verifyModel: string | null
  maxFixAgents: number
  maxReviewAgents: number
  recipe: string | null
  disabledLenses: string[]
  /** By lens of the recipe, its reviewer's model. */
  lensModels: Record<string, string>
  postWith: PostWith
  /** Whether `/tranchant review` starts its reviewers once the lenses are built. */
  startReview: boolean
  /** Whether a group's process runs as written, by one runner agent; off, its lenses run alone. */
  runProcesses: boolean
  /** The terminal the app opens Claude Code in: a program, or a command with `{command}`; `null`, one is found. */
  terminal: string | null
}

export type SettingKey = keyof SettingsValues

/** The settings file as it stands: only the keys it sets. */
export type StoredSettings = Partial<SettingsValues>

/** What `GET /api/settings` (and a `PUT`) answers. */
export interface SettingsPayload {
  /** The settings file. */
  path: string
  settings: StoredSettings
  values: SettingsValues
  defaults: SettingsValues
  /** By key, the environment variable that sets it, which the file cannot change. */
  locked: Partial<Record<SettingKey, string>>
  /** The recipe in force, and its lenses' names; `recipeProblem` when it cannot be read. */
  recipe: string
  lenses: string[]
  recipeProblem?: string
  /** Where the recipe in force comes from: the local recipe, the project's, the settings', the plugin's. */
  recipeFrom?: RecipeFrom
  /** Every lens that could run on the project: the project's, the global ones, the recipe's. */
  lensSet?: LensSet
  /** The lenses being cleaned, or cleaned and waiting to be added. */
  cleanings?: CleaningEntry[]
  /** The project's groups of lenses, and its default one. */
  groups?: GroupsPayload
  /** Why the file reads as none: not JSON, another version, a wrong value. The server then writes nothing. */
  problem?: string
}

export type RecipeFrom = 'run' | 'local' | 'project' | 'settings' | 'plugin'

/** Where a lens comes from: the project's, every project's, or the recipe in force. */
export type LensScope = 'local' | 'global' | 'recipe'

/** What a cleaning removed from its source and added for Tranchant. */
interface Cleaned {
  at: string
  sourceHash: string
  version?: string
  removed: { what: string; why: string }[]
  added: string[]
}

/** One lens of the set, as Settings › Lenses shows it. */
export interface LensEntry {
  name: string
  scope: LensScope
  on: boolean
  /** It is the one that runs under its name. */
  runs: boolean
  /** It runs in place of a lens of the same name below it. */
  replaces?: boolean
  source: string
  version?: string
  /** An added lens's: picked up from an agent, a skill or a command, or custom (a checklist). */
  origin?: 'picked' | 'custom'
  /** With `picked`, what its source's path says it is, when it says. */
  sourceKind?: 'agent' | 'skill' | 'command'
  paths: string[]
  otherwise?: boolean
  topics?: string[]
  /** Its model: `auto` (Auto-detect), an id; absent, the reviewers'. */
  model?: string
  /** What Auto-detect finds in its source, whatever its model. */
  detected?: Detected
  /** Its source's frontmatter's name, tools and model: Auto-detect reads the model. */
  frontmatter?: { name?: string; tools?: string; model?: string }
  rules?: string
  rulesEdited?: boolean
  cleaned?: Cleaned
  failedCleaning?: { at: string; reason: string }
  /** Its source changed since its last cleaning; `failed` when cleaning it again failed on that source. */
  stale?: 'stale' | 'failed'
  /** The files its cleaning agent read besides its source, and whether each changed since. */
  follows?: Follow[]
  /** Why it cannot be built now, and what fixes it. */
  problem?: string
  fix?: string
  /** Its average over its last complete reviews in the project; absent with none. */
  history?: LensHistory
}

/**
 * A lens's average a review: `tokens` its reviewer's and its verifications',
 * `confirmed` its findings that stood confirmed; `runs` the reviews averaged.
 */
export interface LensHistory {
  tokens: number
  confirmed: number
  runs: number
}

/** A lens of a group: which one, by its scope and its name. */
export interface GroupMember {
  scope: LensScope
  name: string
}

/** Where a group lies: this project's, or global, which every project offers and holds no project's lens. */
export type GroupScope = 'local' | 'global'

/** One of Tranchant's own steps a step of a group's process may do. */
export type SlotName = 'summary' | 'verification'

/** A slot as a group's file holds it; absent, Tranchant's step runs alone. */
export type Slot = 'process' | 'both'

/** A step of a process, as its import read it. */
export interface ProcessStep {
  /** Its name in the source. */
  name: string
  /** Where the source writes it. */
  where?: string
  /** `setup` runs and is not shown, `stage` runs and is shown, `output` is the page's, `other` is no part of a first review. */
  kind: 'setup' | 'stage' | 'output' | 'other'
  /** What the page shows of it: a stage's or an output's alone. */
  shown?: string
  /** The slot it fills: a stage's alone. */
  slot?: SlotName
}

/** A table a process publishes, as its import read it: its own title, columns and status words. */
export interface ProcessTable {
  title: string
  columns: string[]
  statuses?: Record<string, ReportTone>
}

/** A team's review process a group runs as written, with `runProcesses` on. */
/** A file a lens or a group's process follows: the path its import recorded, and how it stands now. */
export interface Follow {
  path: string
  state: 'unchanged' | 'changed' | 'gone'
}

/** What a process read again changed of its steps, by name. */
export interface StepsChanged {
  at: string
  added: string[]
  removed: string[]
  changed: string[]
}

export interface GroupProcess {
  /** Its Markdown file. */
  file: string
  /** The source its import read, found again at each review; absent for one imported before Tranchant followed it. */
  source?: string
  version?: string
  /** The files it follows besides its source, and whether each changed since. */
  follows?: Follow[]
  /** It is read again before the next review (`stale`), or was and failed. */
  stale?: 'stale' | 'failed'
  /** Why its source cannot be found now. */
  gone?: string
  /** What its last read again changed of its steps. */
  changed?: StepsChanged
  /** Its last read again failed: its last version runs. */
  failedCleaning?: { at: string; reason: string }
  summary?: Slot
  verification?: Slot
  /** One at least; absent for a process no import read: one written in the groups file by hand. */
  steps?: ProcessStep[]
  /** The tables it publishes, as its import read them. */
  reports?: ProcessTable[]
}

/** A group of lenses: one review runs one (`--group <name>`). */
export interface LensGroup {
  name: string
  scope: GroupScope
  lenses: GroupMember[]
  process?: GroupProcess
}

/** The groups, as `GET /api/settings` answers them for this review's project: its own, then the global ones. */
export interface GroupsPayload {
  /** The global groups' file. */
  file: string
  /** This project's groups file. */
  local: string
  /** What a review runs with no --group; absent, every lens that is on. */
  default?: string
  list: LensGroup[]
  /** Why a groups file reads as none: nothing is written over it. */
  problem?: string
  /** What the groups say: a global group hidden by one of this project's, a default gone. */
  notes?: string[]
}

interface LensSet {
  /** The folders the added lenses live in: every project's, and this one's. */
  dirs: { global: string; local: string }
  lenses: LensEntry[]
}

/** The lenses made from a reviewer already, and those being added from it. */
type Already = { scope: 'local' | 'global'; name: string; adding?: true }[]

/**
 * One reviewer a whole process starts: a file, as Add a lens takes it; one
 * written inline in the process (its instructions stay on the server); or
 * an entry its agent gave that Tranchant refuses, with why. A pick names it
 * by its index in the whole list, refused ones included.
 */
type ProcessReviewer =
  | { name: string; kind: 'file'; source: string; already?: Already }
  | { name: string; kind: 'inline'; label: string; already?: Already }
  | { name: string; kind: 'refused'; file: string; reason: string }

/** A lens's cleaning: being cleaned, cleaned and waiting to be added, a process to pick from, or failed. */
export interface CleaningEntry {
  id: string
  createdAt: string
  name: string
  scope: 'global' | 'local'
  /** It cleans a stored lens, or a group's process, again. */
  again: boolean
  /** It reads a group's process again: `name` is the group's. */
  group?: true
  source: string
  version?: string
  /** A reviewer written inline in the source, by name: the lens is that one alone. */
  reviewer?: string
  /** `process`: a whole review process, its reviewers to pick the lenses of; `staged`, a process to run as written, its group to add. */
  state: 'cleaning' | 'ready' | 'process' | 'staged' | 'failed'
  /** The reading asked of its agent: `process`, a group; `lenses`, never a group; `lens`, one lens. Absent, its agent decided. */
  readAs?: 'process' | 'lenses' | 'lens'
  /** With `cleaning`: no agent reads it yet, it waits for a free one. */
  waiting?: boolean
  /** The glob, or the process, it came from with others. */
  from?: string
  reason?: string
  /** With `process`: how it routes its review, in its agent's words. */
  process?: string
  /** With `process`: the reviewers it starts, each to make a lens of. */
  reviewers?: ProcessReviewer[]
  /** With `process`: those past the most listed. */
  more?: number
  /** With `staged`: how the process runs, in its agent's words. */
  staged?: string
  /** With `staged`: its steps, as its agent read them. */
  steps?: ProcessStep[]
  /** With `staged`: the tables it publishes. */
  reports?: ProcessTable[]
  /** With `staged`: the process's file, as the group would run it. */
  written?: string
  /** With `ready`: what the agent found, and the lens's domain. */
  report?: {
    paths: string[]
    otherwise?: boolean
    topics?: string[]
    rules: string
    removed: { what: string; why: string }[]
    added: string[]
  }
  domain?: string
}

/** The Settings' categories, in the side menu's order: `#settings/<id>` opens on one. */
export const CATEGORIES = ['display', 'agents', 'review', 'forge'] as const
export type CategoryId = (typeof CATEGORIES)[number]

/** The category `#settings/<id>` names; absent for `#settings` and anything else. */
export function categoryOf(hash: string): CategoryId | undefined {
  const named = /^#settings\/([a-z]+)$/.exec(hash)?.[1]
  return CATEGORIES.find((one) => one === named)
}

/** Whether the hash shows the Settings: `#settings`, or one of its categories. */
export const isSettingsHash = (hash: string) =>
  hash === '#settings' || categoryOf(hash) !== undefined

/** Whether a setting's label or help says `query`, in any case; an empty query matches all. */
export function says(query: string, ...texts: string[]): boolean {
  const wanted = query.trim().toLowerCase()
  return !wanted || texts.some((text) => text.toLowerCase().includes(wanted))
}

/** The most agents of a kind the settings allow at a time. */
export const MAX_AGENTS = 8

/**
 * What Auto-detect finds in a lens's source: the model its frontmatter
 * names when it is Claude's (`id` the id it stands for today), else the
 * session's, and why.
 */
export type Detected = { file: string } & (
  | { why: 'source'; model: string; id: string; asked: string }
  | { why: 'none' }
  | { why: 'inherit' | 'foreign'; asked: string }
  | { why: 'unreadable'; problem: string }
)

/** A lens's model that asks for its source's, else the session's. */
export const AUTO_MODEL = 'auto'

/** Model ids the page suggests; any id or alias Claude Code takes may be typed. */
export const KNOWN_MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']

/** Whether `value` is `key`'s default: a list by its content, in any order; a map by its entries. */
function isDefault<K extends SettingKey>(
  key: K,
  value: SettingsValues[K] | null | undefined,
  defaults: SettingsValues,
): boolean {
  if (value === undefined || value === null) return true
  const base = defaults[key]
  if (Array.isArray(value) && Array.isArray(base))
    return value.length === base.length && value.every((one) => base.includes(one))
  if (
    typeof value === 'object' &&
    base &&
    typeof base === 'object' &&
    !Array.isArray(value)
  ) {
    const entries = Object.entries(value)
    return (
      entries.length === Object.keys(base).length &&
      entries.every(([one, model]) => Reflect.get(base, one) === model)
    )
  }
  return value === base
}

/** Whether `stored` sets `key` to something other than its default. */
export const isChanged = (
  key: SettingKey,
  stored: StoredSettings,
  defaults: SettingsValues,
): boolean => !isDefault(key, stored[key], defaults)

/** `stored` with `key` set to `value`, or unset when `value` is its default. */
export function withSetting<K extends SettingKey>(
  stored: StoredSettings,
  defaults: SettingsValues,
  key: K,
  value: SettingsValues[K] | null,
): StoredSettings {
  const next = { ...stored }
  if (isDefault(key, value, defaults) || value === null) delete next[key]
  else next[key] = value
  return next
}
