// Opens a terminal running an interactive Claude Code session in a project:
// what the app does with a pick where Claude Code has no `--bg`
// (`tranchant`), and its Trust this folder, `claude` on no prompt. The
// user's own session, never `claude -p` nor the Agent SDK: an API key in its
// environment is removed, so it runs on the user's subscription.
// The terminal: the settings' `terminal` (a program, or a command with
// `{dir}` and `{command}`), else on macOS Terminal.app, on Linux $TERMINAL
// then the first of LINUX found, on Windows Windows Terminal then a console
// window. TRANCHANT_TERMINAL names a program run instead (the tests'), given
// the folder, then the command line.
import { spawn } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { mkdtemp, open, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

/** What `-p` would bill instead of the subscription: never passed on. */
const KEYS = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN']

/** The Linux terminals looked for after $TERMINAL, in order. */
const LINUX = ['x-terminal-emulator', 'gnome-terminal', 'konsole', 'kitty']

/** Those whose `-e` takes one string: `-x` takes the rest of the line. */
const DASH_X = new Set(['xfce4-terminal', 'terminator', 'mate-terminal'])

/** A terminal that fails within it is said to; one still running then has opened, and a later failure goes unseen. */
const OPEN_MS = 1500

/** A launcher that hands the window over (osascript, wt) may wait on a permission prompt: past this, it has opened. */
const WAIT_MS = 60_000

/** A word the shell reads as is, whatever it holds. @param {string} word */
const shellQuote = (word) => `'${word.replaceAll("'", `'\\''`)}'`

/** A word PowerShell reads as is: it takes ‘ ’ ‚ ‛ for quotes too. @param {string} word */
const psQuote = (word) => `'${word.replace(/['\u2018-\u201B]/g, '$&$&')}'`

/**
 * The line that starts `claude` on `prompt` in `dir`, on none, attached to
 * a background session (`{ attach }`, its id), or on a prompt with a
 * plugin of its own (`{ run, plugin }`): what the terminal runs,
 * and what the page offers to paste when none opens. A POSIX shell's line;
 * on Windows, PowerShell's.
 * @param {string} dir
 * @param {Prompt} prompt
 * @param {NodeJS.Platform} [platform]
 */
export function claudeLine(dir, prompt, platform = process.platform) {
  const quote = platform === 'win32' ? psQuote : shellQuote
  const words =
    typeof prompt === 'object'
      ? 'attach' in prompt
        ? ` attach ${quote(prompt.attach)}`
        : ` --plugin-dir ${quote(prompt.plugin)} ${quote(prompt.run)}`
      : prompt
        ? ` ${quote(prompt)}`
        : ''
  if (platform === 'win32') {
    const unset = KEYS.map((key) => `Env:${key}`).join(', ')
    return `Set-Location -LiteralPath ${psQuote(dir)}; Remove-Item ${unset} -ErrorAction SilentlyContinue; claude${words}`
  }
  const unset = KEYS.map((key) => `-u ${key}`).join(' ')
  return `cd ${shellQuote(dir)} && env ${unset} claude${words}`
}

/**
 * What `claude` runs on in a terminal: a prompt, nothing, a background
 * session to attach to, or a prompt (`run`) with the plugin at `plugin`
 * loaded over any Claude Code installed.
 * @typedef {string | undefined | { attach: string } | { run: string, plugin: string }} Prompt
 */

/** A string AppleScript reads as is. @param {string} text */
const appleQuote = (text) => `"${text.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`

/**
 * `line` for `sh -c`, kept on screen when it fails: a terminal closes with
 * its command, and `claude: not found` would go unread.
 * @param {string} line
 */
const held = (line) =>
  `${line} || { printf '\\n%s' 'Claude Code did not start, or ended with an error. Press Enter to close.'; read -r _; }`

/** Windows' own folder of programs: never the project's, where a planted cmd.exe would run first. @param {NodeJS.ProcessEnv} env */
const system32 = (env) =>
  path.win32.join(env.SystemRoot ?? env.SYSTEMROOT ?? 'C:\\Windows', 'System32')

/**
 * PowerShell running `line` and staying open, its command encoded: no
 * quoting of wt's, cmd's or start's to get past.
 * @param {string} line
 * @param {NodeJS.ProcessEnv} env
 */
