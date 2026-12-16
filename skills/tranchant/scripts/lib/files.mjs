import { constants } from 'node:fs'
import { open, stat } from 'node:fs/promises'

/** A file past this size is not read: no review's file is that large. */
export const MAX_FILE = 16 * 1024 * 1024

/**
 * A file's time and size, when it is a file small enough to read: a FIFO or a
 * device would hold the server's answer.
 * @param {string} file
 */
export async function sizeOf(file) {
  const info = await stat(file)
  if (!info.isFile() || info.size > MAX_FILE)
    throw new Error('not a file, or larger than 16 MiB')
  return { at: info.mtimeMs, stamp: `${info.mtimeMs}:${info.size}` }
}

/**
 * A small regular file's text, read from the handle it was checked on: a
 * path swapped for a FIFO after a stat would hold the server's answer.
 * @param {string} file
 * @param {number} [max]
 */
export async function readSmall(file, max = MAX_FILE) {
  const handle = await open(file, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.size > max)
      throw new Error(`not a file, or larger than ${max / 1024} KiB`)
    return await handle.readFile('utf8')
  } finally {
    await handle.close()
  }
}
