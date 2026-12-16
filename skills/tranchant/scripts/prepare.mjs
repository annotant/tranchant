#!/usr/bin/env node
// prepare.mjs [<branch> | <merge request or pull request url> [--again | --replace]] [--recipe <recipe.json> | --group <name> | --no-group | --battle <A,B>] [--start | --no-start]
// What `/tranchant review` runs first, from the session's folder: finds the
// change (the current branch, or <branch>, against the repository's default
// branch, `ours`, with the branch's open merge request when glab finds one;
// a merge request read with `glab mr view`, or a GitHub pull request with
// `gh pr view`, `theirs`), reads
// the recipe in force (--recipe, else the local recipe, else the project's
// .tranchant/recipe.json at BASE, else the settings' `recipe`, else the
// plugin's agents/review/recipe.json) and, without --recipe, the lenses the
// user added for the project and globally (lib/userlens.mjs), under each name
// the first that is on: a local lens, a global one, the recipe's (the
// settings' `disabledLenses` turn those off, `lensModels` set their model).
// --group <name> runs that group of the project's (lib/groups.mjs) in their
// place, its lenses whatever their switches; with no --group, the project's
// default group when it has one, unless --no-group (every lens that is on,
// the home's Lenses select). The plan names the group, and what its
// review says of its lenses that do not run (`notes`, also on stderr as
// `group: <note>`). A group's process (its runner, lib/process.mjs) is in
// the plan when the settings' `runProcesses` is on; off, it is said, and the
// group's lenses run alone. --battle A,B plans a battle review (lib/battle.mjs):
// both groups' lenses on the change, the shared ones once; it waits for
// Start the battle on the page unless --start.
// It writes the review's envelope, `preparing`
// with no finding yet, to <state>/inbox/<id>.json and prints `INBOX <file>`,
// then the lenses whose paths the change touches to <id>.plan.json next to
// it, with the recipe they come from, and prints `PLAN <file>`: lenses.mjs
// builds them once the page is open. The `otherwise` lens's paths are the
// changed files no other lens's globs match, when there are any. A review
// that waits to start (--no-start, or the settings' `startReview` off without
// --start) says why in the plan (`wait`), with the lenses the page can turn
// on (`others`). Any refusal prints `REVIEW_REFUSED <reason>` and exits 2.
// Nothing is written in the reviewed working tree; an MR's head is fetched.
// A request's review (a url) runs in a worktree of its own
// (lib/worktrees.mjs), `<state>/worktrees/<name>-<n>` detached at its head:
// the envelope's `project`, `checkout` the folder it was made from, and
// `preparation` the steps that made it, which the page shows. A head under
// review, or an earlier review not settled in its worktree, refuses it but
// with --again (a worktree of its own) or --replace (that worktree replaced).
// TRANCHANT_GLAB and TRANCHANT_GH name other executables (the tests' fakes).
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs, promisify } from 'node:util'
import { LENS_NAME, REVIEW_VERSION, oneLine } from './lib/format.mjs'
import { BattleRefusal, parseBattle, planBattle } from './lib/battle.mjs'
import { groupNotes, readGroups } from './lib/groups.mjs'
import { STATE_ROOT } from './lib/project.mjs'
import { webOfRemote } from './lib/tracker.mjs'
import { RecipeRefusal, findRecipe, readRecipe } from './lib/lens.mjs'
import { loadSettings } from './lib/settings.mjs'
import { PlanRefusal, planLenses } from './lib/plan.mjs'
import {
  makeWorktree,
  planWorktree,
  worktreeName,
  WorktreeStop,
} from './lib/worktrees.mjs'

/** @typedef {import('./lib/lens.mjs').LensSpec} Lens */

// The branch's MR is optional: an unreachable GitLab must not hold the review.
const GLAB_TIMEOUT_MS = 20_000
const run = promisify(execFile)

/**
 * @param {string} reason
 * @returns {never}
 */
function refuse(reason) {
  console.log(`REVIEW_REFUSED ${oneLine(reason)}`)
  process.exit(2)
}

const message = (/** @type {unknown} */ error) =>
  error instanceof Error ? error.message : String(error)

