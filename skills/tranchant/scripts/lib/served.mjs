// Where a review is served: `server.json` beside review.json, written by
// its server (server.mjs) once it listens and removed as it ends. The app
// (home.mjs) reads it to show the review in its own page, and a host to
// leave a review another session serves to that session. A file left by a
// server that was killed says nothing: it is trusted only once /api/health
// there answers the review's id. docs/review-file.md, server.json.
import { randomBytes } from 'node:crypto'
import { readFileSync, rmSync } from 'node:fs'
import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'

/** server.json's format this code writes and reads. */
const SERVER_FORMAT = 1

/** How long a review's server has to answer /api/health. */
const HEALTH_MS = 2000

/** @param {string} dir The review's folder. */
const serverFile = (dir) => path.join(dir, 'server.json')

/** A review id as a url's segment: never a path. */
export const REVIEW_ID = /^[\w][\w.-]{0,127}$/

/**
 * Records that this process serves the review in `dir` on `port`: a temp
 * file renamed, removed when the process exits while it still names it.
 * @param {string} dir
 * @param {number} port
 */
export async function recordServer(dir, port) {
  const file = serverFile(dir)
  const temp = `${file}.${randomBytes(6).toString('hex')}.tmp`
  try {
    await writeFile(
      temp,
      `${JSON.stringify({ format: SERVER_FORMAT, port, pid: process.pid, since: Date.now() })}\n`,
    )
    await rename(temp, file)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined)
    throw error
  }
  process.on('exit', () => {
    try {
      // Another server took the review since: its file stays.
      if (JSON.parse(readFileSync(file, 'utf8')).pid === process.pid)
        rmSync(file, { force: true })
    } catch {}
  })
}

/**
 * `GET /api/health` of the server on `port`: its JSON, or undefined when
 * nothing answers in time, or not with JSON.
 * @param {number} port
 * @returns {Promise<any>}
 */
function healthOf(port) {
  return new Promise((resolve) => {
    const req = http.get(
      { host: '127.0.0.1', port, path: '/api/health', timeout: HEALTH_MS },
      (res) => {
        let raw = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => {
          raw += chunk
          if (raw.length > 10_000) req.destroy()
        })
        res.on('end', () => {
          try {
            resolve(JSON.parse(raw))
          } catch {
            resolve(undefined)
          }
        })
      },
    )
    req.on('timeout', () => req.destroy())
    req.on('error', () => resolve(undefined))
    req.on('close', () => resolve(undefined))
  })
}

/**
 * The server of review `id`, in `dir`, when one serves it now: its port and
 * its plugin's version, checked with /api/health; undefined otherwise.
 * `newer`: its server.json is of a format this code does not know.
 * @param {string} dir
 * @param {string} id
 * @returns {Promise<{ port: number, version?: string, newer?: true } | undefined>}
 */
export async function servedAt(dir, id) {
  let record
  try {
    record = JSON.parse(await readFile(serverFile(dir), 'utf8'))
  } catch {
    return undefined
  }
  const port = record?.port
  if (!Number.isInteger(port) || port < 1 || port > 65535) return undefined
  const health = await healthOf(port)
  if (health?.ok !== true || health.review !== id) return undefined
  return {
    port,
    ...(typeof health.version === 'string' && { version: health.version }),
    ...(Number.isInteger(record.format) &&
      record.format > SERVER_FORMAT && { newer: true }),
  }
}

/**
 * The id review.json holds in `dir`, when it is one a url can name.
 * @param {string} dir
 * @returns {Promise<{ id: string, title: string } | undefined>}
 */
export async function reviewIn(dir) {
  try {
    const review = JSON.parse(await readFile(path.join(dir, 'review.json'), 'utf8'))
    return typeof review?.id === 'string' && REVIEW_ID.test(review.id)
      ? {
          id: review.id,
          title: typeof review.title === 'string' ? review.title : review.id,
        }
      : undefined
  } catch {
    return undefined
  }
}
