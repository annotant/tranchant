// A project's checkout when the app has none of it here (home.mjs; the
// choice is kept in projects.json, lib/projects.mjs): a folder the user
// names, checked before it is kept, or a partial clone in the cache,
// `<state>/clones/<host>/<path>`, its files fetched as the reviewers read
// them. The cache cleans itself: a clone no review used for 30 days goes.
// The clone runs with the CLI that lists the project (`gh repo clone`,
// `glab repo clone`), so it follows that CLI's git protocol and login.
import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import {
  lstat,
  mkdir,
  readdir,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { errorCode } from './errors.mjs'
import { ForgeRefusal, forgeOf } from './forge.mjs'
import { reviewDir, STATE_ROOT } from './project.mjs'
import { forgetCheckout, isProjectKey, keyOf } from './projects.mjs'
import { expandHome } from './settings.mjs'

const exec = promisify(execFile)

/** The cache's clones, one folder per project key. */
export const CLONES_DIR = path.join(STATE_ROOT, 'clones')
/** A clone no review used for this long goes when the app opens, or on Clean now. */
export const UNUSED_DAYS = 30
const DAY_MS = 24 * 60 * 60_000
/** Where a clone notes its last use, inside its .git: never a file of the project. */
const USED = 'tranchant-used'
/** A clone being made, beside the folder it becomes: never listed, cleaned once a day old. */
const PART = '.part-'
/** A half-made clone's name ends so: a project's own name may hold `.part-`. */
const HALF = /\.part-[0-9a-f]{8}$/
/** Deeper than any GitLab group nests: a folder past it is no clone of the cache's. */
const MAX_DEPTH = 12
/** A clone half made this long ago was left by an app that ended: no app clones for a day. */
const LEFT_MS = DAY_MS

const gh = () => process.env.TRANCHANT_GH || 'gh'
const glab = () => process.env.TRANCHANT_GLAB || 'glab'

/** The folder of `key`'s clone in the cache. @param {string} key */
export const cloneDirOf = (key) => path.join(CLONES_DIR, ...key.split('/'))

/** Whether `dir` is in the cache: a clone Tranchant made, its to remove. @param {string} dir */
export const isCached = (dir) => {
  const relative = path.relative(CLONES_DIR, dir)
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
}

/** git's words when it failed, its first line. @param {unknown} error */
function gitSaid(error) {
  const stderr =
    typeof error === 'object' && error !== null && 'stderr' in error
      ? String(error.stderr)
      : ''
  return (stderr.trim() || String(error)).split('\n')[0] ?? ''
}

/**
 * Whether the folder the user named is a checkout of `key`, and its top
 * when it is: refused, in words that say why, when it is not there, not a
 * git checkout, or a clone of another project.
 * @param {string} given As typed: `~/` stands for the home folder.
 * @param {string} key
 * @param {'auto' | 'glab' | 'gh'} postWith
 * @returns {Promise<{ ok: true, dir: string } | { ok: false, said: string }>}
 */
export async function checkFolder(given, key, postWith) {
  const folder = expandHome(given.trim())
  if (!path.isAbsolute(folder))
    return {
      ok: false,
      said: `${given.trim()} is not a full path: start it with / or ~/`,
    }
  try {
    if (!(await stat(folder)).isDirectory())
      return { ok: false, said: `${folder} is not a folder` }
  } catch {
    return { ok: false, said: `${folder} is not there` }
  }
  let dir
  try {
    // In English whatever the user's locale: its words are read below.
    const { stdout } = await exec('git', ['-C', folder, 'rev-parse', '--show-toplevel'], {
      timeout: 5000,
      env: { ...process.env, LC_ALL: 'C' },
    })
    dir = stdout.trim()
  } catch (error) {
    const said = gitSaid(error)
    if (/not a git repository/i.test(said))
      return {
        ok: false,
        said: `${folder} is not a git checkout: it has no .git. Pick the folder git clone made.`,
      }
    return { ok: false, said: `git cannot read ${folder}: ${said}` }
  }
  if (!dir) return { ok: false, said: `${folder} is a bare repository, not a checkout` }
  let forge
  try {
    forge = await forgeOf(dir, postWith)
  } catch (error) {
    if (!(error instanceof ForgeRefusal)) throw error
    return { ok: false, said: `${dir} names no project: ${error.message}` }
  }
  const found = keyOf(forge.host, forge.path)
  if (found !== key)
    return {
      ok: false,
      said: `${dir} is a clone of ${found}, not of ${key}. Pick the project’s own clone, or clone it into the cache.`,
    }
  return { ok: true, dir }
}

/**
 * What clones `key` with the CLI that lists it: the program, its arguments
 * and environment, and the command as the page says it.
 * @param {{ tool: 'gh' | 'glab', host: string, path: string }} forge
 * @param {string} dir
 */
function cloneCommandOf(forge, dir) {
  const flags = ['--', '--filter=blob:none']
  const variable = forge.tool === 'gh' ? 'GH_HOST' : 'GITLAB_HOST'
  const fallback = forge.tool === 'gh' ? 'github.com' : 'gitlab.com'
  const words = ['repo', 'clone', forge.path, dir, ...flags]
  return {
    program: forge.tool === 'gh' ? gh() : glab(),
    // git says its progress only to a terminal, unless asked.
    args: [...words, '--progress'],
    env: { [variable]: forge.host },
    command: `${forge.host === fallback ? '' : `${variable}=${forge.host} `}${forge.tool} ${words.join(' ')}`,
  }
}

/**
 * How to mend a clone git refused, when its words say: a key the SSH
 * server refused is mended by cloning over HTTPS, with the CLI's own login.
 * @param {'gh' | 'glab'} tool
 * @param {string} host
 * @param {string} said
 */
function cloneHintOf(tool, host, said) {
  const command = `${tool} config set git_protocol https --host ${host}`
  if (/Permission denied \(publickey/i.test(said))
    return {
      said: `${tool} lists the project with its own login, but git clones over SSH, with your SSH key. Add the key to ${host}, or have ${tool} clone over HTTPS:`,
      command,
    }
  if (/Host key verification failed/i.test(said))
    return {
      said: `git clones over SSH, and ${host}’s host key is not among those you trust yet. Connect once with ssh to accept it, or have ${tool} clone over HTTPS:`,
      command,
    }
  return undefined
}

/**
 * Where a clone is: making (its phase and percent once git says them),
 * made, refused, or canceled.
 * @typedef {{ state: 'cloning', command: string, phase?: string, percent?: number }
 *   | { state: 'done', dir: string }
 *   | { state: 'failed', command: string, said: string, hint?: { said: string, command: string } }
 *   | { state: 'canceled' }} Clone
 */

/** By key, the clones this server started, and how to stop one still running. @type {Map<string, { clone: Clone, stop?: () => void }>} */
const clones = new Map()

/** A clone's state, none when this server never started one. @param {string} key */
export const cloneOf = (key) => clones.get(key)?.clone

/** Whether `key`'s clone is being made: its folder is not to be touched. @param {string} key */
const cloning = (key) => clones.get(key)?.clone.state === 'cloning'

/** git's last progress line: its phase and percent. @param {string} said */
function progressOf(said) {
  const all = [...said.matchAll(/([A-Z][a-z]+(?: [a-z]+)?):\s+(\d{1,3})%/g)]
  const last = all.at(-1)
  return last ? { phase: last[1] ?? '', percent: Math.min(100, Number(last[2])) } : {}
}

/** What git said when it failed: its error lines, without its progress. @param {string} said */
function failureOf(said) {
  const lines = said
    .split(/[\r\n]+/)
    .map((line) => line.trim())
    .filter((line) => line && !/^\S.*:\s+\d{1,3}%/.test(line))
  // A line git starts with its verdict, or one saying the remote said no anywhere in it.
  const fatal = lines.filter(
    (line) => /^(?:fatal|error)\b/i.test(line) || /denied|refused/i.test(line),
  )
  return (fatal.length ? fatal : lines).slice(-2).join(' ') || 'the clone stopped'
}

/** An error's words. @param {unknown} error */
const words = (error) => (error instanceof Error ? error.message : String(error))

/** Why `dir` cannot be `key`'s clone: a link out of the cache, or a folder inside another clone. @param {string} dir */
async function outOfPlace(dir) {
  const root = await realpath(CLONES_DIR)
  for (let up = path.dirname(dir); isCached(up); up = path.dirname(up)) {
    if ((await lstat(up)).isSymbolicLink()) return `${up} is a link`
    if (existsSync(path.join(up, '.git'))) return `${up} is a clone already`
  }
  const real = await realpath(path.dirname(dir))
  if (real !== root && !real.startsWith(`${root}${path.sep}`))
    return `${path.dirname(dir)} is not in the cache`
  return undefined
}

/**
 * Starts `key`'s partial clone into the cache, unless it is being made:
 * `kept` runs once it is there, its origin checked. A clone of `key`
 * already in the cache is kept as is. Never throws: a failure is the
 * clone's state.
 * @param {string} key
 * @param {{ tool: 'gh' | 'glab', host: string, path: string }} forge
 * @param {(dir: string) => Promise<void>} kept
 * @param {'auto' | 'glab' | 'gh'} postWith
 * @returns {Promise<Clone>}
 */
export async function startClone(key, forge, kept, postWith) {
  const running = clones.get(key)
  if (running?.clone.state === 'cloning') return running.clone
  const dir = cloneDirOf(key)
  const { program, args, env, command } = cloneCommandOf(forge, dir)
  /** @type {{ clone: Clone, stop?: () => void }} */
  const job = { clone: { state: 'cloning', command } }
  // Set before any wait: a second request in the meantime gets this one.
  clones.set(key, job)
  const fail = (/** @type {string} */ said) => {
    job.clone = { state: 'failed', command, said }
    delete job.stop
    return job.clone
  }
  /** Keeps the clone at `from`, once its origin is the project's, as `key`'s checkout. @param {string} from */
  const keep = async (from) => {
    const checked = await checkFolder(from, key, postWith)
    if (!checked.ok) return checked.said
    if (from !== dir) await rename(from, dir)
    await markUsed(dir)
    await kept(dir)
    return undefined
  }
  let part = ''
  try {
    await mkdir(path.dirname(dir), { recursive: true })
    const wrong = await outOfPlace(dir)
    if (wrong) return fail(`${dir} cannot be the clone: ${wrong}`)
    if (existsSync(dir)) {
      const refused = await keep(dir)
      if (refused)
        return fail(`${dir} is in the way: ${refused}. Remove it from the cache first.`)
      job.clone = { state: 'done', dir }
      return job.clone
    }
    part = `${dir}${PART}${randomUUID().slice(0, 8)}`
  } catch (error) {
    return fail(words(error))
  }
  const partArgs = args.map((one) => (one === dir ? part : one))
  /** @type {import('node:child_process').ChildProcess} */
  let child
  try {
    // Its own group: gh and glab run git, which a stop must end too.
    child = spawn(program, partArgs, {
      env: { ...process.env, ...env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' },
      stdio: ['ignore', 'ignore', 'pipe'],
      detached: true,
    })
  } catch (error) {
    return fail(words(error))
  }
  let said = ''
  let canceled = false
  let ended = false
  job.stop = () => {
    canceled = true
    try {
      if (child.pid) process.kill(-child.pid, 'SIGTERM')
    } catch {
      child.kill('SIGTERM')
    }
  }
  child.stderr?.setEncoding('utf8')
  child.stderr?.on('data', (chunk) => {
    // The last lines are enough: progress and the error that ended it.
    said = (said + chunk).slice(-8000)
    if (job.clone.state === 'cloning') job.clone = { ...job.clone, ...progressOf(said) }
  })
  /** The clone's end, once: a CLI that never started says so, then closes too. */
  const end = async (/** @type {number | null} */ code, /** @type {string} */ error) => {
    if (ended) return
    ended = true
    delete job.stop
    if (code === 0 && !canceled) {
      try {
        const refused = await keep(part)
        job.clone = refused
          ? { state: 'failed', command, said: refused }
          : { state: 'done', dir }
      } catch (failure) {
        job.clone = { state: 'failed', command, said: words(failure) }
      }
    } else if (canceled) job.clone = { state: 'canceled' }
    else {
      const text = error || failureOf(said)
      const hint = cloneHintOf(forge.tool, forge.host, text)
      job.clone = { state: 'failed', command, said: text, ...(hint && { hint }) }
    }
    if (job.clone.state !== 'done')
      await rm(part, { recursive: true, force: true }).catch((failure) =>
        console.error(`tranchant: ${part} not removed: ${words(failure)}`),
      )
  }
  child.on('error', (error) => {
    const missing = /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT'
    void end(
      null,
      missing ? `${forge.tool} is not installed, or not on the PATH` : words(error),
    )
  })
  child.on('close', (code) => void end(code, ''))
  return job.clone
}

/** Forgets what this server knows of `key`'s clone, unless it is being made: its project asks afresh. @param {string} key */
export function forgetClone(key) {
  if (!cloning(key)) clones.delete(key)
}

/** Stops `key`'s clone being made: its half-made folder goes. @param {string} key */
export function cancelClone(key) {
  const job = clones.get(key)
  if (job?.clone.state !== 'cloning' || !job.stop) return false
  job.stop()
  return true
}

/** Stops every clone being made: the server is ending. */
export function stopClones() {
  for (const job of clones.values()) job.stop?.()
}

/** Notes that a review uses the clone at `dir`, a clone of the cache only. @param {string} dir */
export async function markUsed(dir) {
  if (!isCached(dir)) return
  await writeFile(path.join(dir, '.git', USED), `${new Date().toISOString()}\n`)
}

/** A path's time: none when it is not there, now when it cannot be read (in use, as far as anyone knows). @param {string} file */
const timeOf = (file) =>
  stat(file).then(
    (info) => info.mtimeMs,
    (error) => (errorCode(error) === 'ENOENT' ? 0 : Date.now()),
  )

/** When a review last used the clone at `dir`: a pick in it, or a review of it. @param {string} dir */
async function usedAt(dir) {
  const reviews = path.dirname(reviewDir(dir, 'x'))
  const names = await readdir(reviews).catch((error) => {
    if (errorCode(error) === 'ENOENT') return /** @type {string[]} */ ([])
    throw error
  })
  const times = await Promise.all([
    timeOf(path.join(dir, '.git', USED)),
    // Written once, by the clone: the folder's own time moves with any git command.
    timeOf(path.join(dir, '.git', 'config')),
    ...names.map((name) => timeOf(path.join(reviews, name))),
  ])
  return Math.max(...times)
}

/** The bytes under `dir`, its links not followed. @param {string} dir @returns {Promise<number>} */
async function bytesOf(dir) {
  let total = 0
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    const one = path.join(dir, entry.name)
    if (entry.isDirectory()) total += await bytesOf(one)
    else
      total += await lstat(one).then(
        (info) => info.size,
        () => 0,
      )
  }
  return total
}

/**
 * The clones the cache holds, each by its key: those under `CLONES_DIR`
 * with a `.git`. A clone being made is not one: its folder goes into `half`.
 * @param {string[]} half
 * @param {string} [dir]
 * @param {string[]} [parts]
 * @returns {Promise<{ key: string, dir: string }[]>}
 */
async function clonesIn(half, dir = CLONES_DIR, parts = []) {
  const entries = await readdir(dir, { withFileTypes: true }).catch((error) => {
    // No cache yet is an empty one; one that cannot be read is said.
    if (errorCode(error) === 'ENOENT') return []
    throw error
  })
  if (parts.length >= 3 && entries.some((one) => one.name === '.git'))
    return isProjectKey(parts.join('/')) ? [{ key: parts.join('/'), dir }] : []
  if (parts.length >= MAX_DEPTH) return []
  const folders = entries.filter((one) => one.isDirectory())
  for (const one of folders) if (HALF.test(one.name)) half.push(path.join(dir, one.name))
  const found = await Promise.all(
    folders
      .filter((one) => !HALF.test(one.name))
      .map((one) => clonesIn(half, path.join(dir, one.name), [...parts, one.name])),
  )
  return found.flat()
}

/**
 * A clone of the cache: its key, folder, size, last use, and whether the
 * cleanup would remove it now.
 * @typedef {{ key: string, dir: string, bytes: number, usedAt: string, stale: boolean }} Cached
 */

/**
 * What the cache holds, the least recently used first.
 * @param {number} [now]
 * @returns {Promise<Cached[]>}
 */
export async function cacheEntries(now = Date.now()) {
  const found = await clonesIn([])
  const read = await Promise.all(
    found.map(async (one) => {
      const [bytes, at] = await Promise.all([bytesOf(one.dir), usedAt(one.dir)])
      return {
        ...one,
        bytes,
        usedAt: new Date(at).toISOString(),
        stale: now - at > UNUSED_DAYS * DAY_MS,
      }
    }),
  )
  return read.toSorted((a, b) => a.usedAt.localeCompare(b.usedAt))
}

/**
 * The work in the clone at `dir` that removing it would lose: changes not
 * committed, or commits on no remote. None when git says there is none.
 * @param {string} dir
 */
async function workIn(dir) {
  const git = async (/** @type {string[]} */ more) =>
    // No optional lock: a status must not rewrite the index, nor look like a use.
    (
      await exec('git', ['--no-optional-locks', '-C', dir, ...more], {
        timeout: 15_000,
        env: { ...process.env, LC_ALL: 'C' },
      })
    ).stdout.trim()
  try {
    if (await git(['status', '--porcelain'])) return 'it has changes not committed'
    if (await git(['rev-list', '-n', '1', '--branches', '--not', '--remotes']))
      return 'it has commits on no remote'
    // Any worktree of the clone (a request's review's, most often): removing the clone would break it.
    const trees = (await git(['worktree', 'list', '--porcelain']))
      .split('\n')
      .filter((line) => line.startsWith('worktree '))
    if (trees.length > 1) return 'it has worktrees'
    return undefined
  } catch (error) {
    return `git cannot say whether it holds work: ${gitSaid(error)}`
  }
}

/**
 * Removes clones of the cache, and forgets each as its project's checkout
 * when it still is: `only` that project's, else every one past the rule.
 * Never one being made, nor one holding work. `removed`, each with its
 * size; `failed`, each left in the cache with why; `unforgotten`, each
 * removed whose checkout projects.json could not forget.
 * @param {{ only?: string, now?: number }} [options]
 */
export async function cleanCache({ only, now = Date.now() } = {}) {
  /** @type {{ key: string, dir: string, bytes: number }[]} */
  const removed = []
  /** @type {{ key: string, said: string }[]} */
  const failed = []
  /** @type {{ key: string, said: string }[]} */
  const unforgotten = []
  /** @type {string[]} */
  const half = []
  await clonesIn(half)
  // Left by an app that ended mid-clone: never one this app or another is making.
  for (const dir of half)
    if (now - (await timeOf(dir)) > LEFT_MS)
      await rm(dir, { recursive: true, force: true }).catch((error) =>
        failed.push({ key: path.relative(CLONES_DIR, dir), said: words(error) }),
      )
  const entries = await cacheEntries(now)
  const due = entries.filter((one) =>
    only ? one.key === only : one.stale && !cloning(one.key),
  )
  for (const one of due) {
    if (cloning(one.key)) {
      failed.push({ key: one.key, said: 'it is being cloned' })
      continue
    }
    const work = await workIn(one.dir)
    if (work) {
      failed.push({ key: one.key, said: `${work}: kept` })
      continue
    }
    try {
      await rm(one.dir, { recursive: true, force: true })
    } catch (error) {
      failed.push({ key: one.key, said: words(error) })
      continue
    }
    clones.delete(one.key)
    removed.push({ key: one.key, dir: one.dir, bytes: one.bytes })
    // Removed either way: a checkout kept for a folder no longer there is refused at the next pick.
    await forgetCheckout(one.key, one.dir).catch((error) =>
      unforgotten.push({ key: one.key, said: words(error) }),
    )
  }
  return { removed, failed, unforgotten }
}
