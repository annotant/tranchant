#!/usr/bin/env node
// hook.mjs <pre|post|stop|note|ended|live> --finding <id> --review <dir> --project <root> [--lock-root <dir>] [--agent <id>] [--usage <json>]
// hook.mjs <pre|post|note|live> --reviewer <name> --review <dir> --project <root> [--agent <id>]
// hook.mjs answer --reviewer px-<n> --review <dir> --project <root> --agent <id>
// hook.mjs stage --reviewer pr-process --review <dir> --project <root> --stage <name> --at <start|end>
// hook.mjs ledger --reviewer <name> --review <dir> --project <root>
// hook.mjs pre --cleaner <name> --write <file> [--write <file>]
// The hooks of one finding's agent: Claude Code runs them around each of its
// tools with the event as JSON on stdin. Claude Code runs no plugin mod hook
// for an agent a plugin starts, so the plugin's hooks module registers each
// finding's agent with these, the finding, the review and the project
// written in.
//
// pre: refuses AskUserQuestion and Bash commands that write files, locks the
//      file an edit writes (another finding's agent may hold it), and records
//      the step for the page.
// post: records the step done or failed; after done.mjs or ask.mjs, ends the
//      run: the agent's locks are released.
// stop: the agent stopped; it holds nothing.
// note: the hooks module's steps (what the agent says), as JSON lines on stdin.
// ended: the hooks module, once the agent's turn ended: a finding it left
//      working, neither done nor asked about, fails, so the reviewer can
//      send it again, and a change asked in its discussion gets its result
//      there. Prints `AGENT_ENDED <id>` when it failed. Then `--usage`, what
//      the agent spent, goes on the run it claimed, else in usage.json's
//      `unclaimed`; read last, so a bad value never keeps the finding working.
// live: the hooks module, while the agent works: its figure so far (stdin,
//      JSON) in usage.json's `live`.
// answer: the hooks module, once a child of a process review's runner ended
//      its turn: its answer (stdin), the report it handed back, into
//      process/<agent id>.md, which wait.mjs gives the runner.
// stage: the hooks module, once the runner said a stage started or ended:
//      its figure then (stdin, JSON) on the stage's run in
//      process/stages.json (lib/process.mjs's markStage).
// ledger: the hooks module, at a review agent's end: its turns (stdin, JSON
//      lines) appended to ledger.jsonl (lib/ledger.mjs).
//
// `--reviewer`: a review agent's (the summary agent, `sm-summary`, a lens's
// reviewer, `rv-<lens>`, a finding's verifier, `vf-<id>`, or the agent
// discussing a finding with the reviewer, `ds-<id>`, the runner of a
// process review, `pr-process`, or an agent it started, `px-<n>`): it has no
// writing tool and takes no lock; its steps go to reviewers/<name>.jsonl. pre
// allows only reading commands and its own review scripts in Bash
// (reviewerRefusal). A runner's children are not Tranchant's types: the
// hooks module runs pre and post around their tools itself.
//
// `--cleaner`: a lens's cleaning agent's (its name, `cl-…`): it writes the
// files it was given and nothing else, and runs reading commands only
// (cleanerRefusal). Unlike the others, its hook fails closed: on any error,
// the tool is refused.
//
// `--lock-root`: the git repository the project is in, which the hooks module
// found; the locks are tabled per repository. A hook but the cleaner's never
// fails the agent: on any error, it lets the tool run.
import { realpathSync } from 'node:fs'
import { appendFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { syncChange } from './lib/discussion.mjs'
import { withFileLock } from './lib/filelock.mjs'
import { currentRun, parseDecisions, readUsage, statusOf } from './lib/format.mjs'
import { STATE_ROOT, lockRoot as repositoryOf, locksDir } from './lib/project.mjs'
import { SETTINGS_FILE, loadSettings } from './lib/settings.mjs'
import { createStore, historyPath, progressPath, reviewAgentPath } from './lib/store.mjs'
import { appendLedger } from './lib/ledger.mjs'
import { CHILD_NAME, RUNNER_NAME, markStage, writeAnswer } from './lib/process.mjs'
import { addUnclaimed, dropLive, setLive } from './lib/usage.mjs'

/** @typedef {import('./lib/format.mjs').Entry} Entry */
/** @typedef {import('./lib/format.mjs').Step} Step */
/**
 * `review`: the folder of the owner's review. One table serves the whole
 * repository, which may hold several reviews.
 * @typedef {{ owner: string, review?: string, at: number }} Lock
 */
/**
 * What Claude Code sends a PreToolUse, PostToolUse or PostToolUseFailure hook.
 * @typedef {object} HookInput
 * @property {string} [hook_event_name]
 * @property {string} [tool_name]
 * @property {Record<string, unknown>} [tool_input]
 * @property {string} [tool_use_id]
 * @property {string} [error]
 * @property {string} [agent_id]
 * @property {unknown} [tool_response] What the tool answered, as Claude Code sends it.
 * @property {number} [tool_result_size] The hooks module's, for a runner's child: the result's size, as the model reads it.
 */

// A hook's time is bounded: past this, the edit is refused and retried.
const LOCK_WAIT_MS = Number(process.env.TRANCHANT_LOCK_WAIT_MS) || 6_000
const LOCK_POLL_MS = 200
const STALE_MS = 20 * 60 * 1000

const BUILD = /\b(?:pnpm|npm|yarn|bun)\s+(?:run\s+)?build\b|\b(?:next|vite)\s+build\b/
const WORD = String.raw`[^\s;&|()<>]+`
// The agent's scripts, called by any path.
const CLAIM = new RegExp(String.raw`\bclaim\.mjs\s+(${WORD})`)
const ENDS = new RegExp(String.raw`\b(?:done|ask)\.mjs\s+(${WORD})`)
// What a review agent may run: it reads untrusted code, so its Bash is an
// allowlist of reading commands and its own review scripts, not a denylist.
const READERS = new Set([
  'git',
  'cat',
  'head',
  'tail',
  'wc',
  'ls',
  'grep',
  'nl',
  'sort',
  'uniq',
  'cut',
  'jq',
  'echo',
  'pwd',
  'diff',
  'cd',
  'sed',
])
const GIT_READS = new Set([
  'diff',
  'show',
  'log',
  'rev-parse',
  'ls-files',
  'ls-tree',
  'blame',
  'cat-file',
  'grep',
  'status',
  'merge-base',
  'rev-list',
  'branch',
])
// git options that write a file or run a program; git takes any unambiguous
// prefix of a long one (`--open=sh` is `--open-files-in-pager`), and `-O`
// within a cluster of short ones.
const GIT_RISKY = ['--output', '--open-files-in-pager', '--ext-diff']

/** @param {string} arg */
function riskyGitOption(arg) {
  if (/^-[^-]*O/.test(arg)) return true
  const name = arg.split('=')[0] ?? ''
  return (
    name.startsWith('--') &&
    name.length > 2 &&
    GIT_RISKY.some((one) => one.startsWith(name))
  )
}
// `git branch`'s options that only list; those that take the next word as their
// value, always or unless it starts with a dash; those that take one after `=`.
const BRANCH_FLAGS = new Set([
  '--all',
  '--remotes',
  '--verbose',
  '--show-current',
  '--list',
  '--ignore-case',
  '--quiet',
  '--color',
  '--no-color',
  '--column',
  '--no-column',
  '--no-abbrev',
  '--omit-empty',
])
const BRANCH_SHORT = /^-[arvliq]+$/
const BRANCH_REQUIRED = new Set(['--points-at', '--sort', '--format'])
const BRANCH_OPTIONAL = new Set([
  '--contains',
  '--no-contains',
  '--merged',
  '--no-merged',
])
const BRANCH_VALUED = new Set([
  ...BRANCH_REQUIRED,
  ...BRANCH_OPTIONAL,
  '--color',
  '--column',
  '--abbrev',
])
const SED_PRINT = /^(?:\d+|\$)(?:,(?:\d+|\$))?p(?:;(?:\d+|\$)(?:,(?:\d+|\$))?p)*$/
// An assignment's name: upper case, as the shell's own lower-case specials (zsh's
// path, argv, status, _) are not; and a value of these characters alone, which
// no quoting, expansion, glob, brace, tilde or array syntax can be.
const ASSIGNED_NAME = /^[A-Z][A-Z0-9_]*$/
const LITERAL_VALUE = /^[\w@%+,./:=-]+$/
// Upper-case names the shell reads, sets itself or recomputes on each read
// (RANDOM), or a program reads once exported: their $NAME would not be the value given.
const SHELL_NAMES = new Set([
  'IFS',
  'PATH',
  'CDPATH',
  'FPATH',
  'MANPATH',
  'MODULE_PATH',
  'HOME',
  'ENV',
  'SHELL',
  'SHELLOPTS',
  'GLOBIGNORE',
  'NULLCMD',
  'READNULLCMD',
  'POSIXLY_CORRECT',
  'PWD',
  'OLDPWD',
  'TMPDIR',
  'TMPPREFIX',
  'ZDOTDIR',
  'LANG',
  'TERM',
  'PAGER',
  'EDITOR',
  'VISUAL',
  'LESSOPEN',
  'LESSCLOSE',
  'PERL5OPT',
  'RANDOM',
  'SRANDOM',
  'SECONDS',
  'EPOCHSECONDS',
  'EPOCHREALTIME',
  'LINENO',
  'PPID',
  'UID',
  'EUID',
  'GID',
  'EGID',
  'GROUPS',
  'USERNAME',
  'LOGNAME',
  'HOST',
  'HOSTNAME',
  'HOSTTYPE',
  'OSTYPE',
  'MACHTYPE',
  'VENDOR',
  'CPUTYPE',
  'OPTIND',
  'OPTARG',
  'OPTERR',
  'REPLY',
  'PIPESTATUS',
  'ERRNO',
  'MATCH',
  'MBEGIN',
  'MEND',
  'COLUMNS',
  'LINES',
  'SHLVL',
  'ARGV0',
  'STTY',
  'TTY',
  'TTYIDLE',
  'MAIL',
  'MAILPATH',
  'MAILCHECK',
  'KEYTIMEOUT',
  'KEYBOARD_HACK',
  'LISTMAX',
  'TIMEFMT',
  'TMOUT',
  'WATCH',
  'WATCHFMT',
  'LOGCHECK',
  'WORDCHARS',
  'FUNCNEST',
  'DIRSTACKSIZE',
  'REPORTTIME',
  'REPORTMEMORY',
  'POSTEDIT',
  'SPROMPT',
  'RPROMPT',
  'RPS1',
  'RPS2',
  'BAUD',
  'TRY_BLOCK_ERROR',
  'TRY_BLOCK_INTERRUPT',
  'CORRECT_IGNORE',
  'CORRECT_IGNORE_FILE',
  'SAVEHIST',
])
const SHELL_PREFIX =
  /^(?:GIT_|LD_|DYLD_|LC_|BASH|ZSH|HIST|PS\d|PROMPT|NODE_|NPM_|JQ_|GREP_|SED_|XDG_)/
const REVIEW_SCRIPT = /^(add|verify|remove|reply|summarize|stage|report|wait|brief)\.mjs$/
/** This folder, its real path: a review agent's `node` runs one of its scripts, by path, and nothing else. */
const SCRIPTS_DIR = realOrUndefined(path.dirname(new URL(import.meta.url).pathname))
/** The scripts each kind of review agent runs, by the prefix of its name. */
const SCRIPTS_OF = /** @type {Record<string, string[]>} */ ({
  rv: ['add'],
  vf: ['verify', 'remove'],
  ds: ['reply'],
  sm: ['summarize'],
  pr: ['add', 'verify', 'summarize', 'stage', 'report', 'wait', 'brief'],
  px: [],
})
/** The lens a process review's findings are added under: the runner names no other. */
const PROCESS_LENS = 'process'
// A Bash command that writes files takes no lock: refused, the agent must use
// Edit or Write. Best effort, on the usual forms. What an inline script writes
// cannot be told: always refused.
const SCRIPT_WRITES = [
  /\bopen\([^)]*,\s*['"][wax]b?\+?['"]/,
  /\.write_(?:text|bytes)\(/,
  /\b(?:writeFile|appendFile)(?:Sync)?\s*\(/,
]
// An in-place editor, cat or tee names its files: refused only when one may be
// in the repository (a relative path, after some `cd`, may be).
const IN_PLACE = /\b(?:sed|perl)\s+(?:-\S+\s+)*-[\w-]*i/
const CAT_INTO = /\bcat\s*>>?\s*(\S+)/
const TEE = /\btee\b((?:\s+[^\s|;&<>]+)*)/
const MAX_LABEL = 80

/** @param {string} name */
function flag(name) {
  const at = process.argv.indexOf(name)
  return at === -1 ? undefined : process.argv[at + 1]
}

const short = (text = '', max = MAX_LABEL) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text
const unquote = (/** @type {string} */ value) => value.replace(/^["']|["']$/g, '')
/** `file` under `root`, relative; undefined outside it. */
function within(root, file) {
  const relative = path.relative(root, file)
  return relative.startsWith('..') || path.isAbsolute(relative) ? undefined : relative
}

/**
 * A tool's string argument.
 * @param {Record<string, unknown>} input
 * @param {string} key
 */
function textOf(input, key) {
  const value = input[key]
  return typeof value === 'string' ? value : undefined
}

/** The largest size the hooks module's `tool_result_size` is taken at: past it, the result is measured here. */
const MAX_MEASURED = 1e10

/**
 * The size of a tool's result, in characters, as the model reads it: the
 * hooks module's own measure when it gives one, else the file a Read
 * answered, a command's output, or the answer as JSON; none, undefined.
 * @param {HookInput} event
 */
function resultSize({ tool_result_size: given, tool_response: response }) {
  if (Number.isSafeInteger(given) && Number(given) >= 0 && Number(given) <= MAX_MEASURED)
    return Number(given)
  if (response === undefined || response === null) return undefined
  if (typeof response === 'string') return response.length
  if (typeof response !== 'object') return undefined
  const record = /** @type {Record<string, any>} */ (response)
  if (typeof record.file?.content === 'string') return record.file.content.length
  if (typeof record.stdout === 'string' || typeof record.stderr === 'string')
    return String(record.stdout ?? '').length + String(record.stderr ?? '').length
  try {
    return JSON.stringify(response).length
  } catch {
    return undefined
  }
}

/**
 * The file a tool writes, `@build` for a build, or undefined.
 * @param {string} tool
 * @param {Record<string, unknown>} input
 */
function writeTarget(tool, input) {
  if (tool === 'Edit' || tool === 'Write' || tool === 'MultiEdit')
    return textOf(input, 'file_path')
  if (tool === 'NotebookEdit') return textOf(input, 'notebook_path')
  if (tool === 'Bash' && BUILD.test(textOf(input, 'command') ?? '')) return '@build'
  return undefined
}

/** The hook log the hooks module writes too: on while its marker exists. */
async function debug(agent, finding, message) {
  try {
    await readFile(path.join(STATE_ROOT, 'debug'))
  } catch {
    return
  }
  const line = `${new Date().toISOString()} ${agent} ${finding} ${message}\n`
  await appendFile(path.join(STATE_ROOT, 'hook.log'), line).catch(() => undefined)
}

/** Waiting for its agent, or worked on by one. */
const mayWorkOn = (/** @type {Entry | undefined} */ entry) =>
  entry?.state === 'queued' || entry?.state === 'working'

const REFUSED_SHELL = 'a redirection, a substitution or an unquoted heredoc'
// The two redirections a reading command may keep: they write no file.
const KEPT_REDIRECTION = /^(?:&\d|\s*\/dev\/null)(?=[\s;&|]|$)/

/**
 * Why assignment `name=value` may not stand, or undefined: a name not upper
 * case, one the shell or a program reads (or the hook's own environment
 * has, which the shell likely exports too), a value that is not literal.
 * @param {string} name
 * @param {string} value
 * @param {boolean} quoted Its value was quoted or escaped.
 */
function assignmentRefusal(name, value, quoted) {
  if (!ASSIGNED_NAME.test(name))
    return `${name}= sets a name in upper case, letters, digits and _`
  if (SHELL_NAMES.has(name) || SHELL_PREFIX.test(name) || name in process.env)
    return `${name} is read by the shell or the programs it runs: name it otherwise`
  if (quoted || !LITERAL_VALUE.test(value))
    return `${name}= takes a literal value: letters, digits and @%+,./:=-_ alone, unquoted`
  return undefined
}

/** Whether a segment's words would run in this shell, and whenever it is reached. */
const RUNS_HERE_AFTER = new Set(['', ';', '\n'])
/**
 * Whether a `$` followed by `next` is a plain character to the shell: at the
 * end of a word, or closing double quotes; every other `$` expands something.
 * @param {string} next
 * @param {string} quote
 */
const literalDollar = (next, quote) =>
  next === '' || /\s/.test(next) || (quote === '"' && next === '"')
const REFUSED_EXPANSION =
  'an expansion the hook cannot read: only $NAME and ${NAME} of a NAME=value set alone before it'

/**
 * A command's words, by segment, split on `;`, `|`, `&` and newlines outside
 * quotes; or why it is refused: a redirection but `2>&1` and `>/dev/null`, a
 * substitution outside single quotes, an unquoted heredoc, a comment, an
 * expansion it cannot read, an unquoted brace or parenthesis, a glob that
 * may expand to an option, an assignment it cannot read as literal. A quoted
 * heredoc's body is data, skipped: the finding a review script reads. A
 * segment of assignments
 * alone (`NAME=<literal>`) is dropped, and its `$NAME` and `${NAME}` in the
 * segments after it read as their value.
 * @param {string} text
 * @returns {{ segments: string[][] } | { refusal: string }}
 */
function shellWords(text) {
  /** @type {string[][]} */
  const segments = [[]]
  let word = ''
  // `""` is a word: whether one is under way.
  let started = false
  let quote = ''
  /** The word under way: where its first quote or escape is, and its first unquoted glob character. */
  let shape = { quotedAt: -1, globAt: -1 }
  /** @type {{ quotedAt: number, globAt: number }[]} */
  let shapes = []
  /** @type {Map<string, string>} */
  const values = new Map()
  let previousSeparator = ''
  let previousAssigned = false
  /** @type {string[]} */
  const heredocs = []
  const end = () => {
    if (started) {
      segments.at(-1)?.push(word)
      shapes.push(shape)
    }
    word = ''
    started = false
    shape = { quotedAt: -1, globAt: -1 }
  }
  /**
   * Ends the segment under way, before `separator`.
   * @returns {string | undefined} why it is refused
   */
  const close = (/** @type {string} */ separator) => {
    end()
    const words = segments.at(-1) ?? []
    const shaped = shapes
    shapes = []
    const wasAssigned = previousAssigned
    previousAssigned = false
    // The shell expands a pattern there into file names, which may start with a dash; after -- they are operands.
    const operandsFrom = words.indexOf('--')
    if (
      shaped.some(
        (one, i) =>
          (operandsFrom === -1 || i < operandsFrom) &&
          (one.globAt === 0 || (one.globAt > 0 && words[i]?.startsWith('-'))),
      )
    )
      return 'a pattern that may expand to an option: start it with a folder, ./ or a name'
    const pairs = words.map((one, i) => {
      const name = /^[A-Za-z_]\w*(?==)/.exec(one)?.[0]
      const quotedAt = shaped[i]?.quotedAt ?? -1
      return name && (quotedAt === -1 || quotedAt > name.length)
        ? { name, value: one.slice(name.length + 1), quoted: quotedAt !== -1 }
        : undefined
    })
    if (!words.length || !pairs[0]) return undefined
    if (pairs.some((pair) => !pair))
      return 'an assignment before a command passes it to that command: set it alone, then ;'
    // A subshell sets nothing, and a branch may not run: its $NAME would then not be the value.
    const here =
      (RUNS_HERE_AFTER.has(previousSeparator) ||
        (previousSeparator === '&&' && wasAssigned)) &&
      separator !== '|' &&
      separator !== '&'
    if (!here)
      return 'an assignment runs alone: first, after ; or a newline, or after && that follows another, never in a pipe or in the background'
    for (const pair of pairs) {
      if (!pair) continue
      const refused = assignmentRefusal(pair.name, pair.value, pair.quoted)
      if (refused) return refused
      values.set(pair.name, pair.value)
    }
    words.length = 0
    previousAssigned = true
    return undefined
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i] ?? ''
    if (quote === "'") {
      if (c === "'") quote = ''
      else word += c
      continue
    }
    if (c === '\\' && i + 1 < text.length) {
      const escaped = text[++i] ?? ''
      if (escaped === '\n') continue
      if (shape.quotedAt === -1) shape.quotedAt = word.length
      // Within double quotes, a backslash escapes these alone.
      word += quote === '"' && !/[$`"\\\n]/.test(escaped) ? `\\${escaped}` : escaped
      started = true
      continue
    }
    if (c === '`' || (c === '$' && text[i + 1] === '(')) return { refusal: REFUSED_SHELL }
    if (c === '$' && !literalDollar(text[i + 1] ?? '', quote)) {
      const reference = /^\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/.exec(text.slice(i))
      const value = values.get(reference?.[1] ?? reference?.[2] ?? '')
      const after = text[i + (reference?.[0].length ?? 0)] ?? ''
      if (!reference || value === undefined || after === '[' || after === ':')
        return { refusal: REFUSED_EXPANSION }
      word += value
      started = true
      i += reference[0].length - 1
      continue
    }
    if (quote === '"') {
      if (c === '"') quote = ''
      else word += c
      continue
    }
    if (c === '"' || c === "'") {
      if (shape.quotedAt === -1) shape.quotedAt = word.length
      quote = c
      started = true
      continue
    }
    // Braces expand into words, and zsh runs what =(…) and a glob qualifier (e:…:) name.
    if (c === '{' || c === '(' || c === ')')
      return { refusal: `an unquoted ${c}, which the shell expands: quote it` }
    if (c === '<' && text[i + 1] === '<') {
      const marker = /^<<-?[ \t]*(['"])([\w-]+)\1/.exec(text.slice(i))
      if (!marker) return { refusal: REFUSED_SHELL }
      heredocs.push(marker[2] ?? '')
      end()
      i += marker[0].length - 1
      continue
    }
    if (c === '<' || c === '>') {
      const kept = c === '>' && (!started || /^\d$/.test(word))
      const rest = kept ? KEPT_REDIRECTION.exec(text.slice(i + 1)) : null
      if (!rest) return { refusal: REFUSED_SHELL }
      word = ''
      started = false
      i += rest[0].length
      continue
    }
    if (/[;|&\n]/.test(c)) {
      const doubled = (c === '&' || c === '|') && text[i + 1] === c
      const separator = doubled ? `${c}${c}` : c
      const refused = close(separator)
      if (refused) return { refusal: refused }
      if (doubled) i++
      previousSeparator = separator
      segments.push([])
      // The bodies start on the next line: each ends on its delimiter alone.
      if (c === '\n')
        for (const delimiter of heredocs.splice(0)) {
          const line = new RegExp(String.raw`^[ \t]*${delimiter}[ \t]*$`, 'm')
          const found = line.exec(text.slice(i + 1))
          if (!found) return { refusal: 'a heredoc with no end' }
          i += found.index + found[0].length
        }
      continue
    }
    // The shell drops what follows: words checked here would never run.
    if (c === '#' && !started) return { refusal: 'a comment, which hides words' }
    if (/\s/.test(c)) end()
    else {
      if (shape.globAt === -1 && /[*?[]/.test(c)) shape.globAt = word.length
      word += c
      started = true
    }
  }
  if (quote) return { refusal: 'an unclosed quote' }
  if (heredocs.length) return { refusal: 'a heredoc with no end' }
  const refused = close('')
  if (refused) return { refusal: refused }
  return { segments }
}

/**
 * Why a reading command's arguments would write or run something, or
 * undefined: sort's output file or compressor (GNU takes any prefix of a
 * long option), uniq's output operand, git's.
 * @param {string} program
 * @param {string[]} args
 */
function argumentRefusal(program, args) {
  if (program === 'sort' && args.some((arg) => /^--(?:o|co)|^-[^-]*o/.test(arg)))
    return 'sort writes a file or runs a program with that option'
  if (program === 'uniq') {
    // Its counts follow -f, -s and -w; any other operand is a file, the second written.
    const operands = args.filter(
      (arg, i) => !arg.startsWith('-') && !/^-[fsw]$/.test(args[i - 1] ?? ''),
    )
    if (operands.length > 1) return 'uniq writes its second file'
  }
  if (program === 'sed') return sedRefusal(args)
  if (program !== 'git') return undefined
  const at = args[0] === '-C' ? 2 : 0
  const sub = args[at]
  if (!sub || !GIT_READS.has(sub)) return `git ${sub ?? ''} is not a reading command`
  if (args.some(riskyGitOption)) return 'a git option that writes or runs a program'
  if (sub === 'branch') return branchRefusal(args.slice(at + 1))
  return undefined
}

/**
 * Why sed's arguments would do more than print lines, or undefined: `-n`
 * (`-E` and `-r` besides), and scripts that print a line, a range or the last
 * line alone, given first or with `-e`.
 * @param {string[]} args
 */
function sedRefusal(args) {
  const refusal = "sed prints lines only: sed -n '<n>p', '<n>,<m>p' or '$p'"
  let quiet = false
  /** @type {string[]} */
  const scripts = []
  /** @type {string[]} */
  const operands = []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? ''
    const cluster = /^-([nEr]*)(e?)(.*)$/.exec(arg)
    if (arg === '--quiet' || arg === '--silent') quiet = true
    else if (arg === '--expression' || arg.startsWith('--expression=')) {
      const script =
        arg === '--expression' ? args[++i] : arg.slice('--expression='.length)
      if (script === undefined) return refusal
      scripts.push(script)
    } else if (cluster && (cluster[2] || !cluster[3]) && arg !== '-') {
      if (cluster[1]?.includes('n')) quiet = true
      if (cluster[2]) {
        const script = cluster[3] || args[++i]
        if (script === undefined) return refusal
        scripts.push(script)
      }
    } else if (arg.startsWith('-')) return refusal
    else operands.push(arg)
  }
  if (!scripts.length && operands.length) scripts.push(operands.shift() ?? '')
  if (!quiet || !scripts.length || !scripts.every((script) => SED_PRINT.test(script)))
    return refusal
  return undefined
}

/**
 * Why `git branch`'s arguments would change a branch, or undefined: listing
 * options alone, a positional argument only as the value of a filter or, with
 * `--list`, a pattern.
 * @param {string[]} args After `branch`.
 */
function branchRefusal(args) {
  /** @type {string[]} */
  const options = []
  /** @type {string[]} */
  const operands = []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? ''
    const next = args[i + 1]
    const name = arg.split('=')[0] ?? ''
    if (BRANCH_REQUIRED.has(arg)) {
      // git takes the next word as its value, whatever it is.
      if (next === undefined) return `git branch ${arg} takes a value`
      i++
    } else if (BRANCH_OPTIONAL.has(arg)) {
      if (next !== undefined && !next.startsWith('-')) i++
    } else if (
      BRANCH_FLAGS.has(arg) ||
      BRANCH_SHORT.test(arg) ||
      (arg.includes('=') && BRANCH_VALUED.has(name))
    )
      options.push(arg)
    else if (arg.startsWith('-'))
      return `git branch lists only: ${arg} is not a listing option`
    else operands.push(arg)
  }
  const listing = options.some(
    (one) => one === '--list' || (BRANCH_SHORT.test(one) && one.includes('l')),
  )
  if (operands.length && !listing)
    return 'git branch lists only: a name creates a branch, a pattern goes after --list'
  return undefined
}

/** The real path of `file`, or undefined when there is none (no such file, not a path). */
function realOrUndefined(file) {
  try {
    return realpathSync(file)
  } catch {
    return undefined
  }
}

/** The valued options of the scripts whose ids the hook checks (verify, remove, reply): the words after them are no ids. */
const VALUED = new Set(['--review', '--file', '--by', '--lens'])

/**
 * A review script's positional arguments, as node's parseArgs reads them.
 * @param {string[]} args After the script.
 */
function positionalsOf(args) {
  const at = args.indexOf('--')
  const before = at === -1 ? args : args.slice(0, at)
  const ids = before.filter(
    (arg, i) => (arg === '-' || !arg.startsWith('-')) && !VALUED.has(before[i - 1] ?? ''),
  )
  return at === -1 ? ids : [...ids, ...args.slice(at + 1)]
}

/**
 * Why a review script's arguments reach outside the agent's own review: its
 * `--review` must be `review`, and `--ended` is the hooks' alone.
 * @param {string[]} args After the script.
 * @param {string} review
 * @param {boolean} moved A cd ran before it: its folder is resolved elsewhere.
 */
function reviewArgRefusal(args, review, moved) {
  if (args.some((arg) => arg.startsWith('--review=') || arg === '--ended'))
    return 'pass --review <folder> as two words, and never --ended'
  const at = args.indexOf('--review')
  const given = at === -1 ? undefined : args[at + 1]
  if (at === -1 || args.lastIndexOf('--review') !== at || !given)
    return 'a review script takes --review once'
  if (moved && !path.isAbsolute(given)) return 'after cd, --review takes an absolute path'
  if (realOrUndefined(given) !== realOrUndefined(review))
    return `a review script works on its own review, --review ${review}`
  return undefined
}

/**
 * Why a reviewer's add.mjs does not name its lens: `--lens` once, and `lens`.
 * @param {string[]} args After the script.
 * @param {string} lens
 */
function lensArgRefusal(args, lens) {
  // node reads a value starting with a dash as an option: such a name goes after `=`.
  const dashed = lens.startsWith('-')
  const given = args.flatMap((arg, i) =>
    arg === '--lens' ? [args[i + 1]] : arg.startsWith('--lens=') ? [arg] : [],
  )
  if (given.length === 1 && given[0] === (dashed ? `--lens=${lens}` : lens))
    return undefined
  return `a reviewer names its lens, once: add.mjs --review <folder> --lens${dashed ? '=' : ' '}${lens}`
}

/**
 * Why review agent `name` may not run `command`, or undefined when it may: a
 * chain of reading commands, and the agent's own script (a reviewer's
 * add.mjs, under its lens's name; a verifier's verify.mjs or remove.mjs, a discussing agent's
 * reply.mjs, on its own finding; the summary agent's summarize.mjs), by its
 * path, on its own review.
 * @param {string} name `rv-<lens>`, `vf-<finding id>`, `ds-<finding id>` or `sm-summary`.
 * @param {string} command
 * @param {string} review The agent's review folder.
 */
function reviewerRefusal(name, command, review) {
  const parsed = shellWords(command)
  if ('refusal' in parsed) return parsed.refusal
  const kind = name.slice(0, 2)
  const own = SCRIPTS_OF[kind] ?? []
  // The hook resolves relative paths from its working folder; after cd, the shell's differs.
  let moved = false
  for (const [program, ...args] of parsed.segments) {
    if (!program) continue
    if (program === 'cd') {
      moved = true
      continue
    }
    if (program === 'node') {
      if (moved && !path.isAbsolute(args[0] ?? ''))
        return 'after cd, node takes the script by its absolute path'
      // The script itself, first: a node option ending like a script's path would run anything.
      const file = realOrUndefined(args[0] ?? '')
      const script =
        file && SCRIPTS_DIR && path.dirname(file) === SCRIPTS_DIR
          ? REVIEW_SCRIPT.exec(path.basename(file))?.[1]
          : undefined
      if (!script) return 'node runs only the review scripts, by their path'
      if (!own.includes(script))
        return kind === 'px'
          ? 'an agent of the process reads and reports to its runner; it runs no review script'
          : kind === 'pr'
            ? `the runner of the process does not run ${script}.mjs`
            : kind === 'rv'
              ? `a reviewer adds findings, ${script}.mjs is not its script`
              : kind === 'vf'
                ? script === 'add'
                  ? 'a verifier checks a finding, it adds none'
                  : `a verifier gives its verdict, ${script}.mjs is not its script`
                : kind === 'sm'
                  ? `the summary agent writes the summary, ${script}.mjs is not its script`
                  : `a discussing agent answers with reply.mjs, ${script}.mjs is not its script`
      const ids = positionalsOf(args.slice(1))
      if (
        kind === 'pr' &&
        script === 'verify' &&
        (!ids.length || !ids.every((id) => id.startsWith(`${PROCESS_LENS}-`)))
      )
        return `the runner gives its process's verdicts on its own findings only, ${PROCESS_LENS}-<n>`
      if (
        (kind === 'vf' || kind === 'ds') &&
        (!ids.length || ids.some((id) => id !== name.slice(3)))
      )
        return `${kind === 'vf' ? 'a verifier gives its verdict' : 'it answers'} on ${name.slice(3)} only`
      const outside = reviewArgRefusal(args.slice(1), review, moved)
      if (outside) return outside
      const unnamed =
        (kind === 'rv' && lensArgRefusal(args.slice(1), name.slice(3))) ||
        (kind === 'pr' && script === 'add' && lensArgRefusal(args.slice(1), PROCESS_LENS))
      if (unnamed) return unnamed
      continue
    }
    if (!READERS.has(program)) return `${program} is not a reading command`
    const refused = argumentRefusal(program, args)
    if (refused) return refused
  }
  return undefined
}

/** The tools that write a file, by name: the cleaning agent's only writes. */
const EDITS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])

/** A path as the file system reaches it: its folder's real path, then its name. */
function reachedAs(/** @type {string} */ file) {
  const resolved = path.resolve(file)
  return path.join(
    realOrUndefined(path.dirname(resolved)) ?? path.dirname(resolved),
    path.basename(resolved),
  )
}

/**
 * Why the cleaning agent may not run `tool` with `input`, or undefined when
 * it may: it writes `files` alone, and runs reading commands only, git none
 * (a source's folder may hold a repository whose config runs programs); it
 * asks nothing, the hooks started it in the background.
 * @param {string} tool
 * @param {Record<string, unknown>} input
 * @param {string[]} files
 */
function cleanerRefusal(tool, input, files) {
  if (tool === 'AskUserQuestion')
    return 'the cleaning agent asks nothing: say what it cannot decide in its report'
  const target = writeTarget(tool, input)
  if (target !== undefined || EDITS.has(tool)) {
    const reached = target && reachedAs(target)
    if (!reached || !files.some((file) => reachedAs(file) === reached))
      return `the cleaning agent writes ${files.join(' and ')} only`
    return undefined
  }
  if (tool !== 'Bash') return undefined
  const parsed = shellWords(textOf(input, 'command') ?? '')
  if ('refusal' in parsed) return parsed.refusal
  for (const [program, ...args] of parsed.segments) {
    if (!program) continue
    if (program === 'git')
      return 'the cleaning agent reads with Read, Grep and Glob, not git'
    if (!READERS.has(program)) return `${program} is not a reading command`
    const refused = argumentRefusal(program, args)
    if (refused) return refused
  }
  return undefined
}

/**
 * The hooks of one finding's agent, or with `reviewer`, of a review agent:
 * `finding` is then its name.
 * @param {{ finding: string, review: string, root: string, lockRoot: string, agent: string, reviewer?: boolean }} options
 */
function hooksFor({ finding, review, root, lockRoot, agent, reviewer = false }) {
  const log = (/** @type {string} */ message) => debug(agent, finding, message)
  const scripts = path.dirname(new URL(import.meta.url).pathname)
  const table = path.join(locksDir(lockRoot), 'table.json')

  /** The review's status; undefined when review.json cannot be read. */
  async function statusNow() {
    try {
      return statusOf(
        JSON.parse(await readFile(path.join(review, 'review.json'), 'utf8')),
      )
    } catch {
      return undefined
    }
  }

  /**
   * The decisions of a review; undefined when they cannot be read.
   * @param {string} [where] Another review's folder.
   * @returns {Promise<Record<string, Entry> | undefined>}
   */
  async function decisionsOf(where = review) {
    try {
      return parseDecisions(await readFile(path.join(where, 'decisions.json'), 'utf8'))
        .findings
    } catch {
      return undefined
    }
  }
  /** The finding's entry, null when it has none yet, undefined when unreadable. */
  async function readEntry() {
    const all = await decisionsOf()
    return all && (all[finding] ?? null)
  }

  /**
   * Whether finding `owner` of the review at `where` may still be at work:
   * when its decisions cannot be read, it may.
   * @param {string} owner
   * @param {string} [where]
   */
  async function mayWork(owner, where = review) {
    const all = await decisionsOf(where)
    return all === undefined || mayWorkOn(all[owner])
  }

  /**
   * Changes the lock table, one process at a time.
   * @template T
   * @param {(locks: Record<string, Lock>) => T | Promise<T>} change
   */
  async function withLocks(change) {
    await mkdir(path.dirname(table), { recursive: true })
    return withFileLock(table, async () => {
      /** @type {Record<string, Lock>} */
      let locks = {}
      try {
        locks = JSON.parse(await readFile(table, 'utf8'))
      } catch {}
      const before = JSON.stringify(locks)
      const result = await change(locks)
      if (JSON.stringify(locks) !== before) await writeFile(table, JSON.stringify(locks))
      return result
    })
  }

  /**
   * Whether this finding holds `lock`: finding ids repeat across reviews
   * (`f-01` in each), so the review tells them apart.
   * @param {Lock | undefined} lock
   */
  const mine = (lock) =>
    lock !== undefined && lock.owner === finding && (lock.review ?? review) === review

  /** The finding holding `target`, or undefined once this one holds it. */
  async function tryLock(target) {
    return withLocks(async (locks) => {
      const held = locks[target]
      if (held && !mine(held)) {
        const stale =
          Date.now() - held.at > STALE_MS || !(await mayWork(held.owner, held.review))
        if (!stale) return held.owner
      }
      locks[target] = { owner: finding, review, at: Date.now() }
      return undefined
    })
  }

  async function releaseAll() {
    return withLocks((locks) => {
      const released = Object.keys(locks).filter((key) => mine(locks[key]))
      for (const key of released) delete locks[key]
      return released
    })
  }

  /** @param {string} target */
  function unlock(target) {
    return withLocks((locks) => {
      if (mine(locks[target])) delete locks[target]
    })
  }

  /**
   * Into the run in progress only: before the claim, and once the reviewer
   * stopped the finding, there is none.
   * @param {Step[]} steps
   */
  async function record(steps) {
    if (reviewer) {
      if (!steps.length) return
      // Back to `preparing` (a reset): a review agent's late steps are dropped.
      if ((await statusNow()) === 'preparing') return
      const file = reviewAgentPath(review, finding)
      await mkdir(path.dirname(file), { recursive: true })
      await appendFile(
        file,
        steps.map((step) => `${JSON.stringify({ ...step, agent })}\n`).join(''),
      )
      // Its final figure is on its end: the live one goes.
      if (steps.some((step) => step.kind === 'end'))
        await dropLive(review, finding, agent)
      return
    }
    const entry = await readEntry()
    const run = entry ? currentRun(entry)?.id : undefined
    if (!run || !steps.length) return
    await mkdir(path.dirname(progressPath(review, finding)), { recursive: true })
    await appendFile(
      progressPath(review, finding),
      steps.map((step) => `${JSON.stringify({ ...step, run, agent })}\n`).join(''),
    )
    for (const step of steps) {
      const state = step.state ? ` ${step.state}` : ''
      await log(`recorded ${step.kind}${state} "${step.label}"`)
    }
  }

  /** A path as the reviewer sees it: from the project, else its name. */
  function shown(file = '') {
    const full = path.resolve(root, file)
    return within(lockRoot, full) === undefined
      ? path.basename(file)
      : path.relative(root, full)
  }

  /**
   * A write's label, and its path from the project: a label outside the
   * repository is only a name, which would read as a file of the project.
   * @param {string} file
   */
  function written(file) {
    return { label: shown(file), file: path.relative(root, path.resolve(root, file)) }
  }

  /**
   * @param {string} tool
   * @param {Record<string, unknown>} input
   * @returns {{ kind: string, label: string, file?: string }}
   */
  function describe(tool, input) {
    const text = (/** @type {string} */ key) => textOf(input, key) ?? ''
    if (tool.startsWith('mcp__')) {
      const [, server, name] = tool.split('__')
      return { kind: 'tool', label: `${server} · ${name}` }
    }
    switch (tool) {
      case 'Read':
        return { kind: 'read', label: shown(text('file_path')) }
      case 'Edit':
      case 'Write':
        return { kind: tool.toLowerCase(), ...written(text('file_path')) }
      case 'MultiEdit':
        return { kind: 'edit', ...written(text('file_path')) }
      case 'NotebookEdit':
        return { kind: 'edit', ...written(text('notebook_path')) }
      case 'Bash':
        return CLAIM.test(text('command'))
          ? { kind: 'start', label: 'Started' }
          : { kind: 'bash', label: short(text('description') || text('command')) }
      case 'Grep':
      case 'Glob':
        return { kind: 'search', label: short(text('pattern')) }
      case 'WebSearch':
        return { kind: 'tool', label: short(text('query')) }
      case 'Skill':
        return { kind: 'tool', label: text('skill') }
      default:
        return { kind: 'tool', label: tool }
    }
  }

  /** The agent's own scripts pass: a summary or a question may quote anything. */
  function writesFromBash(command) {
    if (CLAIM.test(command) || ENDS.test(command)) return false
    if (SCRIPT_WRITES.some((pattern) => pattern.test(command))) return true
    const targets = []
    for (const segment of command.split(/&&|\|\||[;|\n]/)) {
      const words = segment.trim().split(/\s+/)
      if (IN_PLACE.test(segment)) targets.push(words.at(-1) ?? '')
      const into = CAT_INTO.exec(segment)?.[1]
      if (into) targets.push(into)
      const teed = TEE.exec(segment)?.[1]
      if (teed)
        targets.push(
          ...teed
            .trim()
            .split(/\s+/)
            .filter((word) => !word.startsWith('-')),
        )
    }
    return targets.some((target) => {
      const file = unquote(target)
      return (
        !path.isAbsolute(file) ||
        within(lockRoot, path.normalize(file)) !== undefined ||
        path.normalize(file) === SETTINGS_FILE
      )
    })
  }

  /** The deny message, or undefined once the agent holds the lock. */
  async function lockTarget(target, step) {
    const entry = await readEntry()
    if (entry !== undefined && !mayWorkOn(entry ?? undefined)) {
      await log(`refused ${target}: the reviewer stopped, dropped or settled the finding`)
      return `Finding ${finding} was stopped, dropped or settled by the reviewer. Stop now: make no further changes and reply "CANCELLED".`
    }
    // The settings choose the agents' models and recipe, for every review: never an agent's to write.
    if (target !== '@build' && path.resolve(root, target) === SETTINGS_FILE) {
      await log(`refused ${target}: the settings file`)
      return "Tranchant's settings file is the person's own: an agent never writes it."
    }
    const key =
      target === '@build' ? target : within(lockRoot, path.resolve(root, target))
    if (key === undefined) {
      await log(`no lock for ${target}: outside ${lockRoot}`)
      return undefined
    }
    const deadline = Date.now() + LOCK_WAIT_MS
    let waited = false
    for (;;) {
      const holder = await tryLock(key)
      if (holder === undefined) {
        await log(`locked ${key}`)
        return undefined
      }
      if (!waited) await log(`waiting for ${key}, held by finding ${holder}`)
      waited = true
      if (Date.now() >= deadline) {
        const released = await releaseAll()
        await log(
          `refused ${key}: still held by finding ${holder}; released ${released.length} lock(s)`,
        )
        await record([
          {
            ...step,
            state: 'failed',
            detail: `${key} is being changed by another finding's agent`,
          },
        ])
        return (
          `${key} is being changed by the agent of finding ${holder}. ` +
          `Your ${released.length} lock(s) were released to avoid a deadlock: ` +
          're-read the files you are changing, then retry this step.'
        )
      }
      await new Promise((done) => setTimeout(done, LOCK_POLL_MS))
    }
  }

  /**
   * AskUserQuestion would reach the session's terminal, never the reviewer,
   * who is on the page: the agent asks under the finding instead.
   */
  const askOnPage = () =>
    'The reviewer answers on the page, where AskUserQuestion never shows. Ask under ' +
    `the finding instead: node ${JSON.stringify(path.join(scripts, 'ask.mjs'))} ` +
    `${finding} --review ${JSON.stringify(review)} ` +
    '"<question>" --option "<label>: <description>" --option "…" (2 to 6 options; ' +
    'add --multiple to let the reviewer pick several), then reply "QUESTION: <your question>".'

  return {
    /**
     * @param {HookInput} event
     * @returns {Promise<string | undefined>} why the tool is refused
     */
    async pre({ tool_name: tool = '', tool_input: input = {}, tool_use_id: id }) {
      if (tool === 'AskUserQuestion') {
        await log('refused AskUserQuestion: ask on the page')
        return askOnPage()
      }
      /** @type {Step} */
      const step = { at: Date.now(), ...(id && { id }), ...describe(tool, input) }
      const command = (tool === 'Bash' && textOf(input, 'command')) || ''
      const refused =
        reviewer && command ? reviewerRefusal(finding, command, review) : undefined
      if (refused) {
        await log(`refused a review agent's command: ${short(command, 120)}`)
        await record([{ ...step, state: 'failed', detail: refused }])
        return (
          `Refused: ${refused}. A review agent runs reading commands only (git ` +
          `${[...GIT_READS].join('/')}, git branch to list, ` +
          `${[...READERS].filter((one) => !['git', 'cd', 'sed'].includes(one)).join(', ')}, ` +
          "sed -n '<n>,<m>p'), one at a time or chained, with cd <dir> and NAME=<value> " +
          '(an upper-case name, a literal value, read back as $NAME) among them, without ' +
          'redirections, substitutions or other expansions, and its own ' +
          'review script with the finding in a quoted heredoc. Use the Read, Grep and Glob tools for the rest.'
        )
      }
      if (!reviewer && command && writesFromBash(command)) {
        await log(`refused a Bash write: ${short(command, 120)}`)
        await record([
          {
            ...step,
            state: 'failed',
            detail: 'writes files from Bash; use Edit or Write',
          },
        ])
        return (
          'This command writes files from Bash, where Tranchant cannot lock them against ' +
          "the other findings' agents. Make the change with the Edit or Write tool instead."
        )
      }
      const target = reviewer ? undefined : writeTarget(tool, input)
      if (target) {
        const deny = await lockTarget(target, step)
        if (deny) return deny
      }
      await record([{ ...step, state: 'running' }])
      return undefined
    },

    /** @param {HookInput} event */
    async post(event) {
      const {
        tool_name: tool = '',
        tool_input: input = {},
        tool_use_id: id,
        error,
      } = event
      const failed = error !== undefined
      const command = (tool === 'Bash' && textOf(input, 'command')) || ''
      /** @type {Step} */
      const step = {
        at: Date.now(),
        ...(id && { id }),
        ...describe(tool, input),
        state: failed ? 'failed' : 'done',
        ...(failed && { detail: short(error.trim().split('\n')[0] ?? '', 160) }),
      }
      if (reviewer) {
        const size = failed ? undefined : resultSize(event)
        const read = tool === 'Read' ? textOf(input, 'file_path') : undefined
        if (size !== undefined) step.size = size
        if (read) step.path = path.relative(root, path.resolve(root, read))
        await record([step])
        return
      }
      let entry = await readEntry()
      // The run the claim opened knows its agent from here: its figure finds it at the end.
      if (CLAIM.test(command) && entry && agent !== '-') {
        const stamped = await createStore(review)
          .stamp(finding, agent)
          .catch(() => false)
        if (stamped) entry = await readEntry()
      }
      if (CLAIM.test(command) && entry) {
        // The Started step says which model the agent runs on: claim.mjs
        // recorded it on the run, else the settings chose it.
        const model =
          currentRun(entry)?.model ?? (await loadSettings()).values.fixModel ?? undefined
        if (model) step.model = model
      }
      const ended = ENDS.exec(command)?.[1]
      if (ended && unquote(ended) === finding && !(entry && mayWorkOn(entry))) {
        await endRun(step)
        return
      }
      if (BUILD.test(command)) {
        await unlock('@build')
        await log('build ended: released the build lock')
      }
      await record([step])
    },

    async stop() {
      const released = await releaseAll()
      await log(`agent stopped: released ${released.length} lock(s)`)
    },

    /** Whether the finding, left working by the agent, failed. */
    async ended() {
      const failed = await createStore(review).abandon(finding, agent)
      // A change asked in the discussion gets its result there, failed or not.
      await syncChange(review, finding).catch((error) =>
        log(`the discussion is left waiting: ${String(error)}`),
      )
      if (!failed) return false
      const released = await releaseAll()
      await log(
        `turn ended with the finding working: failed it, released ${released.length} lock(s)`,
      )
      return true
    },

    /**
     * What the agent spent, once it ended: on the run it claimed, else
     * unclaimed. Its live figure goes either way.
     * @param {unknown} given
     */
    async usage(given) {
      const usage = readUsage(given)
      if (usage && agent !== '-') {
        // A run its agent claimed takes it; none, or a store that refuses, unclaimed: kept either way.
        const kept = await createStore(review)
          .recordUsage(finding, agent, usage)
          .catch(async (/** @type {unknown} */ error) => {
            await log(`usage not on its run: ${String(error)}`)
            return false
          })
        if (!kept) await addUnclaimed(review, finding, agent, usage)
        await log(`recorded the agent's usage${kept ? '' : ' (unclaimed)'}`)
      }
      // Last: a live figure left behind is ignored once its run, or unclaimed, holds the final one.
      await dropLive(review, `fix:${finding}`, agent)
    },

    /** @param {Step[]} steps */
    note: record,
  }

  /**
   * The script that ended the run, done: the store filed the run's steps in
   * the history while it still ran; this last step joins them.
   * @param {Step} last
   */
  async function endRun(last) {
    await mkdir(path.dirname(historyPath(review, finding)), { recursive: true })
    await appendFile(
      historyPath(review, finding),
      `${JSON.stringify({ ...last, agent })}\n`,
    )
    const released = await releaseAll()
    await rm(progressPath(review, finding), { force: true })
    await log(`run ended (done or asked): released ${released.length} lock(s)`)
  }
}

/** In the shape Claude Code reads from a PreToolUse hook's stdout. */
const refuseTool = (/** @type {string} */ reason) =>
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    }),
  )

/** The cleaning agent's hook: it may write its files, and read. */
async function cleaner() {
  const files = process.argv.flatMap((arg, i, all) =>
    arg === '--write' && all[i + 1] ? [all[i + 1] ?? ''] : [],
  )
  let text = ''
  for await (const chunk of process.stdin) text += chunk
  /** @type {HookInput} */
  const event = text.trim() ? JSON.parse(text) : {}
  if (!files.length)
    return refuseTool('Refused: the cleaning agent was started without its files.')
  if (!event.tool_name)
    return refuseTool('Refused: Tranchant could not read this tool call.')
  const refused = cleanerRefusal(event.tool_name ?? '', event.tool_input ?? {}, files)
  if (refused)
    refuseTool(
      `Refused: ${refused}. Use Read, Grep and Glob, and Write on ${files.join(' and ')}.`,
    )
}

/** `text` as JSON; none, or not JSON, undefined. @param {string | undefined} text */
function jsonOf(text) {
  try {
    return text?.trim() ? JSON.parse(text) : undefined
  } catch {
    return undefined
  }
}

async function main() {
  const [mode] = process.argv.slice(2)
  const reviewer = flag('--reviewer')
  const finding = reviewer ?? flag('--finding')
  const review = flag('--review')
  const root = flag('--project')
  if (!mode || !finding || !review || !root) {
    console.error(
      'usage: hook.mjs <pre|post|stop|note|ended|live> --finding <id> --review <dir> --project <root> [--lock-root <dir>] [--agent <id>] [--usage <json>], or --reviewer <name> in place of --finding',
    )
    process.exit(2)
  }
  // A review agent's file is named after it: nothing outside reviewers/.
  if (reviewer && !/^[\w-]{1,80}$/.test(reviewer)) process.exit(2)
  let text = ''
  for await (const chunk of process.stdin) text += chunk
  if (mode === 'answer') {
    const agent = flag('--agent')
    if (!reviewer || !CHILD_NAME.test(reviewer) || !agent) {
      console.error(
        'usage: hook.mjs answer --reviewer px-<n> --review <dir> --project <root> --agent <id>',
      )
      process.exit(2)
    }
    // Said, never swallowed: the runner would read a lost answer as none.
    await writeAnswer(path.resolve(review), agent, text).catch((error) => {
      console.error(`the answer was not written: ${String(error)}`)
      process.exit(1)
    })
    return
  }
  if (mode === 'stage') {
    const name = flag('--stage')
    const at = flag('--at')
    const usage = readUsage(jsonOf(text))
    if (reviewer !== RUNNER_NAME || !name || (at !== 'start' && at !== 'end') || !usage) {
      console.error(
        `usage: hook.mjs stage --reviewer ${RUNNER_NAME} --review <dir> --project <root> --stage <name> --at <start|end> [--agent <id>], the figure on stdin`,
      )
      process.exit(2)
    }
    const unmarked = await markStage(
      path.resolve(review),
      name,
      at,
      usage,
      flag('--agent'),
    )
    if (unmarked) {
      console.error(`stage: not marked: ${unmarked}`)
      process.exit(1)
    }
    return
  }
  if (mode === 'ledger') {
    if (!reviewer) {
      console.error(
        'usage: hook.mjs ledger --reviewer <name> --review <dir> --project <root>',
      )
      process.exit(2)
    }
    const entries = text.split('\n').flatMap((line) => jsonOf(line) ?? [])
    const { written, refused } = await appendLedger(
      path.resolve(review),
      reviewer,
      entries,
    )
    if (refused || written < entries.length) {
      console.error(
        `ledger: ${entries.length - written} of ${entries.length} turns not written${refused ? `: ${refused}` : ', unsound'}`,
      )
      process.exit(1)
    }
    return
  }
  if (mode === 'live') {
    // The agent's figure so far: no lock, no step.
    const usage = readUsage(jsonOf(text))
    const agent = flag('--agent')
    if (usage && agent)
      await setLive(path.resolve(review), reviewer ?? `fix:${finding}`, agent, usage)
    return
  }
  /** @type {HookInput} */
  const event =
    mode === 'note' || mode === 'ended' || !text.trim() ? {} : JSON.parse(text)
  const hooks = hooksFor({
    finding,
    review: path.resolve(review),
    root,
    lockRoot: flag('--lock-root') ?? repositoryOf(root),
    agent: event.agent_id ?? flag('--agent') ?? '-',
    reviewer: reviewer !== undefined,
  })
  // A review agent holds no lock and no finding: nothing to release or fail.
  if (reviewer && (mode === 'stop' || mode === 'ended')) return
  if (mode === 'pre') {
    const deny = await hooks.pre(event)
    if (deny)
      console.log(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'deny',
            permissionDecisionReason: deny,
          },
        }),
      )
  } else if (mode === 'post') await hooks.post(event)
  else if (mode === 'stop') await hooks.stop()
  else if (mode === 'ended') {
    // The hooks module logs why it could not fail the finding.
    const failed = await hooks.ended().catch((error) => {
      console.error(String(error))
      return false
    })
    if (failed) console.log(`AGENT_ENDED ${finding}`)
    // After the finding failed and its locks went: an unsound figure only goes unreported.
    await hooks
      .usage(jsonOf(flag('--usage')))
      .catch((error) => console.error(`usage not recorded: ${String(error)}`))
  } else if (mode === 'note')
    await hooks.note(
      text
        .split('\n')
        .filter((line) => line.trim())
        .map((line) => JSON.parse(line)),
    )
}

if (flag('--cleaner') !== undefined) {
  // Fails closed: a cleaning agent reads another team's text, and writes two files.
  await cleaner().catch((error) =>
    refuseTool(`Refused: Tranchant could not check this tool (${String(error)}).`),
  )
} else
  try {
    await main()
  } catch (error) {
    // A runner's child is another plugin's type, guarded by this alone: its pre fails closed.
    if (process.argv[2] === 'pre' && CHILD_NAME.test(flag('--reviewer') ?? ''))
      refuseTool(`Refused: Tranchant could not check this tool (${String(error)}).`)
    // Never in the agent's way: its tool runs, unlocked and unrecorded.
    await debug('-', flag('--finding') ?? '-', `hook.mjs failed: ${String(error)}`)
  }
