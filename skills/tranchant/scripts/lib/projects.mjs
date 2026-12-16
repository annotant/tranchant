// The home's projects file, projects.json beside settings.json
// (`$XDG_CONFIG_HOME/tranchant`, else ~/.config/tranchant), on this machine
// only: the user's favorite projects, the last one whose list opened, and
// each project's checkout, which a pick of its requests runs in: the one a
// home last listed it from, a folder the user chose, or its clone in the
// cache (lib/checkouts.mjs). A project is named by its key, `<host>/<path>`
// (`github.com/shop/web`), in lower case: both forges read paths so.
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { errorCode } from './errors.mjs'
import { withFileLock } from './filelock.mjs'
import { SETTINGS_DIR } from './settings.mjs'
import { writeJson } from './userlens.mjs'

/** The version this code reads and writes; a file of another is read as empty, never overwritten. */
const PROJECTS_VERSION = 1
const PROJECTS_FILE = path.join(SETTINGS_DIR, 'projects.json')
/** More than anyone stars: a file past it is cut, the oldest favorites first. */
const MAX_FAVORITES = 200
const MAX_CHECKOUTS = 500
/** Another app holding the file this long is a reason to say so, not to hold the list. */
const LOCK_MS = 5000

const HOST = /^[a-z0-9][a-z0-9.-]*(?::\d+)?$/
/** A path's part: nothing a shell, a URL or a folder would read as more. */
const PART = /^[a-z0-9_.][a-z0-9_.-]*$/

/** Whether `key` is a lower-case `<host>/<path>`, its path of two parts or more. @param {unknown} key @returns {key is string} */
export function isProjectKey(key) {
  if (typeof key !== 'string' || key.length > 300) return false
  const [host = '', ...parts] = key.split('/')
  return (
    HOST.test(host) &&
    parts.length >= 2 &&
    parts.every((part) => PART.test(part) && part !== '.' && part !== '..')
  )
}

/** The project's key on `host`. @param {string} host @param {string} projectPath */
export const keyOf = (host, projectPath) => `${host}/${projectPath}`.toLowerCase()

/** The file cannot be read or written: its words. */
export class ProjectsRefusal extends Error {}

/**
 * @typedef {object} Projects
 * @property {string[]} favorites In the order they were starred.
 * @property {string} [last] The project whose list opened last.
 * @property {Record<string, string>} checkouts By key, the checkout its picks run in.
 */

/** @returns {Projects} */
const empty = () => ({ favorites: [], checkouts: {} })

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isRecord = (value) =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * The file as read: a key or a folder that does not read as one is left
 * out; none, as if empty; mangled, of another version or of another shape,
 * as if empty with the problem said.
 * @param {string} [file]
 * @returns {Promise<Projects & { problem?: string }>}
 */
export async function readProjects(file = PROJECTS_FILE) {
  let raw
  try {
    raw = JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return empty()
    return { ...empty(), problem: `${file} cannot be read: ${String(error)}` }
  }
  if (raw?.version !== PROJECTS_VERSION)
    return { ...empty(), problem: `${file} is not version ${PROJECTS_VERSION}` }
  if (!Array.isArray(raw.favorites) || !isRecord(raw.checkouts))
    return {
      ...empty(),
      problem: `${file}: favorites is not a list, or checkouts not an object`,
    }
  const favorites = [
    ...new Set(
      raw.favorites.flatMap((/** @type {unknown} */ one) =>
        typeof one === 'string' && isProjectKey(one.toLowerCase())
          ? [one.toLowerCase()]
          : [],
      ),
    ),
  ].slice(-MAX_FAVORITES)
  /** @type {Record<string, string>} */
  const checkouts = {}
  for (const [key, dir] of Object.entries(raw.checkouts).slice(-MAX_CHECKOUTS))
    if (
      isProjectKey(key.toLowerCase()) &&
      typeof dir === 'string' &&
      path.isAbsolute(dir)
    )
      checkouts[key.toLowerCase()] = dir
  const last = typeof raw.last === 'string' ? raw.last.toLowerCase() : undefined
  return { favorites, ...(isProjectKey(last) && { last }), checkouts }
}

/**
 * Changes the file under its lock, from what it holds now: another app may
 * have written it since this one read it. Any failure is a refusal in its
 * words.
 * @param {(projects: Projects) => Projects} change
 * @param {string} [file]
 */
async function update(change, file = PROJECTS_FILE) {
  try {
    return await withFileLock(
      file,
      async () => {
        const { problem, ...now } = await readProjects(file)
        // Left for the user to mend, never overwritten.
        if (problem) throw new ProjectsRefusal(problem)
        const next = change(now)
        await writeJson(file, { version: PROJECTS_VERSION, ...next })
        return next
      },
      { timeoutMs: LOCK_MS },
    )
  } catch (error) {
    if (error instanceof ProjectsRefusal) throw error
    throw new ProjectsRefusal(
      `${file} cannot be written: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
}

/**
 * Stars or unstars `key`: a new favorite goes last.
 * @param {string} key
 * @param {boolean} on
 * @param {string} [file]
 */
export const setFavorite = (key, on, file) =>
  update(
    (now) => ({
      ...now,
      favorites: on
        ? [...now.favorites.filter((one) => one !== key), key].slice(-MAX_FAVORITES)
        : now.favorites.filter((one) => one !== key),
    }),
    file,
  )

/**
 * Notes that `key`'s list opened, and from which checkout when it has one here.
 * @param {string} key
 * @param {string} [checkout]
 * @param {string} [file]
 */
export const noteOpened = (key, checkout, file) =>
  update((now) => {
    if (!checkout) return { ...now, last: key }
    // Moved last: the file keeps the checkouts listed most recently.
    const { [key]: _was, ...others } = now.checkouts
    return { ...now, last: key, checkouts: { ...others, [key]: checkout } }
  }, file)

/**
 * Keeps `dir` as `key`'s checkout, the one a pick of its requests runs in:
 * a folder the user chose, or its clone in the cache.
 * @param {string} key
 * @param {string} dir
 * @param {string} [file]
 */
export const setCheckout = (key, dir, file) =>
  update((now) => {
    const { [key]: _was, ...others } = now.checkouts
    return { ...now, checkouts: { ...others, [key]: dir } }
  }, file)

/**
 * Forgets `key`'s checkout, when it is still `dir` (another app may have
 * kept another since): the folder itself is left as it is.
 * @param {string} key
 * @param {string} [dir]
 * @param {string} [file]
 */
export const forgetCheckout = (key, dir, file) =>
  update((now) => {
    if (!(key in now.checkouts) || (dir && now.checkouts[key] !== dir)) return now
    const { [key]: _gone, ...others } = now.checkouts
    return { ...now, checkouts: others }
  }, file)
