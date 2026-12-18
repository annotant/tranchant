// The `tranchant` command: cli/tranchant.mjs, which runs the app it ships
// with and no other, and the npm package .github/scripts/pack.mjs stages
// around it. Opening, replacing and updating the app are in home.test.mjs.
import assert from 'node:assert/strict'
import { cp, mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { pack } from '../.github/scripts/pack.mjs'
import { run, tempDir } from './helpers.mjs'

const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, '')
const LAUNCHER = path.join(ROOT, 'cli', 'tranchant.mjs')
const PACKAGE = JSON.parse(await readFile(path.join(ROOT, 'cli', 'package.json'), 'utf8'))
const PLUGIN = JSON.parse(
  await readFile(path.join(ROOT, '.claude-plugin', 'plugin.json'), 'utf8'),
)

/** A Claude Code that installed these plugins, each `[id, folder]`. @param {any} t @param {[string, string][]} [plugins] */
async function claudeConfig(t, plugins = []) {
  const dir = await tempDir(t, 'tranchant-claude-')
  await mkdir(path.join(dir, 'plugins'))
  await writeFile(
    path.join(dir, 'plugins', 'installed_plugins.json'),
    JSON.stringify({
      version: 2,
      plugins: Object.fromEntries(
        plugins.map(([id, installPath], at) => [
          id,
          [{ scope: 'user', installPath, lastUpdated: `2026-01-0${at + 1}T00:00:00Z` }],
        ]),
      ),
    }),
  )
  return dir
}

/** A plugin folder at `version`, whose app.mjs says it ran. @param {any} t @param {string} version */
async function fakePlugin(t, version) {
  const plugin = await tempDir(t, 'tranchant-plugin-')
  await mkdir(path.join(plugin, 'skills', 'tranchant', 'scripts'), { recursive: true })
  await writeFile(
    path.join(plugin, 'skills', 'tranchant', 'scripts', 'app.mjs'),
    "console.log('the installed plugin ran')\n",
  )
  await mkdir(path.join(plugin, '.claude-plugin'))
  await writeFile(
    path.join(plugin, '.claude-plugin', 'plugin.json'),
    JSON.stringify({ name: 'tranchant', version }),
  )
  return plugin
}

test('the package is the app at the plugin version: the command and its plugin', () => {
  assert.equal(PACKAGE.version, PLUGIN.version)
  assert.equal(PACKAGE.private, undefined)
  assert.deepEqual(PACKAGE.bin, { tranchant: 'tranchant.mjs' })
  assert.deepEqual(PACKAGE.files, ['tranchant.mjs', 'plugin/'])
})

test('tranchant --help gives the usage and runs nothing', async (t) => {
  const env = { CLAUDE_CONFIG_DIR: await claudeConfig(t) }
  for (const flag of ['--help', '-h']) {
    const helped = await run(process.execPath, [LAUNCHER, flag], { env })
    assert.equal(helped.code, 0, helped.stderr)
    assert.match(helped.stdout, /^Usage: tranchant \[open\]/)
    assert.match(helped.stdout, /tranchant stop \[--project <dir>\]/)
    assert.match(helped.stdout, /tranchant update/)
    assert.match(helped.stdout, /tranchant --version \| --help/)
  }
  const unknown = await run(process.execPath, [LAUNCHER, 'install'], { env })
  assert.equal(unknown.code, 1)
  assert.match(unknown.stderr, /^tranchant: no command install\nUsage: /)
})

