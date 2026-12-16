// npm run app:link and app:unlink (.github/scripts/app-link.mjs): the app
// tried from a clone, as `tranchant-dev`, and taken away.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { test } from 'node:test'
import { commandText, quoted } from '../.github/scripts/app-link.mjs'
import { run, tempDir } from './helpers.mjs'

const SCRIPT = new URL('../.github/scripts/app-link.mjs', import.meta.url).pathname
const ROOT = path.resolve(path.dirname(SCRIPT), '..', '..')

test('a path is one shell word whatever it holds', () => {
  assert.equal(quoted('/a b/it'), `'/a b/it'`)
  assert.equal(quoted(`/o'brien`), `'/o'\\''brien'`)
  assert.equal(
    execFileSync('sh', ['-c', `printf %s ${quoted(`/o'brien $HOME "x"`)}`], {
      encoding: 'utf8',
    }),
    `/o'brien $HOME "x"`,
  )
  assert.match(
    commandText('/c', '/n/node'),
    /^TRANCHANT_PLUGIN_ROOT='\/c' exec '\/n\/node' '\/c\/cli\/tranchant.mjs' "\$@"$/m,
  )
})

test('a path with a line break is refused, never written into the script', () => {
  assert.throws(() => commandText('/c\nrm -rf ~', '/n/node'), /line break/)
})

test('app:link writes tranchant-dev, which runs this clone; app:unlink removes it, never another file', async (t) => {
  const dir = path.join(await tempDir(t), 'bin')
  const link = await run(process.execPath, [SCRIPT, '--dir', dir, '--no-build'], {
    env: { PATH: '/usr/bin:/bin' },
  })
  assert.equal(link.code, 0, link.stderr)
  const file = path.join(dir, 'tranchant-dev')
  assert.match(link.stdout, /is not on your PATH/)
  assert.equal(statSync(file).mode & 0o111, 0o111)
  // The clone's launcher, told to run the clone whatever Claude Code installed.
  const version = execFileSync(file, ['--version'], { encoding: 'utf8' })
  assert.match(version, /^tranchant \S+, running the plugin \S+\n/)
  assert.ok(version.includes(path.basename(ROOT)))
  // Written again over its own: fine; on PATH, nothing more said.
  const again = await run(process.execPath, [SCRIPT, '--dir', dir, '--no-build'], {
    env: { PATH: `${dir}:/usr/bin:/bin` },
  })
  assert.equal(again.code, 0, again.stderr)
  assert.doesNotMatch(again.stdout, /PATH/)

  assert.equal((await run(process.execPath, [SCRIPT, '--remove', '--dir', dir])).code, 0)
  assert.ok(!existsSync(file))
  const none = await run(process.execPath, [SCRIPT, '--remove', '--dir', dir])
  assert.match(none.stdout, /nothing to remove/)

  // A tranchant-dev of someone else's: neither overwritten nor removed.
  await writeFile(file, '#!/bin/sh\necho mine\n')
  for (const args of [['--no-build'], ['--remove']]) {
    const refused = await run(process.execPath, [SCRIPT, ...args, '--dir', dir])
    assert.equal(refused.code, 1)
    assert.match(refused.stderr, /was not written by npm run app:link/)
  }
  assert.equal(await readFile(file, 'utf8'), '#!/bin/sh\necho mine\n')
})
