// Opens a terminal running an interactive Claude Code session in a project:
// what the app does with a pick when no session runs it (`tranchant`). The
// user's own session, never `claude -p` nor the Agent SDK: an API key in its
// environment is removed, so it runs on the user's subscription.
// macOS for now (Terminal.app); TRANCHANT_TERMINAL names a program run
// instead (the tests'), given the folder, then the command line.
import { runWithInput } from './command.mjs'

/** What `-p` would bill instead of the subscription: never passed on. */
const KEYS = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN']

/** A word the shell reads as is, whatever it holds. @param {string} word */
const shellQuote = (word) => `'${word.replaceAll("'", `'\\''`)}'`

/**
 * The shell line that starts `claude` on `prompt` in `dir`: what the
 * terminal runs, and what the page offers to paste when none opens.
 * @param {string} dir
 * @param {string} prompt
 */
export function claudeLine(dir, prompt) {
  const unset = KEYS.map((key) => `-u ${key}`).join(' ')
  return `cd ${shellQuote(dir)} && env ${unset} claude ${shellQuote(prompt)}`
}

/** A string AppleScript reads as is. @param {string} text */
const appleQuote = (text) => `"${text.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`

/**
 * Opens a terminal that runs `claude` on `prompt` in `dir`: done, or why
 * not; either way the line, to paste in a terminal by hand.
 * @param {string} dir
 * @param {string} prompt
 * @returns {Promise<{ ok: true, line: string } | { ok: false, said: string, line: string }>}
 */
export async function openTerminal(dir, prompt) {
  const line = claudeLine(dir, prompt)
  const custom = process.env.TRANCHANT_TERMINAL
  /** @type {[string, string[]] | undefined} */
  const run = custom
    ? [custom, [dir, line]]
    : process.platform === 'darwin'
      ? [
          'osascript',
          [
            '-e',
            `tell application "Terminal" to do script ${appleQuote(line)}`,
            '-e',
            'tell application "Terminal" to activate',
          ],
        ]
      : undefined
  if (!run)
    return {
      ok: false,
      said: `Tranchant opens no terminal on ${process.platform} yet`,
      line,
    }
  const ran = await runWithInput(run[0], run[1], '', dir)
  if (ran.code === 0) return { ok: true, line }
  const said = (ran.stderr || ran.stdout).trim().split('\n')[0] || `exited ${ran.code}`
  return { ok: false, said: `the terminal did not open: ${said}`, line }
}
