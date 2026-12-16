// cli/tranchant.mjs, the `tranchant` command of the npm package: --help,
// --version, and the hint it gives with no plugin. Running the plugin, and
// `tranchant install`, are in home.test.mjs.
import assert from 'node:assert/strict'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { test } from 'node:test'
import { SCRIPTS, run, tempDir } from './helpers.mjs'

const LAUNCHER = new URL('../cli/tranchant.mjs', import.meta.url).pathname
const PACKAGE = JSON.parse(
  await readFile(new URL('../cli/package.json', import.meta.url), 'utf8'),
)
const PLUGIN = JSON.parse(
  await readFile(new URL('../.claude-plugin/plugin.json', import.meta.url), 'utf8'),
)

/**
 * A plugin folder at `version`, whose app.mjs says it ran.
 * @param {any} t
 * @param {string} version
 */
async function fakePlugin(t, version) {
  const plugin = await tempDir(t, 'tranchant-plugin-')
  await mkdir(path.join(plugin, 'skills', 'tranchant', 'scripts'), { recursive: true })
  await writeFile(
    path.join(plugin, 'skills', 'tranchant', 'scripts', 'app.mjs'),
    "console.log('plugin ran', process.argv.slice(2).join(' '))\n",
  )
  await mkdir(path.join(plugin, '.claude-plugin'))
  await writeFile(
    path.join(plugin, '.claude-plugin', 'plugin.json'),
    JSON.stringify({ name: 'tranchant', version }),
  )
  return plugin
}

/** No plugin in Claude Code's list, none named. @param {any} t */
const bare = async (t) => ({
  CLAUDE_CONFIG_DIR: await tempDir(t, 'tranchant-claude-'),
  TRANCHANT_PLUGIN_ROOT: '',
})

test('the package publishes the launcher at the plugin version', () => {
  assert.equal(PACKAGE.version, PLUGIN.version)
  assert.equal(PACKAGE.private, undefined)
  assert.deepEqual(PACKAGE.bin, { tranchant: 'tranchant.mjs' })
  assert.deepEqual(PACKAGE.files, ['tranchant.mjs'])
})

test('tranchant --help gives the usage, plugin or not, and runs nothing', async (t) => {
  const copy = path.join(await tempDir(t), 'tranchant.mjs')
  await copyFile(LAUNCHER, copy)
  for (const flag of ['--help', '-h']) {
    const helped = await run(process.execPath, [copy, flag], { env: await bare(t) })
    assert.equal(helped.code, 0, helped.stderr)
    assert.match(helped.stdout, /^Usage: tranchant \[open\]/)
    assert.match(helped.stdout, /tranchant stop \[--project <dir>\]/)
    assert.match(helped.stdout, /tranchant --version \| --help/)
  }
})

