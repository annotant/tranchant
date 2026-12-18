<h1 align="center">Tranchant</h1>

<p align="center">
  <strong>Settle a code review, one finding at a time, from a page.</strong><br>
  A <a href="https://claude.com/claude-code">Claude Code</a> plugin that turns a review's
  findings into fixes on your working tree, or comments on a merge request, yours or someone else's.
</p>

<p align="center">
  <a href="https://annotant.github.io/tranchant/">Website</a> ·
  <a href="https://annotant.github.io/tranchant/docs/">Docs</a> ·
  <a href="https://annotant.keveun.net/">Annotant</a>, its sibling
</p>

<p align="center">
  <a href="https://github.com/annotant/tranchant/actions/workflows/ci.yml"><img src="https://github.com/annotant/tranchant/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/annotant/tranchant/actions/workflows/codeql.yml"><img src="https://github.com/annotant/tranchant/actions/workflows/codeql.yml/badge.svg" alt="CodeQL"></a>
  <a href="https://scorecard.dev/viewer/?uri=github.com/annotant/tranchant"><img src="https://api.scorecard.dev/projects/github.com/annotant/tranchant/badge" alt="OpenSSF Scorecard"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT"></a>
</p>

---

A review produces findings. Tranchant shows each one on a page: the excerpt,
the exact spot that is wrong, a note on why, and when the flow needs proving, a
diagram. You decide, finding by finding or in one go: fix it here, post it on
the MR, drop it, or come back later. One background agent per fix makes the
change on your working tree and reports under the finding; a post lands on the
MR as a positioned discussion. Reply when an agent asks; stop it when it goes
wrong.

## How it works

- **The page** is served by a small local server that the plugin starts when
  you open a review, for the session's life. No server, no page: nothing runs
  when Claude is not watching.
- **Nothing is installed in the reviewed repository.** A review lives in
  `~/.cache/tranchant/<project>/reviews/<id>/`: the review file its producer
  wrote, your decisions, and the agents' steps. See
  [the review file](docs/review-file.md).
- **Tranchant reviews, or a producer does.** `/tranchant review` opens the
  page at once and runs the reviewers in the background: one agent that
  summarizes the change and what it does well, one agent per lens
  of a recipe, then a verifier on each finding as it lands, which confirms,
  corrects or removes it. Unverified findings show dimmed. A producer of
  your own works too: any tool that writes the review file. A review
  can also open before its findings: the producer opens it `reviewing`, the
  page shows it in progress, and each finding appears as the producer adds
  it, until it marks the review complete.
- **Ours or theirs.** On your own branch, a finding is fixed in place, with
  the context you add; when the branch already has an open MR, you can post
  a finding on it instead, as a question for whoever reviews it or a note to
  keep. On someone else's MR, a finding becomes a comment you approve as
  written or edit first; you can still fix it locally when you checked their
  branch out.
- **One shot, or piece by piece.** Fix or post everything, only the
  findings safe to auto-fix, or a selection. A batch is one request; each
  finding keeps its own state.
- **No session waits on another.** The plugin's hooks read the server and
  start each fix's agent at once, in the background, with no model turn.
  Three agents run at a time (or as many as the Settings say); the next starts when one ends. Each agent takes
  a per-file lock before every write, so two agents never edit the same file
  at once, and Bash commands that write files are refused.

## What the review looks at

`/tranchant review` runs the review itself, in the background: one reviewer
agent per lens of a recipe, each reading the change's diff and the files it
needs, then a verifier per finding as they land, and the page fills while
they run. The default recipe targets web front ends: React, Vue, Svelte or
plain TypeScript and HTML, and follows them to the server they call. Its
lenses live in `agents/review/`, one prompt each:

| Lens            | Looks for                                                                                                                            |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `correctness`   | State and effects (stale closures, missing cleanup), lifecycle, async races, stale data after a mutation, loading and error states, event handling |
| `types`         | `any` and unsafe casts that hide a defect, missing narrowing, nullability, unions that are not exhaustive, public types that leak internals |
| `accessibility` | Semantics, keyboard reachability, focus management, labels and names, contrast and motion through the project's own tokens            |
| `performance`   | The whole chain, from the screen to the server and its data: render churn, memoisation misuse, import weight, layout thrash, unbounded lists, request storms, N+1 queries, unbounded queries, oversized payloads |
| `security`      | HTML injection (`innerHTML` and its framework equivalents), URL and link handling, secrets in client code, unsafe deserialisation       |
| `tests`         | What the change should test and does not, assertions that cannot fail, flaky patterns, tests that test the mock                        |
| `conventions`   | The project's own conventions, read from its `CLAUDE.md`, its lint and formatter configuration and the patterns its code already uses   |
| `bugs`          | Every file of the change, the code included, front end and server alike: logic, error handling, inputs, configuration, breaking changes |
| `silent-failures` | Errors swallowed, catch-alls, misleading messages, failures with no trace, fallbacks that hide a broken dependency, error branches never reached |
| `docs`          | Comments and documentation against what the code, its dependencies and its server do: wrong or stale comments, setup steps that do not work, settings left undocumented |

A finding is a defect or a real risk, never a style nit the project's own
tooling does not ask for, and never a rule from outside the project: the
lenses review a change against the project's conventions and general
front-end knowledge, not against one organisation's rulebook. Each finding
is anchored on its line with an excerpt and marks on the exact spots, worded
as a problem, why it matters and a fix, with the comment to post when the
change is someone else's, or when it is yours with an MR and the finding is
worth posting.

The summary agent (`agents/review/summary.md`) starts first and writes what
the change does, its Change Map (API surface, data and migrations, flags and
configuration, shared state) and its strengths: the page shows them above the
findings while the lenses still run.

The verifier (`agents/review/verifier.md`) re-reads the code behind every
finding, checks the anchor and the claim, removes what it cannot confirm,
merges the duplicates the lenses report on the same defect, and keeps
precision over recall.

The recipe (`agents/review/recipe.json`) maps each lens to the path globs it
applies to (`*.tsx`, `*.ts`, `*.jsx`, `*.js`, `*.vue`, `*.svelte`, `*.css`,
`*.scss`, `*.html`); `performance` and `silent-failures` add the server's
code, and `bugs` and `docs` read every file. Every lens follows the
execution chain past the changed lines: the server route a request reaches,
and the dependencies in `node_modules` at the version the lockfile installs,
whose source settles how a library behaves.
`--recipe <path>` runs your own, in the same shape.