/** What a command said on stderr, its first line, else its message. @param {unknown} error */
function firstWords(error) {
  const stderr =
    error && typeof error === 'object' && 'stderr' in error ? String(error.stderr) : ''
  return (
    stderr
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line && !line.startsWith('[glab] Update available')) ??
    message(error).split('\n')[0] ??
    ''
  ).replace(/^(?:fatal|error): /, '')
}

/**
 * git in `cwd`; its stdout trimmed.
 * @param {string} cwd
 * @param {string[]} args
 */
const git = async (cwd, args) =>
  (await run('git', ['-C', cwd, ...args], { maxBuffer: 16 * 1024 * 1024 })).stdout.trim()

/** git's answer, or undefined when it fails. @param {string} cwd @param {string[]} args */
const gitOr = (cwd, args) => git(cwd, args).catch(() => undefined)

/** The commit `revision` names, or undefined. @param {string} cwd @param {string} revision */
const commitOf = (cwd, revision) =>
  gitOr(cwd, ['rev-parse', '--verify', '--quiet', `${revision}^{commit}`])

/**
 * The repository's default branch, as `origin/HEAD` names it, else the
 * first of the usual names that exists.
 * @param {string} project
 */
async function defaultBranch(project) {
  const remote = await gitOr(project, [
    'symbolic-ref',
    '--quiet',
    '--short',
    'refs/remotes/origin/HEAD',
  ])
  if (remote) return remote
  for (const name of ['origin/main', 'origin/master', 'main', 'master']) {
    if (await commitOf(project, name)) return name
  }
  return refuse(`${project} has no default branch: origin/HEAD, main or master`)
}

/**
 * The merge request at `url`, as `glab mr view` reads it, its head commit
 * fetched when the checkout lacks it.
 * @param {string} project
 * @param {string} url
 */
async function mergeRequest(project, url) {
  const glab = process.env.TRANCHANT_GLAB || 'glab'
  let mr
  try {
    // From the project: glab takes the GitLab host from the checkout's remote.
    const { stdout } = await run(glab, ['mr', 'view', url, '-F', 'json'], {
      cwd: project,
      maxBuffer: 16 * 1024 * 1024,
    })
    mr = JSON.parse(stdout)
  } catch (error) {
    return refuse(`glab cannot read ${url}: ${firstWords(error)}`)
  }
  const refs = mr?.diff_refs
  const sha = /^[0-9a-f]{7,64}$/
  if (![refs?.base_sha, refs?.head_sha, refs?.start_sha].every((one) => sha.test(one)))
    refuse(`glab read ${url} without its diff_refs`)
  if (!Number.isInteger(mr.iid)) refuse(`glab read ${url} without its iid`)
  const where = /^https?:\/\/[^/]+\/(.+?)\/-\/merge_requests\/\d+/.exec(
    String(mr.web_url ?? url),
  )
  /** What the last fetch said when it failed: why a missing commit is missing. */
  let fetchWords = ''
  const fetchRef = (/** @type {string} */ ref) =>
    git(project, ['fetch', '--quiet', 'origin', ref]).catch((error) => {
      fetchWords = firstWords(error)
    })
  /** The ref fetched for the head, none when the checkout had it. */
  let fetched
  if (!(await commitOf(project, refs.head_sha))) {
    fetched = refs.head_sha
    await fetchRef(fetched)
    if (!(await commitOf(project, refs.head_sha))) {
      fetched = `merge-requests/${mr.iid}/head`
      await fetchRef(fetched)
    }
  }
  for (const commit of [refs.base_sha, refs.head_sha]) {
    if (!(await commitOf(project, commit)))
      refuse(
        `commit ${commit} of ${url} is not in ${project}${fetchWords ? ` (git fetch: ${fetchWords})` : ''}: its head may be gone (the merge request closed, or its branch deleted), else fetch it first`,
      )
  }
  return {
    read: `glab mr view ${mr.iid} · head ${refs.head_sha.slice(0, 7)}, ${String(mr.source_branch || `!${mr.iid}`)} → ${String(mr.target_branch || refs.base_sha.slice(0, 7))}`,
    fetch: fetched,
    number: mr.iid,
    title: typeof mr.title === 'string' && mr.title.trim() ? mr.title.trim() : url,
    branch: String(mr.source_branch || `!${mr.iid}`),
    base: refs.base_sha,
    headSha: refs.head_sha,
    mr: {
      project: where?.[1] ?? mr.project_id,
      iid: mr.iid,
      url: String(mr.web_url ?? url),
      author: String(mr.author?.username || 'unknown'),
      diffRefs: {
        baseSha: refs.base_sha,
        headSha: refs.head_sha,
        startSha: refs.start_sha,
      },
    },
  }
}

