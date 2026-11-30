#!/usr/bin/env node
// record.mjs <scenario.mjs> [--review <review.json>] [--playground <flag>]
//   [--verify] [--out <file.mp4>] [--size <width>x<height>]
// Serves the page on a review as the hooks do (open.mjs, then server.mjs,
// in a throwaway state and settings folder), plays the scenario in Chromium
// with Playwright's recorder, a drawn cursor and captions, and writes the
// video to screencasts/ (git-ignored). The review is the playground's
// (test/fixtures/playground.mjs, built when missing; `--playground --theirs`
// or `--front-end` for its other ones) unless `--review` names a file.
// Prints `RECORDED <file>`; anything else is said on stderr, exit 1.
//
// The scenario's default export gets `{ page, sc, review, root }`: `review`
// is `{ dir, url }`, the review's folder the server watches (a file written
// there shows on the page as the hooks' would) and the page's address.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..')
const SCRIPTS = path.join(ROOT, 'skills/tranchant/scripts')
const OUT_DIR = path.join(ROOT, 'screencasts')

/** @param {string} why @returns {never} */
function fail(why) {
  console.error(`record.mjs: ${why}`)
  process.exit(1)
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    review: { type: 'string' },
    playground: { type: 'string' },
    verify: { type: 'boolean' },
    out: { type: 'string' },
    size: { type: 'string', default: '1440x900' },
  },
})
const scenario = positionals[0]
if (!scenario)
  fail('usage: record.mjs <scenario.mjs> [--review <review.json>] [--out <file.mp4>]')
const size = /^(\d{3,4})x(\d{3,4})$/.exec(values.size ?? '')
if (!size) fail(`--size ${values.size} is not <width>x<height>`)
const viewport = { width: Number(size[1]), height: Number(size[2]) }
if (!existsSync(path.join(ROOT, 'skills/tranchant/page/dist/page.js')))
  fail('the page is not built: run `npm run build` first')

/** The playground's review file, built when missing. */
function playgroundReview() {
  const flag = values.playground ? [values.playground] : []
  const said = execFileSync(
    process.execPath,
    [path.join(ROOT, 'test/fixtures/playground.mjs'), ...flag, '--fresh'],
    { encoding: 'utf8' },
  )
  const file = /^REVIEW_FILE (.+)$/m.exec(said)?.[1]
  return file ?? fail(`playground.mjs printed no review file:\n${said}`)
}

const reviewFile = values.review ? path.resolve(values.review) : playgroundReview()
const scratch = mkdtempSync(path.join(os.tmpdir(), 'tranchant-screencast-'))
const env = {
  ...process.env,
  TRANCHANT_STATE_DIR: path.join(scratch, 'state'),
  XDG_CONFIG_HOME: path.join(scratch, 'config'),
  TRANCHANT_HOOKS: '1',
}
const opened = execFileSync(
  process.execPath,
  [path.join(SCRIPTS, 'open.mjs'), reviewFile, ...(values.verify ? ['--verify'] : [])],
  { encoding: 'utf8', env },
)
const dir =
  /^REVIEW (.+)$/m.exec(opened)?.[1] ?? fail(`open.mjs refused: ${opened.trim()}`)

const server = spawn(
  process.execPath,
  [path.join(SCRIPTS, 'server.mjs'), '--review', dir],
  {
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
  },
)
/** @type {string} */
const url = await new Promise((resolve, reject) => {
  let said = ''
  server.stdout.on('data', (chunk) => {
    said += chunk
    const ready = /^READY (\S+)/m.exec(said)?.[1]
    if (ready) resolve(ready)
    else if (/^[A-Z_]+ /m.test(said)) reject(new Error(said.trim()))
  })
  server.on('exit', (code) =>
    reject(new Error(`server.mjs exited ${code}: ${said.trim()}`)),
  )
})

