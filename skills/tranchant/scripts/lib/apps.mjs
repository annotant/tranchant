// The apps the `tranchant` command started (app.mjs, home.mjs --standalone),
// one per project, in the state folder: where each listens, so a second
// `tranchant` in the same project opens it instead of starting another.
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { hashOf, STATE_ROOT } from './project.mjs'

/** @typedef {{ pid: number, url: string, project: string, version: string }} App */

const appsDir = () => path.join(STATE_ROOT, 'apps')

/** The record of the project's app, while it runs. @param {string} project */
export const appFile = (project) => path.join(appsDir(), `${hashOf(project)}.json`)

/** What the project's app says on stdout and stderr, as it has no terminal. @param {string} project */
export const appLog = (project) => path.join(appsDir(), `${hashOf(project)}.log`)

/**
 * The project's app as its record says, when the record reads as one: it may
 * have died since, which only its process and its /api/health tell.
 * @param {string} project
 * @returns {Promise<App | undefined>}
 */
export async function readApp(project) {
  try {
    const app = JSON.parse(await readFile(appFile(project), 'utf8'))
    if (
      Number.isInteger(app?.pid) &&
      typeof app.url === 'string' &&
      app.url.startsWith('http://127.0.0.1:') &&
      app.project === project
    )
      return app
  } catch {
    // None, or half written: as if none ran.
  }
  return undefined
}