/**
 * The pull request at `url`, as `gh pr view` reads it, `theirs`: its head
 * fetched when the checkout lacks it, the diff from where it left its base.
 * Its findings are not posted on it (format.mjs's postBlocker refuses GitHub).
 * @param {string} project
 * @param {string} url
 */
async function pullRequest(project, url) {
  const gh = process.env.TRANCHANT_GH || 'gh'
  // gh sends its token to the url's host: only the host the checkout's origin is on.
  const origin = await gitOr(project, ['remote', 'get-url', 'origin'])
  const ours = origin ? webOfRemote(origin)?.host : undefined
  const theirs = new URL(url).host.toLowerCase()
  if (ours && ours !== theirs)
    refuse(
      `${url} is on ${theirs}, and ${project}'s origin on ${ours}: review it from its own checkout`,
    )
  let pr
  try {
    const { stdout } = await run(
      gh,
      [
        'pr',
        'view',
        url,
        '--json',
        'number,url,title,headRefName,headRefOid,baseRefName,baseRefOid,author',
      ],
      { cwd: project, maxBuffer: 16 * 1024 * 1024 },
    )
    pr = JSON.parse(stdout)
  } catch (error) {
    return refuse(`gh cannot read ${url}: ${firstWords(error)}`)
  }
  const sha = /^[0-9a-f]{40}$/
  const where = /^https?:\/\/[^/]+\/([^/]+\/[^/]+)\/pull\/(\d+)/.exec(String(pr?.url))
  if (!where || !Number.isInteger(pr.number) || !sha.test(String(pr.headRefOid)))
    refuse(`gh read ${url} without its url, number or head`)
  const head = String(pr.headRefOid)
  /** What the last fetch said when it failed: why a missing commit is missing. */
  let fetchWords = ''
  const fetchRef = (/** @type {string} */ ref) =>
    git(project, ['fetch', '--quiet', 'origin', ref]).catch((error) => {
      fetchWords = firstWords(error)
    })
  /** The ref fetched for the head, none when the checkout had it. */
  let fetched
  if (!(await commitOf(project, head))) {
    fetched = head
    await fetchRef(fetched)
    if (!(await commitOf(project, head))) {
      fetched = `pull/${pr.number}/head`
      await fetchRef(fetched)
    }
  }
  if (!(await commitOf(project, head)))
    refuse(
      `commit ${head} of ${url} is not in ${project}${fetchWords ? ` (git fetch: ${fetchWords})` : ''}: its head may be gone (the pull request closed, or its branch deleted), else fetch it first`,
    )
  // The base branch moved since the PR left it: the diff runs from their merge base, as GitHub shows it.
  // Never from a stale origin/<base>: its merge base would put the base's own commits in the change.
  const baseTip = String(pr.baseRefOid)
  if (!sha.test(baseTip)) refuse(`gh read ${url} without its base commit`)
  if (!(await commitOf(project, baseTip))) await fetchRef(baseTip)
  const base = (await commitOf(project, baseTip))
    ? await gitOr(project, ['merge-base', baseTip, head])
    : undefined
  if (!base)
    refuse(
      `the base of ${url} (${pr.baseRefName}) is not in ${project}${fetchWords ? ` (git fetch: ${fetchWords})` : ''}: fetch it first`,
    )
  return {
    read: `gh pr view ${pr.number} · head ${head.slice(0, 7)}, ${String(pr.headRefName || `#${pr.number}`)} → ${String(pr.baseRefName || baseTip.slice(0, 7))}`,
    fetch: fetched,
    number: pr.number,
    title: typeof pr.title === 'string' && pr.title.trim() ? pr.title.trim() : url,
    branch: String(pr.headRefName || `#${pr.number}`),
    base,
    headSha: head,
    mr: {
      forge: /** @type {const} */ ('github'),
      project: where?.[1] ?? '',
      iid: pr.number,
      url: String(pr.url),
      author: String(pr.author?.login || 'unknown'),
    },
  }
}