test('tranchant --version names its own version, and the plugin Claude Code installed as another thing', async (t) => {
  const bare = await run(process.execPath, [LAUNCHER, '--version'], {
    env: { CLAUDE_CONFIG_DIR: await claudeConfig(t) },
  })
  assert.equal(bare.code, 0, bare.stderr)
  const [first, where, plugin, ...rest] = bare.stdout.trim().split('\n')
  assert.equal(first, `tranchant ${PLUGIN.version}`)
  assert.ok(where?.endsWith(path.basename(ROOT)), where)
  assert.match(
    plugin ?? '',
    /^Claude Code has no Tranchant plugin installed: the app needs none/,
  )
  assert.deepEqual(rest, [])

  const older = await fakePlugin(t, '0.1.0')
  const behind = await run(process.execPath, [LAUNCHER, '-v'], {
    env: { CLAUDE_CONFIG_DIR: await claudeConfig(t, [['tranchant@tranchant', older]]) },
  })
  const lines = behind.stdout.trim().split('\n')
  // Its own version still: the plugin installed never decides which app runs.
  assert.equal(lines[0], `tranchant ${PLUGIN.version}`)
  assert.match(lines[2] ?? '', /tranchant@tranchant 0\.1\.0\. The app runs its own/)
  assert.equal(
    lines[3],
    '`claude plugin update tranchant@tranchant` brings it to this release.',
  )
  assert.doesNotMatch(behind.stdout, /installed plugin ran/)

  const newer = await fakePlugin(t, '999.0.0')
  const ahead = await run(process.execPath, [LAUNCHER, '--version'], {
    env: { CLAUDE_CONFIG_DIR: await claudeConfig(t, [['tranchant@tranchant', newer]]) },
  })
  assert.match(
    ahead.stdout,
    /^`tranchant update` brings the app to the latest release\.$/m,
  )
})

test('a command with no app beside it says so, and never runs what Claude Code installed', async (t) => {
  const plugin = await fakePlugin(t, PLUGIN.version)
  const alone = path.join(await tempDir(t), 'tranchant.mjs')
  await cp(LAUNCHER, alone)
  const ran = await run(process.execPath, [alone, 'stop'], {
    env: { CLAUDE_CONFIG_DIR: await claudeConfig(t, [['tranchant@tranchant', plugin]]) },
  })
  assert.equal(ran.code, 1)
  assert.doesNotMatch(ran.stdout, /installed plugin ran/)
  assert.match(ran.stderr, /^tranchant: its app is missing beside /)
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
  await cp(LAUNCHER, copy)
  const ran = await run(process.execPath, [copy], {
    env: { CLAUDE_CONFIG_DIR: await claudeConfig(t) },
  })
  assert.equal(ran.code, 1)
  assert.doesNotMatch(ran.stdout, /skills package ran/)
  assert.match(ran.stderr, /its app is missing/)
})

test('the staged package holds the command, the app, the plugin and the built page, and runs with no plugin installed', async (t) => {
  const out = path.join(await tempDir(t, 'tranchant-pack-'), 'package')
  assert.equal(pack(ROOT, out), PLUGIN.version)
  for (const file of [
    'package.json',
    'tranchant.mjs',
    'README.md',
    'LICENSE',
    'plugin/.claude-plugin/plugin.json',
    'plugin/hooks/hooks.json',
    'plugin/hooks/register.ts',
    'plugin/agents/worker.md',
    'plugin/agents/review/recipe.json',
    'plugin/skills/tranchant/SKILL.md',
    'plugin/skills/tranchant/scripts/app.mjs',
    'plugin/skills/tranchant/scripts/home.mjs',
    'plugin/skills/tranchant/scripts/server.mjs',
    'plugin/skills/tranchant/scripts/lib/hosts.mjs',
    'plugin/skills/tranchant/page/dist/page.js',
    'plugin/types/index.d.ts',
  ])
    assert.ok(existsSync(path.join(out, file)), file)
  // Neither the repository's tooling nor the page's sources.
  for (const file of ['plugin/test', 'plugin/skills/tranchant/page/src', 'plugin/cli'])
    assert.ok(!existsSync(path.join(out, file)), file)

  const asked = await run(process.execPath, [path.join(out, 'tranchant.mjs'), '-v'], {
    env: { CLAUDE_CONFIG_DIR: await claudeConfig(t) },
  })
  assert.equal(asked.code, 0, asked.stderr)
  assert.deepEqual(asked.stdout.trim().split('\n').slice(0, 2), [
    `tranchant ${PLUGIN.version}`,
    `  ${await realpath(path.join(out, 'plugin'))}`,
  ])
  assert.throws(() => pack(ROOT, out), /is not empty/)
})
