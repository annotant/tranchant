// The apps the `tranchant` command started (app.mjs, home.mjs --standalone),
// one per project, in the state folder: where each listens, so a second
// `tranchant` in the same project opens it instead of starting another.
// A record says its `format`: one a newer Tranchant wrote is not guessed at.
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { hashOf, IDENTITY, STATE_ROOT } from './project.mjs'

/** The record's format this code writes and reads. */
const APP_FORMAT = 1

/**
 * @typedef {{ pid: number, port: number, project: string, version?: string, root?: string, newer?: true }} App
 * `newer`: written by a Tranchant whose format this one does not know.
 */

/** The url's port, when it is the loopback's and nothing else. */
const LOOPBACK = /^http:\/\/127\.0\.0\.1:(\d{1,5})$/

/** Where an app listens: the record's url is rebuilt from its port, so a record edited by hand reaches no other host. @param {number} port */
export const appUrl = (port) => `http://127.0.0.1:${port}`

const appsDir = () => path.join(STATE_ROOT, 'apps')

/** The record of the project's app, while it runs. @param {string} project */
export const appFile = (project) => path.join(appsDir(), `${hashOf(project)}.json`)

/** What the project's app says on stdout and stderr, as it has no terminal. @param {string} project */
export const appLog = (project) => path.join(appsDir(), `${hashOf(project)}.log`)

/**
 * The record home.mjs writes once it listens on `url`.
 * @param {string} project
 * @param {string} url
 */
export const appRecord = (project, url) => ({
  format: APP_FORMAT,
  pid: process.pid,
  url,
  project,
  ...IDENTITY,
})

/** The app a record's JSON names, when it reads as one. @param {any} app @returns {App | undefined} */
function appOf(app) {
  const port = Number(LOOPBACK.exec(typeof app?.url === 'string' ? app.url : '')?.[1])
  if (
    !Number.isInteger(app?.pid) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    typeof app.project !== 'string'
  )
    return undefined
  return {
    pid: app.pid,
    port,
    project: app.project,
    ...(typeof app.version === 'string' && { version: app.version }),
    ...(typeof app.root === 'string' && { root: app.root }),
    ...(Number.isInteger(app.format) && app.format > APP_FORMAT && { newer: true }),
  }
}

/**
 * The project's app as its record says, when the record reads as one: it may
 * have died since, which only its process and its /api/health tell.
 * @param {string} project
 * @returns {Promise<App | undefined>}
 */
export async function readApp(project) {
  try {
    const app = appOf(JSON.parse(await readFile(appFile(project), 'utf8')))
    if (app?.project === project) return app
  } catch {
    // None, or half written: as if none ran.
  }
  return undefined
}

/** Every app a record names, running or not. @returns {Promise<App[]>} */
export async function listApps() {
  /** @type {App[]} */
  const apps = []
  for (const name of await readdir(appsDir()).catch(() => [])) {
    if (!name.endsWith('.json')) continue
    try {
      const app = appOf(JSON.parse(await readFile(path.join(appsDir(), name), 'utf8')))
      if (app && name === `${hashOf(app.project)}.json`) apps.push(app)
    } catch {
      // Half written: as if none ran.
    }
  }
  return apps
}