/** Says on stderr why the branch's review has no MR to post on. @param {string} reason */
function skip(reason) {
  console.error(`no merge request to post on: ${oneLine(reason)}`)
  return undefined
}

/**
 * The open merge request whose source branch is `branch`, as `glab mr view`
 * reads it; undefined, with the reason on stderr, when there is none or glab
 * cannot say: the review then goes on without it.
 * @param {string} project
 * @param {string} branch
 */
async function branchMergeRequest(project, branch) {
  const glab = process.env.TRANCHANT_GLAB || 'glab'
  if (branch === 'HEAD') return skip('HEAD is detached')
  // GitLab knows the branch by its own name, not by the remote's ref.
  const name = branch.replace(/^origin\//, '')
  let mr
  try {
    // From the project: glab takes the GitLab host from the checkout's remote.
    const { stdout } = await run(glab, ['mr', 'view', name, '-F', 'json'], {
      cwd: project,
      maxBuffer: 16 * 1024 * 1024,
      timeout: GLAB_TIMEOUT_MS,
    })
    mr = JSON.parse(stdout)
  } catch (error) {
    const killed = error && typeof error === 'object' && 'killed' in error && error.killed
    return skip(
      killed
        ? `glab did not answer for ${branch} within ${GLAB_TIMEOUT_MS / 1000} s`
        : `glab cannot say for ${branch}: ${firstWords(error)}`,
    )
  }
  if (mr?.state !== 'opened') return skip(`the merge request of ${branch} is not open`)
  if (mr.source_branch !== name)
    return skip(`glab answered the merge request of ${mr?.source_branch}`)
  const refs = mr.diff_refs
  const sha = /^[0-9a-f]{7,64}$/
  if (
    !Number.isInteger(mr.iid) ||
    typeof mr.web_url !== 'string' ||
    !/^https?:\/\//.test(mr.web_url) ||
    ![refs?.base_sha, refs?.head_sha, refs?.start_sha].every((one) => sha.test(one))
  )
    return skip(
      `glab read the merge request of ${branch} without its iid, url or diff_refs`,
    )
  // The diff runs from the MR's base: a checkout behind the target branch lacks it.
  if (!(await commitOf(project, refs.base_sha))) {
    await git(project, ['fetch', '--quiet', 'origin', refs.base_sha]).catch(() => {})
    if (!(await commitOf(project, refs.base_sha)))
      return skip(`commit ${refs.base_sha}, the base of !${mr.iid}, is not in ${project}`)
  }
  const where = /^https?:\/\/[^/]+\/(.+?)\/-\/merge_requests\/\d+/.exec(mr.web_url)
  return {
    project: where?.[1] ?? mr.project_id,
    iid: mr.iid,
    url: mr.web_url,
    author: String(mr.author?.username || 'unknown'),
    diffRefs: {
      baseSha: refs.base_sha,
      headSha: refs.head_sha,
      startSha: refs.start_sha,
    },
  }
}

/**
 * The branch to review against the default branch: `given`, else the
 * current one; with its open merge request, when it has one.
 * @param {string} project
 * @param {string | undefined} given
 */
async function branchChange(project, given) {
  const branch =
    given ??
    ((await gitOr(project, ['symbolic-ref', '--quiet', '--short', 'HEAD'])) || 'HEAD')
  const headSha = await commitOf(project, branch)
  if (!headSha) return refuse(`${branch} is not a branch or a commit of ${project}`)
  const base = await defaultBranch(project)
  const mr = await branchMergeRequest(project, branch)
  return { title: branch, branch, base, headSha, ...(mr && { mr }) }
}

let parsed
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: {
      recipe: { type: 'string' },
      group: { type: 'string' },
      'no-group': { type: 'boolean' },
      battle: { type: 'string' },
      start: { type: 'boolean' },
      'no-start': { type: 'boolean' },
      again: { type: 'boolean' },
      replace: { type: 'boolean' },
    },
  })
} catch (error) {
  refuse(message(error))
}
const { values, positionals } = parsed
if (positionals.length > 1) refuse('give one branch or merge request url at most')
const [target] = positionals
if (target?.startsWith('-')) refuse(`${target} is not a branch or a merge request url`)
if (values.start && values['no-start']) refuse('give --start or --no-start, not both')
if (values.again && values.replace) refuse('give --again or --replace, not both')
if ((values.again || values.replace) && !(target && /^https?:\/\//.test(target)))
  refuse(`--${values.again ? 'again' : 'replace'} goes with a merge request url`)
if (values.recipe !== undefined && values.group !== undefined)
  refuse("give --recipe or --group, not both: a run's own recipe runs whole")
if (values['no-group'] && values.group !== undefined)
  refuse('give --group or --no-group, not both')
if (
  values.battle !== undefined &&
  (values.recipe !== undefined || values.group !== undefined)
)
  refuse('give --battle alone: it runs its two groups, no --recipe nor --group')
/** @type {import('./lib/battle.mjs').Battle | undefined} */
let battle
try {
  if (values.battle !== undefined) battle = parseBattle(values.battle)
} catch (error) {
  if (!(error instanceof BattleRefusal)) throw error
  refuse(error.message)
}
if (values.group !== undefined && !LENS_NAME.test(values.group))
  refuse(`${values.group} is not a group name: letters, digits, - and _ only`)

const cwd = process.cwd()
const top = await gitOr(cwd, ['rev-parse', '--show-toplevel'])
if (!top) refuse(`${cwd} is not in a git repository`)
const project = path.resolve(top)
const { values: settings, problem } = await loadSettings()
// Read as none, as the server does: the review still runs, on the defaults.
if (problem) console.error(`settings: ${oneLine(problem)}`)
const theirs = target !== undefined && /^https?:\/\//.test(target)
const change = !theirs
  ? await branchChange(project, target)
  : /^https?:\/\/[^/]+\/[^/]+\/[^/]+\/pull\/\d+/.test(target)
    ? await pullRequest(project, target)
    : await mergeRequest(project, target)
// Read at BASE when it is the project's: the change cannot rewrite the lenses that review it.
const recipe = await findRecipe({
  ...(values.recipe && { flag: path.resolve(cwd, values.recipe) }),
  project,
  base: change.base,
  settings: settings.recipe,
})
const recipeName =
  recipe.from === 'project' ? `${change.base}:${recipe.file}` : recipe.file
/** @type {Lens[]} */
const lenses = await readRecipe(recipe).then(
  (read) => read.lenses,
  (error) => {
    if (!(error instanceof RecipeRefusal)) throw error
    return refuse(`recipe ${recipeName}: ${error.message}`)
  },
)
// The server's range: the MR's own refs, else what reached the head since the base.
const range = theirs
  ? `${change.base}..${change.headSha}`
  : `${change.base}...${change.headSha}`
// The flag, then the project's default group; a run's own recipe runs whole.
const groups = values.recipe === undefined ? await readGroups(project) : undefined
const groupName =
  battle || values['no-group'] ? undefined : (values.group ?? groups?.groups.default)
if (groups?.problem) {
  if (values.group !== undefined) refuse(`group ${values.group}: ${groups.problem}`)
  if (battle) refuse(`groups: ${groups.problem}`)
  // Read as none: the review runs every lens that is on, said.
  console.error(`groups: ${oneLine(groups.problem)}`)
}
// A global group hidden, a default gone: said, as the page says them.
for (const line of groups?.notes ?? []) console.error(`groups: ${oneLine(line)}`)
const group = groupName
  ? groups?.groups.groups.find((one) => one.name === groupName)
  : undefined
if (values.group !== undefined && !group) {
  const names = groups?.groups.groups.map((one) => one.name) ?? []
  refuse(
    `no group ${values.group} (Settings › Lenses › Groups): ${names.length ? names.join(', ') : 'none yet'}`,
  )
}
// The flag, then the settings: a review waiting to start plans every lens the page can turn on.
// A battle waits for Start the battle, but with --start.
const wait = values['no-start']
  ? 'flag'
  : values.start
    ? undefined
    : battle
      ? 'battle'
      : !settings.startReview
        ? 'setting'
        : undefined
const battlePlan = battle
  ? await planBattle({
      project,
      range,
      recipe: lenses,
      values: settings,
      groups: groups?.groups.groups ?? [],
      battle,
    }).catch((error) => {
      if (error instanceof BattleRefusal || error instanceof PlanRefusal)
        return refuse(error.message)
      throw error
    })
  : undefined
const planned = battlePlan
  ? { ...battlePlan, applied: battlePlan.lenses, others: [], inForce: 1, missing: [] }
  : await planLenses({
      project,
      range,
      recipe: lenses,
      own: values.recipe !== undefined,
      values: settings,
      all: wait !== undefined,
      ...(group && { group: group.lenses }),
    }).catch((error) => {
      if (error instanceof PlanRefusal) return refuse(error.message)
      throw error
    })
for (const one of planned.problems)
  console.error(`lens ${one.name} (${one.scope}) not run: ${oneLine(one.problem)}`)
if (!planned.changed.length)
  refuse(`${change.branch} has no change against ${change.base}`)
const { applied, others } = planned
const runsProcess = !!group?.process && settings.runProcesses
if (group?.process && !settings.runProcesses)
  console.error(
    `group: ${group.name}'s process does not run, runProcesses is off in the settings: its lenses run alone`,
  )
// Said by every review of the group until one runs: lenses.mjs then forgets them.
const notes =
  battlePlan?.notes ??
  (group ? groupNotes(group.name, group.removed ?? [], planned.missing) : [])
if (!applied.length && !runsProcess && !(wait && others.some((lens) => lens.files)))
  refuse(
    group
      ? !planned.inForce
        ? `group ${group.name} has no lens that can run (Settings › Lenses › Groups)${notes.length ? `: ${notes.join('; ')}` : ''}`
        : `no lens of group ${group.name} applies to the change's files`
      : !planned.inForce
        ? 'every lens is turned off in the settings (Settings › Lenses)'
        : "no lens of the recipe applies to the change's files",
  )
for (const note of notes) console.error(`group: ${oneLine(note)}`)

/** The request's worktree, once planned and made: the last step before the envelope. */
let worktree
if ('number' in change) {
  try {
    const place = await planWorktree({
      checkout: project,
      // The url's path, as the home names it; GitLab's numeric id when the url gives none.
      name: worktreeName(String(change.mr.project ?? ''), change.number),
      url: change.mr.url,
      headSha: change.headSha,
      again: values.again,
      replace: values.replace,
    })
    worktree = await makeWorktree(project, place, change.headSha)
  } catch (error) {
    if (error instanceof WorktreeStop) refuse(error.message)
    refuse(message(error))
  }
}

const id = randomUUID()
const envelope = {
  version: REVIEW_VERSION,
  id,
  createdAt: new Date().toISOString(),
  // The worktree's: the reviewers read it, a fix lands in it.
  project: worktree ?? project,
  ...(worktree && { checkout: project }),
  branch: change.branch,
  base: change.base,
  headSha: change.headSha,
  ownership: theirs ? 'theirs' : 'ours',
  // reviewing once lenses.mjs built every lens; refused when one cannot be.
  status: 'preparing',
  verify: true,
  title: change.title,
  ...('mr' in change && { mr: change.mr }),
  ...(worktree &&
    'read' in change && {
      preparation: [
        { step: 'read', detail: change.read },
        {
          step: 'fetch',
          detail: change.fetch
            ? `git fetch origin ${change.fetch}`
            : 'already in the checkout',
        },
        {
          step: 'worktree',
          detail: `git worktree add --detach ${worktree} ${change.headSha.slice(0, 7)}`,
        },
      ],
    }),
  // Blank until the summary agent writes them (summarize.mjs); the page hides the section meanwhile.
  summary: '',
  strengths: [],
  findings: [],
}
const inbox = path.join(STATE_ROOT, 'inbox')
await mkdir(inbox, { recursive: true })
const file = path.join(inbox, `${id}.json`)
await writeFile(file, `${JSON.stringify(envelope, null, 2)}\n`)
const plan = path.join(inbox, `${id}.plan.json`)
await writeFile(
  plan,
  `${JSON.stringify(
    {
      recipe,
      // How many files each reads: the ready screen's while the review waits, review.json's once it runs.
      lenses: applied,
      ...(values.recipe && { own: true }),
      ...(group && { group: group.name }),
      ...(runsProcess && { process: group.process }),
      ...(battle && { battle }),
      ...(notes.length && { notes }),
      ...(group?.removed && { removed: group.removed }),
      ...(wait && { wait, changed: planned.changed.length, others }),
    },
    null,
    2,
  )}\n`,
)
console.log(`INBOX ${file}`)
console.log(`PLAN ${plan}`)