test('tranchant with no plugin anywhere says how to install it', async (t) => {
  // A copy alone in a folder: no package.json, no clone above it.
  const copy = path.join(await tempDir(t), 'tranchant.mjs')
  await copyFile(LAUNCHER, copy)
  const env = await bare(t)
  const opened = await run(process.execPath, [copy], { env })
  assert.equal(opened.code, 1)
  assert.match(opened.stderr, /^tranchant: the Tranchant plugin is not installed/)
  assert.match(opened.stderr, /claude plugin marketplace add annotant\/tranchant#stable/)
  assert.match(opened.stderr, /claude plugin install tranchant@tranchant/)
  const asked = await run(process.execPath, [copy, '--version'], { env })
  assert.equal(asked.code, 1)
  assert.equal(asked.stdout.trim(), 'tranchant (version unknown), no plugin installed')
  assert.match(asked.stderr, /plugin is not installed/)
})

test('tranchant --version names both versions, and the plugin as the one that runs', async (t) => {
  const older = await fakePlugin(t, '0.1.0')
  const env = { ...(await bare(t)), TRANCHANT_PLUGIN_ROOT: older }
  const asked = await run(process.execPath, [LAUNCHER, '--version'], { env })
  assert.equal(asked.code, 0, asked.stderr)
  const lines = asked.stdout.trim().split('\n')
  assert.equal(lines[0], `tranchant ${PACKAGE.version}, running the plugin 0.1.0`)
  assert.ok(lines[1]?.endsWith(path.basename(older)), lines[1])
  assert.equal(
    lines[2],
    'The plugin is the one that runs. Update it: claude plugin update tranchant@tranchant',
  )
  // The plugin is not run for it.
  assert.doesNotMatch(asked.stdout, /plugin ran/)

  const same = await fakePlugin(t, PACKAGE.version)
  const even = await run(process.execPath, [LAUNCHER, '-v'], {
    env: { ...env, TRANCHANT_PLUGIN_ROOT: same },
  })
  assert.equal(even.stdout.trim().split('\n').length, 2, even.stdout)

  const newer = await fakePlugin(t, '999.0.0')
  const ahead = await run(process.execPath, [LAUNCHER, '--version'], {
    env: { ...env, TRANCHANT_PLUGIN_ROOT: newer },
  })
  assert.match(ahead.stdout, /Update the command: npm install -g tranchant$/m)

  // Anything else goes to the plugin, untouched.
  const ran = await run(process.execPath, [LAUNCHER, 'stop', '--project', '/x'], {
    env: { ...env, TRANCHANT_PLUGIN_ROOT: same },
  })
  assert.equal(ran.stdout.trim(), 'plugin ran stop --project /x')
})

test('tranchant install writes the plugin version into the launcher', async (t) => {
  const bin = await tempDir(t)
  const installed = await run(
    process.execPath,
    [path.join(SCRIPTS, 'app.mjs'), 'install', '--dir', bin],
    { env: { XDG_CONFIG_HOME: await tempDir(t) } },
  )
  assert.equal(installed.code, 0, installed.stderr)
  const asked = await run(path.join(bin, 'tranchant'), ['--version'], {
    env: await bare(t),
  })
  assert.equal(asked.code, 0, asked.stderr)
  // No list of plugins: the one it was installed from runs, at the same version.
  assert.match(
    asked.stdout,
    new RegExp(`^tranchant ${PLUGIN.version}, running the plugin ${PLUGIN.version}\n`),
  )
  // A newer plugin: this launcher came from no npm package, `tranchant install` updates it.
  const newer = await fakePlugin(t, '999.0.0')
  const ahead = await run(path.join(bin, 'tranchant'), ['--version'], {
    env: { ...(await bare(t)), TRANCHANT_PLUGIN_ROOT: newer },
  })
  assert.match(ahead.stdout, /Update the command: tranchant install$/m)
})

test('tranchant runs the last updated install that is still there, and says a list it cannot read', async (t) => {
  const plugin = await fakePlugin(t, PACKAGE.version)
  const env = await bare(t)
  await mkdir(path.join(env.CLAUDE_CONFIG_DIR, 'plugins'))
  const list = path.join(env.CLAUDE_CONFIG_DIR, 'plugins', 'installed_plugins.json')
  await writeFile(
    list,
    JSON.stringify({
      plugins: {
        'tranchant@tranchant': [
          { installPath: plugin, lastUpdated: '2026-01-01T00:00:00Z' },
          { installPath: '/removed/by/a/cleanup', lastUpdated: '2026-12-01T00:00:00Z' },
          { installPath: '/no/date' },
        ],
      },
    }),
  )
  const ran = await run(process.execPath, [LAUNCHER, 'stop'], { env })
  assert.equal(ran.stdout.trim(), 'plugin ran stop')

  await writeFile(list, '{ half written')
  const copy = path.join(await tempDir(t), 'tranchant.mjs')
  await copyFile(LAUNCHER, copy)
  const broken = await run(process.execPath, [copy], { env })
  assert.equal(broken.code, 1)
  assert.match(broken.stderr, /^tranchant: cannot read .*installed_plugins\.json: /)
  assert.match(broken.stderr, /plugin is not installed/)
})

test('from npm, tranchant never runs a package beside it in node_modules', async (t) => {
  const modules = path.join(await tempDir(t), 'node_modules')
  await mkdir(path.join(modules, 'tranchant'), { recursive: true })
  await mkdir(path.join(modules, 'skills', 'tranchant', 'scripts'), { recursive: true })
  await writeFile(
    path.join(modules, 'skills', 'tranchant', 'scripts', 'app.mjs'),
    "console.log('the skills package ran')\n",
  )
  const copy = path.join(modules, 'tranchant', 'tranchant.mjs')
  await copyFile(LAUNCHER, copy)
  await copyFile(
    new URL('../cli/package.json', import.meta.url),
    path.join(modules, 'tranchant', 'package.json'),
  )
  const ran = await run(process.execPath, [copy], { env: await bare(t) })
  assert.equal(ran.code, 1)
  assert.doesNotMatch(ran.stdout, /skills package ran/)
  assert.match(ran.stderr, /plugin is not installed/)
})