// Drawn into the page: Playwright's recorder shows no cursor, and a click would teleport.
const OVERLAY = `(() => {
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647'
  const root = host.attachShadow({ mode: 'open' })
  root.innerHTML = \`<style>
    .cursor{position:fixed;width:22px;height:22px;transform:translate(-3px,-2px);transition:none}
    .ripple{position:fixed;width:36px;height:36px;margin:-18px 0 0 -18px;border-radius:50%;
      border:3px solid rgba(255,140,0,.9);animation:r .5s ease-out forwards}
    @keyframes r{from{transform:scale(.3);opacity:1}to{transform:scale(1.4);opacity:0}}
    .caption{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);max-width:80%;
      padding:10px 18px;border-radius:10px;background:rgba(20,20,24,.86);color:#fff;
      font:500 17px/1.4 system-ui,sans-serif;text-align:center;opacity:0;transition:opacity .25s}
    .caption.on{opacity:1}
  </style>
  <svg class="cursor" viewBox="0 0 22 22"><path d="M2 1 L2 18 L7 13 L10.5 20.5 L13.5 19 L10 12 L17 12 Z"
    fill="#111" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>
  <div class="caption"></div>\`
  const cursor = root.querySelector('.cursor')
  const caption = root.querySelector('.caption')
  cursor.style.left = innerWidth / 2 + 'px'
  cursor.style.top = innerHeight / 2 + 'px'
  addEventListener('mousemove', (e) => {
    cursor.style.left = e.clientX + 'px'
    cursor.style.top = e.clientY + 'px'
  }, true)
  addEventListener('mousedown', (e) => {
    const ring = document.createElement('div')
    ring.className = 'ripple'
    ring.style.left = e.clientX + 'px'
    ring.style.top = e.clientY + 'px'
    root.appendChild(ring)
    setTimeout(() => ring.remove(), 600)
  }, true)
  addEventListener('screencast-caption', (e) => {
    caption.textContent = e.detail ?? ''
    caption.classList.toggle('on', !!e.detail)
  })
  const mount = () => document.body ? document.body.appendChild(host) : requestAnimationFrame(mount)
  mount()
})()`

const browser = await chromium.launch()
const context = await browser.newContext({
  viewport,
  deviceScaleFactor: 1,
  recordVideo: { dir: scratch, size: viewport },
})
await context.addInitScript(OVERLAY)
const page = await context.newPage()
const recordingSince = Date.now()
await page.goto(url)
await page.waitForLoadState('networkidle')
// The opening seconds are the page loading: cut, the video opens on the page ready.
const startAt = (Date.now() - recordingSince) / 1000

let mouse = { x: viewport.width / 2, y: viewport.height / 2 }
/** @param {import('playwright').Locator} locator */
async function moveTo(locator) {
  await locator.scrollIntoViewIfNeeded()
  const box = await locator.boundingBox()
  if (!box) throw new Error('an element the scenario points at is not visible')
  const to = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  const steps = Math.max(12, Math.round(Math.hypot(to.x - mouse.x, to.y - mouse.y) / 18))
  await page.mouse.move(to.x, to.y, { steps })
  mouse = to
}
const sc = {
  /** @param {import('playwright').Locator} locator */
  async click(locator) {
    await moveTo(locator)
    await page.waitForTimeout(250)
    await page.mouse.down()
    await page.mouse.up()
    await page.waitForTimeout(500)
  },
  /** @param {import('playwright').Locator} locator */
  async hover(locator) {
    await moveTo(locator)
    await page.waitForTimeout(400)
  },
  /** @param {import('playwright').Locator} locator @param {string} text */
  async type(locator, text) {
    await sc.click(locator)
    await page.keyboard.type(text, { delay: 55 })
    await page.waitForTimeout(400)
  },
  /** A caption under the page; none clears it. @param {string} [text] */
  async caption(text) {
    await page.evaluate(
      (said) => dispatchEvent(new CustomEvent('screencast-caption', { detail: said })),
      text,
    )
    await page.waitForTimeout(text ? 300 : 200)
  },
  /** @param {number} ms */
  pause: (ms) => page.waitForTimeout(ms),
}

const name = path.basename(scenario).replace(/(\.scenario)?\.m?js$/, '')
const out = path.resolve(values.out ?? path.join(OUT_DIR, `${name}.mp4`))
let failed
try {
  const { default: play } = await import(pathToFileURL(path.resolve(scenario)).href)
  await play({ page, sc, review: { dir, url }, root: ROOT })
  await page.waitForTimeout(800)
} catch (error) {
  failed = error
}
const video = page.video()
await context.close()
await browser.close()
server.kill()
const raw = video ? await video.path() : undefined
if (failed || !raw) {
  rmSync(scratch, { recursive: true, force: true })
  fail(
    `the scenario failed: ${failed instanceof Error ? failed.message : String(failed)}`,
  )
}
mkdirSync(path.dirname(out), { recursive: true })
// H.264 in MP4: what every browser plays inline in a pull request.
execFileSync('ffmpeg', [
  '-loglevel',
  'error',
  '-y',
  '-ss',
  startAt.toFixed(2),
  '-i',
  raw,
  '-c:v',
  'libx264',
  '-pix_fmt',
  'yuv420p',
  '-crf',
  '23',
  '-movflags',
  '+faststart',
  out,
])
rmSync(scratch, { recursive: true, force: true })
const bytes = readFileSync(out).length
console.log(`RECORDED ${out}`)
console.error(`${(bytes / 1048576).toFixed(1)} MiB`)
