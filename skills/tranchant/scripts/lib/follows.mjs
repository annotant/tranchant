// What a source relies on: the files its cleaning agent says it read besides
// the source's own (its references, the checklists and agents it links),
// checked as a reviewer's file is (lib/reviewers.mjs) and hashed, so a lens
// or a group's process is cleaned again when one of them changes, not its
// entry file alone. A file under the source's own folder tree, or its
// plugin's, is recorded from the source's folder: a plugin updated to a new
// versioned folder is read from there, a change like any other.
import { createHash } from 'node:crypto'
import { open } from 'node:fs/promises'
import path from 'node:path'
import { allowedRoots, placeRefusal, real } from './reviewers.mjs'
import { expandHome } from './settings.mjs'
import { isSourceText } from './userlens.mjs'

/**
 * A file a source relies on, as recorded: `path`, from the source's folder
 * (`references/review/loop.md`, `../../agents/seams.md`) or absolute, and the
 * SHA-256 of its text when it was read.
 * @typedef {{ path: string, hash: string }} Read
 */
/** A file a source relies on as it stands: its hash now, `null` when it is gone. @typedef {{ path: string, hash: string | null }} ReadNow */

/** The files a source follows at most, besides its own. */
const MAX_READS = 40
/** Past this size a file is not followed: no reference is. */
const MAX_BYTES = 1024 * 1024

/** The SHA-256 of a file's text, line ends as LF; `null` when it is gone, not a file, or past MAX_BYTES. */
async function hashFile(/** @type {string} */ file) {
  try {
    const handle = await open(file, 'r')
    try {
      const found = await handle.stat()
      if (!found.isFile() || found.size > MAX_BYTES) return null
      const text = (await handle.readFile('utf8')).replace(/\r\n/g, '\n')
      return createHash('sha256').update(text).digest('hex')
    } finally {
      await handle.close()
    }
  } catch {
    return null
  }
}

/** Whether `file` lies below `root`. */
function isBelow(/** @type {string} */ root, /** @type {string} */ file) {
  const relative = path.relative(root, file)
  return !relative.startsWith('..') && !path.isAbsolute(relative)
}

/**
 * The files the cleaning agent says the source relies on (its report's
 * `read`), checked and hashed: each a regular file of 1 MiB at most, its
 * links followed, where a reviewer's file may lie (the source's plugin or
 * marketplace, the project's and the user's .claude); the source's own file
 * and any other path left out, unsaid: they are only followed. MAX_READS at
 * most, in the agent's order.
 * @param {unknown} raw
 * @param {{ file: string, folder: string, project: string }} source
 * @returns {Promise<Read[]>}
 */
export async function checkReads(raw, source) {
  if (!Array.isArray(raw)) return []
  const roots = await allowedRoots(source.file, source.project)
  const own = await real(source.file)
  const folder = await real(source.folder)
  if (!('file' in folder)) return []
  // The nearest root holding it (its plugin's, its .claude folder's): below it, a path is recorded from the folder.
  const home =
    roots
      .filter((root) => isBelow(root, folder.file))
      .toSorted((a, b) => b.length - a.length)[0] ?? folder.file
  /** @type {Read[]} */
  const reads = []
  const seen = new Set('file' in own ? [own.file] : [])
  for (const one of raw.slice(0, MAX_READS * 2)) {
    if (reads.length >= MAX_READS) break
    if (!isSourceText(one)) continue
    const resolved = await real(path.resolve(source.folder, expandHome(one.trim())))
    if (!('file' in resolved) || seen.has(resolved.file)) continue
    seen.add(resolved.file)
    if (placeRefusal(roots, resolved.file)) continue
    const hash = await hashFile(resolved.file)
    if (hash === null) continue
    reads.push({
      path: isBelow(home, resolved.file)
        ? path.relative(folder.file, resolved.file).split(path.sep).join('/')
        : resolved.file,
      hash,
    })
  }
  return reads
}

/**
 * The files a source follows, hashed as they stand from its folder now.
 * @param {readonly Read[] | undefined} reads
 * @param {string} folder The source's folder, as found now.
 * @returns {Promise<ReadNow[]>}
 */
export async function readsNow(reads, folder) {
  if (!reads?.length) return []
  const found = await real(folder)
  const from = 'file' in found ? found.file : folder
  return Promise.all(
    reads.map(async (one) => ({
      path: one.path,
      hash: await hashFile(
        path.isAbsolute(one.path) ? one.path : path.resolve(from, one.path),
      ),
    })),
  )
}

/** Whether a file followed changed, or is gone, since `reads` were recorded. */
export function readsChanged(
  /** @type {readonly Read[] | undefined} */ reads,
  /** @type {readonly ReadNow[]} */ now,
) {
  return (reads ?? []).some((one, i) => now[i]?.hash !== one.hash)
}

/** One hash of the followed files as they stand: a cleaning that failed on them is not run again for them. */
export function readsKey(/** @type {readonly ReadNow[]} */ now) {
  if (!now.length) return ''
  return createHash('sha256')
    .update(now.map((one) => `${one.path}\0${one.hash ?? ''}`).join('\n'))
    .digest('hex')
}

/**
 * The files followed, checked as a lens or a group records them: up to
 * MAX_READS of `{ path, hash }`; anything else is refused through `fail`.
 * @param {unknown} value
 * @param {(what: string) => never} fail
 * @returns {Read[]}
 */
export function checkRecordedReads(value, fail) {
  if (!Array.isArray(value) || value.length > MAX_READS)
    return fail(`reads: a list of ${MAX_READS} files at most`)
  return value.map((one, i) => {
    const file = one && typeof one === 'object' ? Reflect.get(one, 'path') : undefined
    const hash = one && typeof one === 'object' ? Reflect.get(one, 'hash') : undefined
    if (!isSourceText(file) || typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash))
      return fail(`reads[${i}]: { path, hash }`)
    return { path: file, hash }
  })
}

/**
 * What a page shows of the files a source follows: each path and whether it
 * changed or is gone since its last cleaning.
 * @param {readonly Read[] | undefined} reads
 * @param {readonly ReadNow[]} now
 */
export const followsOf = (reads, now) =>
  (reads ?? []).map((one, i) => ({
    path: one.path,
    state:
      now[i]?.hash === one.hash
        ? 'unchanged'
        : now[i]?.hash === null
          ? 'gone'
          : 'changed',
  }))