const powerShell = (line, env) => [
  path.win32.join(system32(env), 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
  '-NoExit',
  '-EncodedCommand',
  Buffer.from(line, 'utf16le').toString('base64'),
]

/**
 * Where `name` is, as the shell would find it: a path as it is, else the
 * first of the PATH's folders that holds it (`.exe` or `.com` on Windows:
 * Node starts no `.cmd` without a shell). Undefined when nowhere.
 * @param {string} name
 * @param {NodeJS.ProcessEnv} env
 * @param {NodeJS.Platform} platform
 */
export function findProgram(name, env, platform) {
  const windows = platform === 'win32'
  const sep = windows ? ';' : ':'
  const endings = windows ? ['', '.exe', '.com'] : ['']
  const usable = (/** @type {string} */ file) => {
    try {
      // On Windows the bit does not exist: being there is enough. A folder has it too.
      accessSync(file, windows ? constants.F_OK : constants.X_OK)
      return statSync(file).isFile()
    } catch {
      return false
    }
  }
  const paths = /[\\/]/.test(name)
    ? [name]
    : (env.PATH ?? env.Path ?? '')
        .split(sep)
        .filter(Boolean)
        .map((dir) => path.join(dir, name))
  for (const file of paths)
    for (const ending of endings) if (usable(file + ending)) return file + ending
  return undefined
}

/**
 * How a terminal is started: its program, its arguments, the name the
 * page says; `verbatim`, its arguments one line Node does not quote
 * (cmd's); `waits`, a launcher that returns once the window is open,
 * waited for up to WAIT_MS, else for OPEN_MS.
 * @typedef {{ name: string, program: string, args: string[], verbatim?: true, waits?: true }} Launch
 */

/**
 * The terminal `word` names, run on `line`: one Tranchant knows by its
 * name, else one that takes `-e` as xterm does ($TERMINAL's convention).
 * @param {string} word
 * @param {string} found Where it is: what is run.
 * @param {string} line
 * @param {NodeJS.Platform} platform
 * @param {NodeJS.ProcessEnv} env
 * @returns {Launch}
 */
function launchOf(word, found, line, platform, env) {
  const base = path.basename(word).replace(/\.(exe|app)$/i, '')
  if (platform === 'darwin' && base === 'Terminal')
    return {
      name: 'Terminal',
      program: 'osascript',
      args: [
        '-e',
        `tell application "Terminal" to do script ${appleQuote(line)}`,
        '-e',
        'tell application "Terminal" to activate',
      ],
      waits: true,
    }
  if (platform === 'win32')
    return base.toLowerCase() === 'wt'
      ? {
          name: 'Windows Terminal',
          program: found,
          args: powerShell(line, env),
          waits: true,
        }
      : { name: base, program: found, args: ['-e', ...powerShell(line, env)] }
  const shell = ['sh', '-c', held(line)]
  if (base === 'gnome-terminal')
    return { name: base, program: found, args: ['--', ...shell], waits: true }
  if (base === 'kitty') return { name: base, program: found, args: shell }
  if (DASH_X.has(base)) return { name: base, program: found, args: ['-x', ...shell] }
  return { name: base, program: found, args: ['-e', ...shell] }
}

/**
 * The user's own command, `{dir}` and `{command}` given: run by `sh -c`,
 * or on Windows by cmd.
 * @param {string} template
 * @param {string} dir
 * @param {string} line
 * @param {NodeJS.Platform} platform
 * @param {NodeJS.ProcessEnv} env
 * @returns {Launch}
 */
function commandOf(template, dir, line, platform, env) {
  const name = template.trim().split(/\s+/)[0] ?? template
  if (platform === 'win32') {
    const [shell, ...args] = powerShell(line, env)
    const filled = template
      .replaceAll('{dir}', `"${dir}"`)
      .replaceAll('{command}', [`"${shell}"`, ...args].join(' '))
    return {
      name,
      program: path.win32.join(system32(env), 'cmd.exe'),
      // cmd parses its own line: Node's quoting would get in its way.
      args: ['/d', '/s', '/c', `"${filled}"`],
      verbatim: true,
    }
  }
  const filled = template
    .replaceAll('{dir}', shellQuote(dir))
    .replaceAll('{command}', `sh -c ${shellQuote(held(line))}`)
  return { name, program: 'sh', args: ['-c', filled] }
}

/**
 * The terminal that would open on `dir`, `prompt`: how it starts, or
 * what was looked for, found nowhere.
 * @param {string} dir
 * @param {Prompt} prompt
 * @param {{ setting?: string | null, env?: NodeJS.ProcessEnv, platform?: NodeJS.Platform, find?: (name: string) => string | undefined }} [options]
 * @returns {{ line: string } & ({ launch: Launch } | { none: string })}
 */
export function terminalFor(dir, prompt, options = {}) {
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  const find = options.find ?? ((name) => findProgram(name, env, platform))
  const line = claudeLine(dir, prompt, platform)
  const custom = env.TRANCHANT_TERMINAL
  if (custom)
    return {
      line,
      launch: {
        name: path.basename(custom),
        program: custom,
        args: [dir, line],
        waits: true,
      },
    }
  const setting = options.setting?.trim()
  if (setting?.includes('{command}'))
    return { line, launch: commandOf(setting, dir, line, platform, env) }
  /** @param {string} word */
  const named = (word) => {
    const found = find(word)
    return found
      ? { line, launch: launchOf(word, found, line, platform, env) }
      : undefined
  }
  if (setting) {
    if (platform === 'darwin' && setting.replace(/\.app$/, '') === 'Terminal')
      return { line, launch: launchOf('Terminal', 'osascript', line, platform, env) }
    return (
      named(setting) ?? {
        line,
        none: `${setting}, the settings' terminal, is not a program on the PATH: name it with its command, holding {command}`,
      }
    )
  }
  if (platform === 'darwin')
    return { line, launch: launchOf('Terminal', 'osascript', line, platform, env) }
  if (platform === 'win32') {
    const wt = named('wt')
    if (wt) return wt
    return {
      line,
      launch: {
        name: 'a console window',
        program: path.win32.join(system32(env), 'cmd.exe'),
        args: ['/d', '/c', 'start', '""', ...powerShell(line, env)],
        verbatim: true,
        waits: true,
      },
    }
  }
  const terminal = env.TERMINAL?.trim()
  const fromEnv = terminal ? named(terminal) : undefined
  if (fromEnv) return fromEnv
  for (const word of LINUX) {
    const found = named(word)
    if (found) return found
  }
  const looked = `none of ${LINUX.slice(0, -1).join(', ')} or ${LINUX.at(-1)} is installed`
  return {
    line,
    none: terminal
      ? `$TERMINAL (${terminal}) is not found, and ${looked}`
      : `$TERMINAL is not set, and ${looked}`,
  }
}

/** The environment the terminal gets: the API keys removed. @param {NodeJS.ProcessEnv} env */
const withoutKeys = (env) =>
  Object.fromEntries(Object.entries(env).filter(([key]) => !KEYS.includes(key)))

/** What a terminal said, its first 16 KiB. @param {import('node:fs/promises').FileHandle} file */
async function head(file) {
  const buffer = Buffer.alloc(16_384)
  const { bytesRead } = await file.read(buffer, 0, buffer.length, 0)
  return buffer.subarray(0, bytesRead).toString('utf8')
}

/**
 * Starts `launch`, detached: the terminal outlives the app. Answers once
 * it ends, or once its wait is past, still running: then it has opened.
 * @param {Launch} launch
 * @returns {Promise<{ code: number | null, said: string }>}
 */
async function start(launch) {
  // A file, not a pipe: a terminal still writing to a pipe the app closed would die of it.
  const folder = await mkdtemp(path.join(os.tmpdir(), 'tranchant-terminal-'))
  const file = await open(path.join(folder, 'log'), 'wx+', 0o600)
  /** @type {{ code: number | null, said: string }} */
  const answer = await new Promise((resolve) => {
    /** @type {import('node:child_process').ChildProcess} */
    let child
    try {
      child = spawn(launch.program, launch.args, {
        // Not the project: Windows looks for a program in the folder it runs in first.
        cwd: os.homedir(),
        env: withoutKeys(process.env),
        detached: true,
        stdio: ['ignore', file.fd, file.fd],
        ...(launch.verbatim && { windowsVerbatimArguments: true }),
      })
    } catch (error) {
      resolve({ code: null, said: String(error) })
      return
    }
    const timer = setTimeout(
      () => {
        child.unref()
        resolve({ code: 0, said: '' })
      },
      launch.waits ? WAIT_MS : OPEN_MS,
    )
    child.on('error', (error) => {
      clearTimeout(timer)
      const missing = /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT'
      resolve({
        code: null,
        said: missing
          ? `${launch.program} is not installed, or not on the PATH`
          : String(error),
      })
    })
    child.on('exit', (code, signal) => {
      clearTimeout(timer)
      resolve({ code, said: signal ? `${launch.name} ended by ${signal}` : '' })
    })
  })
  // Read through the handle the terminal wrote to, from its start: the terminal moved its offset.
  const written = answer.code === 0 || answer.said ? '' : await head(file).catch(() => '')
  await file.close()
  // A terminal still running holds it on Windows: left in the temp folder.
  await rm(folder, { recursive: true, force: true }).catch(() => undefined)
  return { code: answer.code, said: answer.said || written.trim() }
}

/**
 * Opens a terminal that runs `claude` in `dir` on `prompt`, on none, or attached to a session: done,
 * in which terminal, or why not; either way the line, to paste by hand.
 * @param {string} dir
 * @param {Prompt} prompt
 * @param {string | null} [setting] The settings' `terminal`.
 * @returns {Promise<{ ok: true, terminal: string, line: string } | { ok: false, said: string, line: string }>}
 */
export async function openTerminal(dir, prompt, setting) {
  const picked = terminalFor(dir, prompt, { setting })
  const { line } = picked
  if ('none' in picked)
    return {
      ok: false,
      said: `No terminal found on this machine: ${picked.none}`,
      line,
    }
  const ran = await start(picked.launch)
  if (ran.code === 0) return { ok: true, terminal: picked.launch.name, line }
  const said = ran.said.split('\n')[0] || `exited ${ran.code}`
  return { ok: false, said: `the terminal did not open: ${said}`, line }
}