Beside the recipe's lenses, **Settings › Lenses** adds a team's reviewer as
a lens of its own: a plugin's skill, agent or command, or a file, typed or picked
with **Browse…** (the installed plugins', the project's and `~/.claude`'s
skills, agents and commands, and a file browser limited to the project,
`~/.claude/` and the plugins' folders, names only: check several there,
Shift-click for a range, to add them at once, one row each); a glob
(`.claude/agents/*-review.md`) adds every file it matches, listed first to
check and rename, one cleaning agent each. A command
(`pr-review-toolkit:review-pr`), or an agent that starts agents it names, is
read first with no agent: Tranchant lists the agents it starts to add
instead, under it among a glob's matches. Typed whole, where that read finds
none (a
skill that starts its reviewers in prose, a plugin not installed, agents
written in the command itself), the cleaning agent decides: one review
becomes one lens; a whole process lists the reviewers it starts, files or
instructions written inline, one checkbox each. A cleaning agent
reads it once and writes the lens Tranchant runs, its review kept and its
orchestration, output format, posting and questions left out, with
added instructions (the files it takes, its topics, its buckets) the user can
edit; the page shows what it removed and added before the lens is used. A
lens is **global** (every project, Import a review's default) or **local** (this project), always in
`~/.config/tranchant/`, never in the repository; a local lens wins over a
global one of the same name, which wins over the recipe's. Each
`/tranchant review` hashes again the source of every added lens it runs and
cleans the changed ones first, keeping the rules the user edited, unless the
change under review is what changed it; a cleaning that fails runs the
lens's last version and says so. `/tranchant import` does the same
from the terminal. Settings › Lenses names where each lens comes from
(built-in, picked up from an agent, a skill or a command, or custom from a
checklist) and filters them by name, origin and finding kind. See [the settings file](docs/settings.md#the-lenses-you-add).

## Install

Requires Claude Code 2.1.287 or later (its mods), Node.js 22.12 or later,
and `glab` logged in when you post on GitLab. Before Claude Code 2.1.326,
the tokens each agent spent are recorded from its last turn only, marked
partial. A group's process (the settings' `runProcesses`) needs Claude Code
2.1.332 or later, the version a process review was run on end to end.

For the app alone, `npm install -g tranchant` is all there is to install:
see [Tranchant as an app](#tranchant-as-an-app). For `/tranchant` in your
Claude Code sessions, install the plugin, straight from GitHub, no clone
needed:

```sh
claude plugin marketplace add annotant/tranchant#stable
claude plugin install tranchant@tranchant
```

Or, inside a session: `/plugin marketplace add annotant/tranchant#stable`,
then `/plugin install tranchant@tranchant`.

The `stable` branch holds the released versions; `main` is where development
happens and does not work without a build. Get new versions with `claude
plugin marketplace update tranchant`, or turn on auto-update for the
marketplace in `/plugin`; the [changelog](CHANGELOG.md) lists what each brings.

Each [release](https://github.com/annotant/tranchant/releases) carries the
plugin archive and its signed provenance (`tranchant-x.y.z.intoto.jsonl`): the
Release workflow built it from a verified commit of `main` and its built page.
Check it with
`gh attestation verify tranchant-x.y.z.tar.gz -R annotant/tranchant --signer-workflow annotant/tranchant/.github/workflows/release.yml`,
adding `--bundle tranchant-x.y.z.intoto.jsonl` to use the attached file.

The page is served on 127.0.0.1 only, under a strict content security
policy: it loads nothing from the network, and an SVG a review carries cannot
run script.

## Use

```
/tranchant                            # the project's open PRs/MRs to review (gh or glab), the one picked reviewed from here
/tranchant review                     # review the current branch (and its open MR), findings streamed to the page
/tranchant review feature/cart        # another branch, against the default branch
/tranchant review <merge request url> # someone else's MR, read with glab
/tranchant review <pull request url>  # someone else's PR, read with gh (its findings are not posted on it yet)
/tranchant review ../other-repo       # another repository, at its current branch
/tranchant import [<source>] [--to local|global]   # a team's review read by an agent: a lens, lenses to pick, or a group run as written, shown before it is added
/tranchant import <source> --to local|global --process   # read as a review in stages, run as written by a group of its own
/tranchant comments                   # the unresolved review threads of the current branch's PR/MR
/tranchant comments <PR or MR url>    # those of another one
/tranchant <review.json>              # import a review and open its page
/tranchant status                     # what is running
/tranchant stop                       # stop the server and every agent
```

### Tranchant as an app

`tranchant`, in a terminal, opens the home of the folder's project in your
browser without a Claude Code session: its open pull or merge requests,
filtered to those assigned to you or your own, and for the one you pick,
Start the review, Open the review or Bring its threads in. Before Start, its
**Lenses** select picks every lens that is on or one of your groups, and
says what the review should spend, from the project's past reviews. It opens on what
it checks first: who you are on the forge, where you are, what it lists;
a check that fails stops there, with its fix. Outside a project it opens on
**Your projects**: the projects `gh` and `glab` reach, your favorites first
(a star adds one, kept in `projects.json` beside your settings), then the
pull or merge requests assigned to you, or yours, across them; a project
picked opens its list; one with no checkout on this machine asks once for
one: a folder of yours (its origin checked), or a partial clone into
Tranchant's cache, removed after 30 days with no review (Checkouts and
cache lists them, with Clean now). Each pick runs in a background Claude
Code session of the project's checkout, on your own login, and its review
opens in the app's page; a Claude Code with no background sessions gets a
terminal running `claude` on that command instead. `tranchant` again opens
the same app; `tranchant stop` ends it, and it ends on its own after 30
minutes with no page open.

Install the app from npm, or run it once with `npx tranchant`:

```sh
npm install -g tranchant
```

The package is the whole app: its server, its page, and the plugin its
background sessions load (`claude --bg --plugin-dir`, which wins over a
plugin Claude Code installed). Nothing else is installed: no plugin is
needed to open the app, browse your projects, list their requests or change
the settings, and a review needs only Claude Code itself. The app's version
is the package's; a plugin installed in Claude Code, for `/tranchant` in a
session, never decides which app runs, and both read the same reviews.

`tranchant update` installs the latest package, restarts every running app
on it where its page already is, then brings a plugin Claude Code installed
to the same release; the page offers **Update** when npm has a newer one.
A background session started by the app's previous version is replaced once
it is free, never handed a review meanwhile. `tranchant --version` names the
app's version and, apart, the plugin Claude Code has; `tranchant --help`
gives the usage. The Release workflow publishes the package with every
release, with provenance.

To try the app from a clone of this repository, its own code rather than
the release (macOS and Linux, Node.js 22.12 or later):

```sh
git clone https://github.com/annotant/tranchant && cd tranchant
npm ci
npm run app:link      # builds the page, writes tranchant-dev into ~/.local/bin
tranchant-dev         # in a folder of a project, or anywhere for your projects
npm run app:unlink    # removes it when you are done
```

`tranchant-dev` always runs the clone, its background sessions on the
clone's plugin, and leaves an installed `tranchant` as it is (`--dir <folder>`
writes it elsewhere; it says when that folder is not on your `PATH`). After a
`git pull`, `npm run build` is enough. Both commands share your reviews: in a
project, `tranchant stop` the one that runs before opening the other.

`/tranchant review` takes `--recipe <file>` to use your own lenses instead of
the plugin's front-end ones ([what the review looks at](#what-the-review-looks-at)),
`--group <name>` to run one of your groups of lenses (Settings ›
Lenses › Groups: a backend set and a frontend one, or A and B to compare,
each lens running whatever its switch, and no lens outside it; a group is
the project's, or global and offered in every project; `--no-group` runs
every lens that is on, the project's default group left aside), `--battle <A,B>` to run two groups
on the same change at once and compare them ([a battle
review](docs/review-file.md#a-battle-review)),
and `--no-start` to build the lenses and wait: the page shows what will run, a
switch on each lens for this review, and **Start the review** (Settings' **Start
the review by itself**, on by default, does the same for every review when off;
`--start` overrides it for one run).
While it runs, the page's progress panel has **Pause** (no new agent starts;
**Pause now** ends those at work, which run again on **Resume**) and **Stop
the review** (confirmed inline; no Resume, the findings stay to settle), then
**Reset the review**, back to **Start the review** with the lenses it ran on and
no finding left. Pause and Stop never touch a fix, a discussion or a post
under way; Reset is refused until they end.
A lens whose globs the change does not touch is skipped. Three review agents
run at a time (the Settings say how many); nothing is written in the reviewed working tree (a merge
request's head is fetched when the checkout lacks it). On a branch, `glab`
looks for the branch's open MR: found, the page offers posting next to
fixing; not found, or `glab` missing or logged out, the review goes on with
fixes only.

`/tranchant comments` brings back what your reviewers said: each unresolved
review thread of your pull request (`gh`) or merge request (`glab`) becomes a
finding on its line, with the reviewer's comment, its replies and a link to
it; a thread whose line moved since sits on its file's header, with the line
it was on. **Fix now** hands the comment to an agent, as its brief; **Reply
on the thread** writes your answer there, prefilled after a fix with what
changed, and **Resolve the thread once replied** is yours to tick. Run it
again after new comments: the page refreshes, your decisions kept. Resolved
threads are not imported; a merge request's discussions on no file are
listed in the summary.

In the page:

- **The diff** of the change is the main view, every finding a marker on
  its line, the code highlighted (TypeScript, JavaScript and JSON), the
  lines around each hunk a click away; **List**
  shows them by bucket (by disposition in a process review) and topic instead, and is what
  you get when the diff cannot be computed (no repository, commits not
  fetched).
- **Fix now** applies the finding to the working tree. Add context first when
  the fix needs a choice the agent cannot make.
- **Post as written** / **Edit & post** put the comment on the MR, as suggested or
  as you rewrote it. The author sees your name: the comment is posted with
  your `glab` login. On your own branch with an MR, **Post a comment** opens
  the comment to write or edit first, prefilled from its problem and fix when the
  finding has no comment; it is disabled until the MR's head is the commit reviewed (push your
  branch, then review again).
- **Open an issue** moves a finding that is real but not for this change
  (too big, out of scope, someone else's code) to the project's own tracker,
  GitHub with your `gh` login or GitLab with your `glab` login, whichever the
  checkout's `origin` is on (another forge has none: the action is then off,
  and says why). The issue opens prefilled from its title,
  problem, why, fix, anchor (linked to the file) and excerpt, to edit before
  it is created; the finding is then settled, with the issue's link.
- **Drop** records why the finding is wrong or intentional; **Skip** defers
  it.
- **Discuss** opens a thread under the finding when you doubt it or its fix:
  ask ("is this really reachable?", "what about doing X instead?"), or pick
  a suggested question, and an agent answers from the code, which it reads
  and never changes; its current step shows while it works. Enter sends,
  Shift+Enter breaks the line. Its answer may propose another fix, a comment
  or a reason to drop: **Fix with this**, **Post this** (the comment opens
  in place, to edit before it posts) or **Drop with this reason** turn it
  into a decision in one click. A discussion decides nothing; it survives a
  reload, a finding that has one shows its count in the diff and the list,
  and it reads as it stands once the finding is settled. On a finding from
  `/tranchant comments`, **Change** asks for a change instead ("go ahead",
  "also cover the empty case"): an agent makes it in the working tree with
  the whole discussion in hand, as a fix does (file locks, **Stop**), its
  current step, its questions and what it changed (**View changes**) in the
  thread; ask again for the next change, even once the finding is fixed.
- The bar at the top selects every finding, a group (To do, Safe to
  auto-fix, and in a process review each of its dispositions) or none,
  then applies one action to the selection (**Issue**
  opens one issue per finding, as drafted); Post all to do posts every open
  finding at once.
- **The tokens chip** in the header (`2.90M tokens`) sums what every agent
  of the review spent, its fixes, discussions and cleanings included, and
  what a reset removed: `so far` while one works, `paused` while
  the review is paused and nothing runs, `at least` when one did not report its figure or only a last reading. It opens the
  **Tokens** screen: by agent kind (agents, tokens, their share, the four
  counts and the models), and by lens (its reviewer's and its verifiers'
  tokens, what it found, confirmed, dropped and settled, its tokens per
  confirmed finding, **nothing confirmed** marked); a lens's name opens its
  reviewer's report.
- **Metrics**, beside it, opens the project's reviews: what each spent,
  stacked by agent kind, and per lens what it cost for what it found
  (findings landed, confirmed, kept, tokens per kept finding, **kept
  nothing** marked), with what the verifiers spent; by group and over the
  last 10, 20 or 30 reviews.
- A finding's **Run** section says what it cost: each run's tokens
  (`run-2 · opus · Fixed · 182k tokens`), a line for its verification and
  one for its discussion, and the finding's sum under them (`at least` when
  one did not report). Its header says nothing of it.

Nothing is committed or pushed: the fixes wait in your working tree for
your review.

### Settings

The gear next to the theme toggle opens **Settings**, every option of
Tranchant in one page, the same from a review and from the app. A side menu
groups them in four categories, **Display**, **Agents**, **Review** and
**Forge**, each with its count and a dot when one of its options differs
from its default, and **Find a setting** searches every label and help at
once; a narrow window turns the menu into a row. Each option shows its
value, its default, one line on what it does and a **Reset**: the theme, the view and the summary a
review opens with; the model of the fix agents, the reviewers and the
verifiers (the session's by default), how many fix agents and review
agents run at a time and the terminal the app opens Claude Code in; the default recipe of `/tranchant review` and, in
**Settings › Lenses**, every lens one by one (the recipe's and those added,
turned on or off, their models (Auto-detect, the default of a lens added: the
model its source's frontmatter names, else the session's), their settings,
what each reviewer reads);
the CLI that lists the requests, opens issues and posts (`glab`, `gh`, or
whichever the remote names; no choice while only the one the remote asks for
is logged in), whether each CLI is logged in, and the account it posts as.
From the app, the lenses and groups are counted, and changed from a review. A change applies to the next
agent, review or post, never to an agent already running. The settings are
kept in `~/.config/tranchant/settings.json` (`$XDG_CONFIG_HOME/tranchant/settings.json`
when the variable is set), one file for every review on the machine; an option an environment variable sets
(`TRANCHANT_MODEL`) shows read-only, the variable named. See
[the settings file](docs/settings.md).

## Troubleshooting

- The page shows "checkout moved": the branch's HEAD is not the one reviewed.
  Fixes still run on the current files; re-run the review when in doubt.
- A post fails with "line not in diff": the MR changed since the review.
  Re-run the review on the new version.
- An agent shows no progress: `/tranchant status` names it; `/tranchant
stop` ends everything.

## Contributing

Bug reports, ideas and pull requests are welcome: see
[CONTRIBUTING.md](CONTRIBUTING.md). Report vulnerabilities privately, as
[SECURITY.md](SECURITY.md) describes.

## License

[MIT](LICENSE).
