// lib/terminal.mjs: the terminal the app opens Claude Code in, on each
// platform and from the settings' `terminal`, and how it is started.
import assert from 'node:assert/strict'
import { chmod, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { test } from 'node:test'
import { validateSettings } from '../skills/tranchant/scripts/lib/settings.mjs'
import {
  claudeLine,
  findProgram,
  openTerminal,
  terminalFor,
} from '../skills/tranchant/scripts/lib/terminal.mjs'
import { tempDir } from './helpers.mjs'

const DIR = '/home/me/dev/web'
/** Windows' own programs, by absolute path: never one planted in the project. */
const WIN = { SystemRoot: 'C:\\Windows' }
const CMD = 'C:\\Windows\\System32\\cmd.exe'
const PWSH = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
const PROMPT = '/tranchant review https://github.com/shop/web/pull/7'
const LINE = claudeLine(DIR, PROMPT, 'linux')

/** A `find` that knows `names` alone, each in /usr/bin. @param {string[]} names */
const only = (names) => (/** @type {string} */ name) =>
  names.includes(name) ? `/usr/bin/${name}` : undefined

/** What `sh -c` runs: the line, kept on screen when claude fails. */
const shown = (/** @type {string[]} */ args) => args.at(-1) ?? ''

/** The PowerShell line an `-EncodedCommand` carries. @param {string[]} args */
const decoded = (args) => Buffer.from(args.at(-1) ?? '', 'base64').toString('utf16le')

/** The Linux terminal of `found`, the programs on the PATH. @param {string[]} found */
const linux = (found, env = {}) =>
  terminalFor(DIR, PROMPT, { platform: 'linux', env, find: only(found) })

test('on Linux, $TERMINAL first, then x-terminal-emulator, gnome-terminal, konsole and kitty, the first found', () => {
  const fromEnv = linux(['alacritty', 'gnome-terminal'], { TERMINAL: 'alacritty' })
  assert.ok('launch' in fromEnv)
  assert.deepEqual(
    { name: fromEnv.launch.name, program: fromEnv.launch.program },
    { name: 'alacritty', program: '/usr/bin/alacritty' },
  )
  // One xterm-like: `-e`, the line in `sh -c`, kept open when claude fails.
  assert.deepEqual(fromEnv.launch.args.slice(0, 3), ['-e', 'sh', '-c'])
  assert.ok(shown(fromEnv.launch.args).startsWith(`${LINE} || {`))
  assert.match(shown(fromEnv.launch.args), /read -r _/)

  const gnome = linux(['konsole', 'gnome-terminal'], { TERMINAL: 'nowhere' })
  assert.ok('launch' in gnome)
  assert.equal(gnome.launch.name, 'gnome-terminal')
  assert.deepEqual(gnome.launch.args.slice(0, 3), ['--', 'sh', '-c'])

  const konsole = linux(['kitty', 'konsole'])
  assert.ok('launch' in konsole)
  assert.equal(konsole.launch.name, 'konsole')
  assert.deepEqual(konsole.launch.args.slice(0, 3), ['-e', 'sh', '-c'])

  const kitty = linux(['kitty'])
  assert.ok('launch' in kitty)
  assert.deepEqual(kitty.launch.args.slice(0, 2), ['sh', '-c'])

  const debian = linux(['x-terminal-emulator', 'gnome-terminal'])
  assert.ok('launch' in debian)
  assert.equal(debian.launch.name, 'x-terminal-emulator')
})

test('on Linux with none found, what was looked for, and the line to paste', () => {
  assert.deepEqual(
    terminalFor(DIR, PROMPT, { platform: 'linux', env: {}, find: only([]) }),
    {
      line: LINE,
      none: '$TERMINAL is not set, and none of x-terminal-emulator, gnome-terminal, konsole or kitty is installed',
    },
  )
  const named = terminalFor(DIR, PROMPT, {
    platform: 'linux',
    env: { TERMINAL: 'foot' },
    find: only([]),
  })
  assert.ok('none' in named)
  assert.match(named.none, /^\$TERMINAL \(foot\) is not found, and none of/)
})

test('on Windows, Windows Terminal running PowerShell on the line, else a console window', () => {
  const line = claudeLine('C:\\Users\\me\\it’s here', PROMPT, 'win32')
  assert.equal(
    line,
    "Set-Location -LiteralPath 'C:\\Users\\me\\it’’s here'; Remove-Item Env:ANTHROPIC_API_KEY, Env:ANTHROPIC_AUTH_TOKEN -ErrorAction SilentlyContinue; claude '/tranchant review https://github.com/shop/web/pull/7'",
  )
  assert.match(claudeLine("C:\\o'brien", PROMPT, 'win32'), /'C:\\o''brien'/)
  // PowerShell closes a string on a curly quote too: each doubled.
  assert.match(claudeLine('C:\\it’s', PROMPT, 'win32'), /'C:\\it’’s'/)
  const wt = terminalFor('C:\\dev\\web', PROMPT, {
    platform: 'win32',
    env: WIN,
    find: (name) => (name === 'wt' ? 'C:\\Apps\\wt.exe' : undefined),
  })
  assert.ok('launch' in wt)
  assert.equal(wt.launch.name, 'Windows Terminal')
  assert.equal(wt.launch.program, 'C:\\Apps\\wt.exe')
  assert.deepEqual(wt.launch.args.slice(0, 3), [PWSH, '-NoExit', '-EncodedCommand'])
  assert.equal(decoded(wt.launch.args), wt.line)

  const plain = terminalFor('C:\\dev\\web', PROMPT, {
    platform: 'win32',
    env: WIN,
    find: only([]),
  })
  assert.ok('launch' in plain)
  assert.equal(plain.launch.program, CMD)
  assert.deepEqual(plain.launch.args.slice(0, 6), [
    '/d',
    '/c',
    'start',
    '""',
    PWSH,
    '-NoExit',
  ])

  // Another program named: `-e`, as xterm takes it.
  const named = terminalFor('C:\\dev\\web', PROMPT, {
    platform: 'win32',
    env: WIN,
    setting: 'alacritty',
    find: (name) => (name === 'alacritty' ? 'C:\\Apps\\alacritty.exe' : undefined),
  })
  assert.ok('launch' in named)
  assert.deepEqual(named.launch.args.slice(0, 2), ['-e', PWSH])
  assert.equal(decoded(plain.launch.args), plain.line)
})

test('on macOS, Terminal by osascript, whatever $TERMINAL says', () => {
  const mac = terminalFor(DIR, PROMPT, {
    platform: 'darwin',
    env: { TERMINAL: 'kitty' },
    find: only(['kitty']),
  })
  assert.ok('launch' in mac)
  assert.equal(mac.launch.name, 'Terminal')
  assert.equal(mac.launch.program, 'osascript')
  assert.match(mac.launch.args[1] ?? '', /^tell application "Terminal" to do script "cd /)
  for (const setting of ['Terminal', 'Terminal.app']) {
    const named = terminalFor(DIR, PROMPT, {
      platform: 'darwin',
      env: {},
      setting,
      find: only([]),
    })
    assert.ok('launch' in named, setting)
    assert.equal(named.launch.program, 'osascript')
  }
})

test('xfce4-terminal, terminator and mate-terminal take the session after -x', () => {
  const xfce = linux(['xfce4-terminal'], { TERMINAL: 'xfce4-terminal' })
  assert.ok('launch' in xfce)
  assert.deepEqual(xfce.launch.args.slice(0, 3), ['-x', 'sh', '-c'])
})

test("the settings' terminal wins: a program by its name, or a command given {dir} and {command}", () => {
  const program = terminalFor(DIR, PROMPT, {
    platform: 'linux',
    env: { TERMINAL: 'konsole' },
    setting: 'kitty',
    find: only(['kitty', 'konsole']),
  })
  assert.ok('launch' in program)
  assert.equal(program.launch.name, 'kitty')

  const missing = terminalFor(DIR, PROMPT, {
    platform: 'linux',
    env: {},
    setting: 'wezterm',
    find: only(['kitty']),
  })
  assert.ok('none' in missing)
  assert.equal(
    missing.none,
    "wezterm, the settings' terminal, is not a program on the PATH: name it with its command, holding {command}",
  )

  const command = terminalFor("/home/me/it's", PROMPT, {
    platform: 'darwin',
    env: {},
    setting: 'open -na Ghostty --args --working-directory={dir} -e {command}',
    find: only([]),
  })
  assert.ok('launch' in command)
  assert.equal(command.launch.name, 'open')
  assert.equal(command.launch.program, 'sh')
  const [flag, filled] = command.launch.args
  assert.equal(flag, '-c')
  assert.ok(
    filled?.startsWith(
      `open -na Ghostty --args --working-directory='/home/me/it'\\''s' -e sh -c '`,
    ),
    filled,
  )

  const windows = terminalFor('C:\\dev\\web', PROMPT, {
    platform: 'win32',
    env: WIN,
    setting: 'alacritty --working-directory {dir} -e {command}',
    find: only([]),
  })
  assert.ok('launch' in windows)
  assert.equal(windows.launch.program, CMD)
  assert.equal(windows.launch.verbatim, true)
  assert.ok(
    (windows.launch.args.at(-1) ?? '').startsWith(
      `"alacritty --working-directory "C:\\dev\\web" -e "${PWSH}" -NoExit -EncodedCommand `,
    ),
  )
})

test("the settings' terminal: a program, or a one-line command holding {command}", () => {
  assert.deepEqual(validateSettings({ terminal: ' kitty ' }), { terminal: 'kitty' })
  assert.deepEqual(validateSettings({ terminal: '/opt/bin/foot' }), {
    terminal: '/opt/bin/foot',
  })
  assert.deepEqual(validateSettings({ terminal: 'kitty --directory {dir} {command}' }), {
    terminal: 'kitty --directory {dir} {command}',
  })
  const reason =
    'terminal: a terminal program, or a one-line command with {command} (and {dir})'
  for (const terminal of [
    'kitty --single-instance',
    '',
    'a {command}\nrm -rf ~',
    3,
    '{dir}',
  ])
    assert.throws(
      () => validateSettings({ terminal }),
      (error) => error instanceof Error && error.message === reason,
      JSON.stringify(terminal),
    )
})

test('findProgram finds a program on the PATH as the shell would, an executable alone', async (t) => {
  const dir = await tempDir(t)
  await writeFile(path.join(dir, 'kitty'), '#!/bin/sh\n')
  await chmod(path.join(dir, 'kitty'), 0o755)
  await writeFile(path.join(dir, 'konsole'), 'not executable')
  const env = { PATH: `/nowhere:${dir}` }
  assert.equal(findProgram('kitty', env, 'linux'), path.join(dir, 'kitty'))
  assert.equal(findProgram('konsole', env, 'linux'), undefined)
  assert.equal(findProgram(path.join(dir, 'kitty'), {}, 'linux'), path.join(dir, 'kitty'))
  assert.equal(findProgram('kitty', {}, 'linux'), undefined)
  // A folder is executable too, and no program.
  assert.equal(findProgram(dir, {}, 'linux'), undefined)
  // Windows: `.exe` added, `Path` read, `;` between folders; a `.cmd` never, Node runs none without a shell.
  await writeFile(path.join(dir, 'wt.exe'), '')
  await writeFile(path.join(dir, 'tabby.cmd'), '')
  const windows = { Path: `C:\\nowhere;${dir}` }
  assert.equal(findProgram('wt', windows, 'win32'), path.join(dir, 'wt.exe'))
  assert.equal(findProgram('tabby', windows, 'win32'), undefined)
})

test(
  'a terminal that fails at once is said with its words; one still running has opened, without the API keys',
  {
    skip: process.platform === 'win32',
  },
  async (t) => {
    const dir = await tempDir(t)
    const failed = await openTerminal(
      dir,
      PROMPT,
      `echo 'no display' >&2; exit 3 # {command}`,
    )
    assert.deepEqual(failed, {
      ok: false,
      said: 'the terminal did not open: no display',
      line: claudeLine(dir, PROMPT),
    })
    const saved = process.env.ANTHROPIC_API_KEY
    process.env.ANTHROPIC_API_KEY = 'sk-not-billed'
    t.after(() => {
      if (saved === undefined) delete process.env.ANTHROPIC_API_KEY
      else process.env.ANTHROPIC_API_KEY = saved
    })
    const envFile = path.join(dir, 'env.txt')
    // Still running past the wait: opened, and left to run.
    const opened = await openTerminal(
      dir,
      PROMPT,
      `env > ${envFile}; sleep 3 # {command}`,
    )
    assert.deepEqual(opened, { ok: true, terminal: 'env', line: claudeLine(dir, PROMPT) })
    const env = await readFile(envFile, 'utf8')
    assert.match(env, /^PATH=/m)
    assert.doesNotMatch(env, /^ANTHROPIC_API_KEY=/m)
  },
)
