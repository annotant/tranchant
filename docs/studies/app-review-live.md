# Study: the app runs a review with no `/tranchant` to see

The outcome of [#234](https://github.com/annotant/tranchant/issues/234):
how the app (`tranchant`, `home.mjs --standalone`) runs a review it is asked
for with no terminal and no typed command, and shows it live in its own
page. The session flow (`/tranchant review` typed in a session) does what it
does today: pieces 3 and 4 add to it (a file, a line, a base for the page)
without changing it, and piece 5, which releases every review waiting on a
cleaning and takes a session's queues in turn, is an issue of its own. This
page records decisions; [the review file](../review-file.md)
and [the settings](../settings.md) stay the reference for what the code
does.

## Where the code stands

Read against the code at 0.12.0 (`4f60414`) and Claude Code 2.1.348:

- **A pick goes out as a line or as a terminal.** `home.mjs` `handOn`: from
  a session, `REVIEW <url>` (or `COMMENTS`, `OPEN`) on stdout, which
  `serveHome` in `hooks/register.ts` reads, as the process that spawned
  `home.mjs`, and hands to `fromHome` → `startReview(…, project, …)`.
  Standalone, `openTerminal` runs `claude '/tranchant review <url>'` in the
  checkout, `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` removed: an
  interactive session leaves such a key unused anyway, while an
  `apiKeyHelper` in the settings would bill the API there too, as the
  background session below did. A second pick of the same request is refused
  for `PICK_MS` (30 seconds), in `home.mjs` and in `HomeView.tsx`.
- **The hooks read only the processes they start.** The mod reads a
  process's lines through `$.process.spawn`; the app is started by `app.mjs`,
  so no session can read its stdout. A session can still reach out:
  `$.http.fetch` and its stream, `$.fs.read`, and `$.process.spawn` of a
  script of ours that prints lines.
- **The session is the host, not the skill.** In it, `/tranchant` is a
  `command.run` with no model turn. It runs `prepare.mjs`, then `server.mjs`
  on a port of its own, whose stdout carries the page's actions (`FIX`,
  `STOP`, `DROPPED`, `SKIPPED`, `DISCUSS`, `PAUSE`, `PAUSE_NOW`, `RESUME`,
  `HALT`, `RESET`, `START`, `BUILD`, `CLEAN`, `LANDED`) to `onLine`. It starts
  the agents as types of the plugin, whose settings hooks run `hook.mjs`
  around their tools (the mod's `tool.call` guards only a process runner's
  children), and keeps their usage (`turn.complete`, `turn.step`).
  `$.state` (`workers`, `reviewRuns`, `reviewAgents`) lives and dies with the
  session.
- **A review's server lives as long as its session.** `startServing` calls
  `serve(…, true)` for every review, which opens a browser tab on `READY`;
  only `rearm`, after a reload, serves one again without a tab. Nothing ends
  a `server.mjs` before `/tranchant stop` or the session's end.
- **The page talks to its server by absolute paths.** The shell loads
  `/page.js` (`lib/page.mjs`), and `page/src/api.ts` calls `/api/review`,
  `/api/events` (SSE), `/api/decisions`… The shell refuses framing
  (`frame-ancestors 'none'`). `server.mjs` checks Origin and Host; the home
  also asks `x-tranchant` on `/api/home*`.
- **Claude Code has background sessions.** `claude --bg <prompt>` starts an
  interactive session with no terminal and prints its id. `claude attach
  <id>` opens it in a terminal, `claude logs` prints its screen, `claude
  stop` ends it and keeps its conversation. `claude agents --json` lists
  every session with `cwd`, `kind` (`background`) and `state` (`blocked`,
  `done`). Checked live in this study, on macOS:
  - the plugin's mod loads there: `session.start` registered
    `mcp__tranchant__open`, which answered `/tranchant status`, and the
    session's status went back to `idle`, ready for more;
  - `--bg` refuses a folder the user has not trusted: *Workspace not
    trusted. Run `claude` in … once and accept the trust prompt*;
  - the launcher's environment does not reach the session: a variable set on
    `claude --bg` read empty inside, so removing an API key there does
    nothing. The session is a spare that `claude daemon run` started ahead
    (`claude bg-spare`, under a `bg-pty-host`), and has the daemon's
    environment, which is that of the session that first started the daemon:
    here an interactive session of the day before, with no `ANTHROPIC_*`;
  - a key in the session's own environment is not used: with
    `ANTHROPIC_API_KEY` set through `--settings`' `env`, `/status` says
    *Login method: Claude Team account · Unused API key: ANTHROPIC_API_KEY ·
    claude -p uses it*;
  - `apiKeyHelper` is: set through `--settings`, the session bills the API
    (*Auth token: apiKeyHelper*, *API Usage Billing* in its banner), with no
    question asked;
  - a `/tranchant` prompt that the skill resolves instead of the mod's
    command costs a model turn: the probe, run with `--plugin-dir` beside
    the installed plugin, spent one turn to call the tool.
- **`claude -p` cannot host a review.** A `-p` run ends with its turn. At
  exit, `session.waitUntil` holds it 30 seconds at most for a plugin's work,
  and *the conversation is over by then, its background agents finished*.
  `/tranchant review` answers at once and its agents work for minutes. Only
  an SDK-style run whose input stays open (`--input-format stream-json`)
  lives on, and #165's constraint holds there: under `-p`, an API key or
  `apiKeyHelper` wins over the subscription without saying so.

## Decisions

### 1. One background session per checkout hosts the app's reviews

The app starts, for each checkout it reviews in, one **host**: `claude --bg`
in that checkout. It runs every pick for that checkout (a review, a
`COMMENTS` pick, an `OPEN`), from the first pick until it has been idle for a
while. No terminal opens and no command is typed. It runs on the user's
subscription, subject to the check below.

- **Why per checkout, not one for the app.** A session loads its folder's
  settings: the project's plugins (a group's process starts their agent
  types), its `.claude` agents and skills (the lenses' sources), its
  permissions. A review run from another project's session would miss them.
  It is also how `/tranchant` runs today, minus the terminal.
- **Why not one session per review.** N sessions on one checkout, each with
  its own cap and its own start of several seconds, and the same hidden way
  in to build anyway.
- **Why not `-p` nor the Agent SDK.** See above: `-p` dies with its turn,
  and staying alive takes the SDK's transport and its billing rules.
- **Two files, one writer each.** In `<state>/hosts/<hash of the
  checkout>/`, `host.json` is the app's: the claim, its token and the
  session id, written under `withFileLock` alone (mode 0600). `state.json`
  is the host's: what it does, its reviews, the picks it read. The host
  writes nothing there once `host.json` names another session.
- **Started once.** Under that lock, a host is live when `host.json` names
  a session id that `claude agents --json` lists alive, or claims a start
  younger than a minute whose id `claude --bg` has not printed yet. A
  listing that fails or times out says nothing: the record and the claims
  stay, and the pick goes to the inbox. No live host: the app writes `{
  starting, token, asked, app }`, runs `claude --bg`, and writes the id it
  prints. A second app, or a second pick, that finds a live or starting host
  only writes to its inbox.
- **How the session knows it is the host.** Not by the environment, which
  `--bg` drops. `claude --bg` gets one line holding a marker and the token.
  The mod's `prompt.submit` drops that line with no model turn, checks the
  token against `host.json`, and writes `state.json`: `hosting`, its pid. A
  marker whose token matches no file is an orphan: the session writes why to
  `<state>/hosts/hosts.log` and stops itself (`claude stop` on its own id),
  never sending the line to the model.
- **A folder not trusted.** `--bg` refuses it, which a clone the app made in
  the cache always is. The app reads that refusal, releases the start claim
  and the pick's, and says it on the request's panel, with **Trust this
  folder**: a terminal running `claude` in it, once. The next pick starts the
  host.
- **The subscription, read from the session itself.** The environment says
  nothing reliable: a key in it goes unused, and `apiKeyHelper`, a setting,
  bills the API. So the host asks the session how it is signed in when it
  records itself: `$.session.identity()`'s `kind`, else
  `$.session.authorize()`'s. Anything but a claude.ai sign-in (`api-key`,
  `console`, `oauth-token`, a cloud provider), or an answer refused: it
  writes `refused` and why to `state.json`, which the panel says (*this
  session would bill the API: its settings set `apiKeyHelper`*), and stops
  itself before any agent starts.
- **Where `--bg` is missing** (an older Claude Code, a platform without it),
  the app keeps today's terminal.

### 2. Picks go to the host through its inbox, never through a terminal

`handOn` standalone writes the pick, `REVIEW <url> [--again | --replace]
[--group <name> | --no-group]`, `COMMENTS <url>` or `OPEN <dir>`, as a
file in `<state>/hosts/<hash>/inbox/` (temp file renamed), under the same
lock as `host.json`. It starts the host first when none is live.

- **A watcher of its own in the host.** On recording itself, the mod spawns
  `link.mjs --checkout <dir>`, read by `serveInbox`: `serveHome`'s loop with
  another script, no first line awaited, kept out of `homes` (a `/tranchant`
  typed in an attached host still opens its own home), and recorded in a
  `$.state` atom so that `rearm` starts it again after a reload. On
  `session.start`, a session that `host.json` names as host records itself
  again (whether `claude respawn` keeps the session's id is an open
  question). `fromHome` reads the lines and checks them as today (`https://`
  urls, an absolute folder for `OPEN`), and passes `opensBrowser` false down
  through `startReview` and `startServing`.
- **Each pick is read once, and never lost.** `link.mjs` renames a pick
  into `reading/` first and prints it only when its rename won: a second
  watcher never runs it twice. `link.mjs` ends with the session, which
  spawned it. A pick left in `reading/` with no answer when `link.mjs`
  starts (it, or its session, died between the rename and the answer) is
  answered at once: refused, *lost: pick it again*.
- **Each pick gets an answer on disk.** The host writes `<pick>.answer.json`
  and moves both to `done/`: `{ served, review }` with the review's folder
  once `prepare.mjs` printed `INBOX`, or `{ refused, said }` with what the
  toast says today. A toast reaches no one in the background; the answer is
  how the panel says a refusal, and how the app learns which review a pick
  became.
- **An `OPEN` of a review served elsewhere.** A session that serves it
  already (its `server.json` answers `/api/health` with its id) keeps it:
  the host answers `{ served, review }` without a server of its own. A
  second server would hand its queued fixes and questions over again
  (`resumeQueued`), the memory of what was handed over being per session.
- **Files, not HTTP, between app and host.** An app that restarts, or a
  second app on the same checkout, finds the host where it is, and nothing
  has to reconnect.
- **One pick at a time per request, across apps.** In app mode `PICK_MS`
  gives way to a claim, `<state>/hosts/<hash>/picks/<hash of the url>`,
  recording the host's session id and when. The host removes it as it
  writes the pick's answer; the app removes it only when that host is no
  longer live, never after a fixed time, which a long clone would outlast.
  A second pick while it holds is refused:
  *already starting: it opens here*, replacing today's *its page opens in a
  new tab*. After that, `planWorktree`'s `held` stop applies as today
  (**Open it**, or **Review again anyway**, `--again`).

### 3. The app's page shows the review through the host's server

The host still runs `server.mjs`: its stdout is the only way the page's
actions reach the hooks. The app shows that server in its own page, as a
proxy.

- **The app learns the port from the review.** `server.mjs` writes
  `server.json` (`{ port, pid, since }`) beside `review.json` on `READY`
  (temp file renamed) and removes it as it ends. The app trusts it
  once `/api/health` there answers this review's id.
- **The app's checks come first.** `/reviews/<review id>/…` is a route of
  `home.mjs`'s `handle`, so a request passes the app's own Origin and Host
  checks before anything else; a foreign Origin is refused, never rewritten.
  `<review id>` is resolved only among the reviews the app knows
  (`knownReviews` and the picks' answers), never joined into a path as
  given. Its API routes ask `x-tranchant`, as `/api/home*` does, but
  `/api/events` (an EventSource sets no header); the page sends it.
- **Another origin than the home's.** The app answers `/reviews/…` only on
  `http://localhost:<port>` and `/api/home*` only on
  `http://127.0.0.1:<port>`, both already among its origins. A review page,
  which shows text agents wrote from a request's content, never shares an
  origin with the routes that run `gh` or `glab` and open terminals.
- **Then the server's own.** The app forwards the method, body, query and
  `x-tranchant`, sets Origin and Host to the review server's, and streams
  the answer, `/api/events` included, its CSP and `nosniff` headers left as
  they are. An open stream counts as the app's activity, so the app does not
  stop under a page that only listens (`TRANCHANT_IDLE_MS`); the page
  closed, the app closes the stream to the review server too.
- **The app serves the review's shell.** It gives the shell a base,
  `/reviews/<id>/`, read by `api.ts`'s every url and by the page's script
  and chunks, which the app serves from its own bundle (`/` stays the base
  everywhere else, the session flow included). The bundle must read what
  the host's server writes: when `/api/health`'s `version` differs from the
  app's, the panel says so and offers **Start the host again**, which `claude
  stop`s it once no agent of it runs; the next pick starts one on the app's
  version.
- **Why not serve the files from the app.** `server.mjs` is 2,656 lines of
  routes whose actions must reach the hooks anyway. The app would read
  `review.json`, the runs, `decisions.json` and `usage.json` itself, then
  hand every Fix, Post, Pause, Resume and question back to the host. Two
  servers for one review would drift.
- **Why not embed its tab.** `frame-ancestors 'none'` refuses it, and a
  frame on another port is the second page the issue rules out.
- **The review's own actions are unchanged.** Fix, Post, Move to an issue,
  Pause, Resume, Halt, Reset, Start, a discussion's question: the proxied
  server takes them as today and prints its line to the host. Post and issue
  run `post.mjs` and `issue.mjs` from the server.
- **While it prepares.** `prepare.mjs` writes the review's preparation once
  it ends, and the review page shows it (`Preparation.tsx`). Until the
  pick's answer names the review, the request's panel says *Preparing the
  review* and nothing more; then the home opens the review in its page.

### 4. The host is never shown, unless it waits for the user

- **Its state is on the panel.** The host writes to `state.json` its
  `session.state` changes (`busy`, `waiting` and on what, `idle`), and the
  reviews it serves with their agents running and queued. The app also
  reads `claude agents --json --cwd <checkout>` (`state: "blocked"`) for a
  host that stopped writing. A request whose host waits shows *Waiting for
  you: a permission* (or *input*), with **Open its session**: a terminal
  running `claude attach <id>`.
- **A login lost, a model limit.** The agents fail as they do in a session,
  each failure on the review page. The panel adds the host's own state and
  **Open its session**.
- **The host stops itself.** Not the app, which may have stopped first
  (`TRANCHANT_IDLE_MS`) or never started it. Its mod knows its agents and
  its queues; `server.mjs` tells it, on a line, when no page has listened
  to `/api/events` for a while. Once no agent runs, nothing is queued, no
  page listens, no pick waits in `inbox/` or `reading/` and none is
  unanswered for `TRANCHANT_HOST_IDLE_MS` (30 minutes), it takes the lock
  the app writes picks under, finds them still empty, writes `stopped` to
  `state.json`, and stops itself. A host that says `stopped` is not live: a
  pick written after that starts a new one. A review opened later is an
  `OPEN` pick, served again by that host.
- **A restart loses the reviews.** A Claude Code update that restarts
  background sessions (`claude respawn`) loses `$.state`, as a session's end
  does: its agents stop, and the review page says so on the next open.
  Whether the restarted session keeps its id, and so stays the host, is an
  open question.

## Concurrency

What two runs share on disk today, who writes it, and what holds:

| Shared | Written by | Protection | Verdict |
| --- | --- | --- | --- |
| `$.state`: workers, review runs, review agents | each session | per session | nothing shared |
| `decisions.json`, `review.json` | the server, the hooks' scripts | `withFileLock` and in-process turns (`lib/store.mjs`) | safe across processes |
| `usage.json` | the hooks, the server | `withFileLock`, temp file renamed | safe |
| discussions | the server, `reply.mjs` | `withFileLock` | safe |
| `projects.json` | every home (favorites); the app alone (checkouts, last) | `withFileLock`, read again under it | safe |
| `settings.json` | each server's page (`PUT /api/settings`) | whole file, temp file renamed; one write at a time per server only | last writer wins across servers; every page reloads on the folder's watch |
| a lens's `lens.json`, `groups.json`, `cleaning.json` | cleaning agents, `clean.mjs`, the servers | temp file renamed; `withFileLock` for groups and cleanings | safe as files, but see *a lens cleaned twice* |
| fix locks (`hook.mjs`, `locks/table.json` per `lockRoot`) | fix agents | `withFileLock`; owner and review in each lock | safe: fixes of two sessions, or of a host and a session, in one checkout share its table; two worktrees are two `lockRoot`s |
| reviews' worktrees (`<state>/worktrees`) | `prepare.mjs` | `held` and `taken` stops once a review is in it; a young worktree with none is skipped | see *the same request twice* |
| past reviews, for the estimate | none | read only | safe |
| `apps/<hash>.json` | one app per project folder | one file per folder | see *several apps* |

- **Two sessions each running `/tranchant` (today's two picks).** Each has
  its own `$.state` and its own `maxReviewAgents`, so twice the agents. The
  files above hold, except the two cases below.
- **One session running several reviews.** `pumpReviews` runs them under
  one cap: `busyReviewing` counts every review agent of the session. But
  `startReviewQueued` takes the first review that has a queue, so a second
  review waits until the first one's queue is empty: its lenses, then its
  verifiers as findings land. **Decision:** a session keeps one cap for all
  its reviews, the one the user sets, and takes the queues in turn, one
  agent from each review that waits. This changes the session flow too,
  deliberately: two reviews typed in one session wait the same way today.
  Hosts on several checkouts each have that cap; the app's home shows the
  agents running across hosts. A cap across the machine is an open
  question.
- **A lens cleaned twice.** Each review that finds an added lens stale runs
  `clean.mjs --again` for itself, in one session or two. Two agents then
  clean the same source, and the last `lens.json` wins. And a cleaning that
  ends releases only the first review waiting on it (`reviewWaitingOn`
  finds one), in its own session only. **Decision:** in one session, the
  host's case, a stale lens whose cleaning again already runs there is not
  cleaned twice: the review waits on that cleaning, and every review waiting
  on it is released when it ends (`reviewWaitingOn` finds them all). Two
  sessions cleaning the same lens cost tokens only, both writing the same
  lens from the same source: left as they are.
- **The same request picked twice.** After `PICK_MS` (30 seconds) a second
  pick runs `prepare.mjs` again. While the first one is still making its
  worktree, which holds no review yet and is young, it is skipped: the
  second review takes `-2`, a second review of the same head that nobody
  asked for. **Decision:** the claim of decision 2, held until the pick's
  answer, on disk so two apps see it. After it, the `held` stop asks: open
  that review, or review again anyway, `--again`, in a worktree of its own.
  Two reviews never share one worktree.
- **Several apps.** Two apps, started in two folders, can pick in the same
  checkout. **Decision:** the host is recorded per checkout (`hosts/`), not
  per app, and started under its lock. The second app finds it live or
  starting and writes to its inbox: one host, one cap, one claim per
  request.

## The pieces

1. **The host** (decision 1). First, check live that the marker line costs
   no turn, and which of `identity()` and `authorize()` the mod is answered.
   Then: the start claim on `host.json` and the host's `state.json`,
   `claude --bg` with the marker
   (a `TRANCHANT_CLAUDE` program run instead, for the tests, as
   `TRANCHANT_TERMINAL` is), the mod's `prompt.submit` dropping it, the
   orphan stopping itself, a folder not trusted with **Trust this folder**
   (`lib/terminal.mjs` taking a command line, no longer only a prompt), a
   session that would bill the API refused, the terminal kept where `--bg`
   is missing. The docs: `docs/settings.md` (`TRANCHANT_CLAUDE`, `hosts/`),
   CLAUDE.md's layout.
2. **The inbox** (decision 2). `handOn` standalone writes picks; `link.mjs`
   and `serveInbox`, started again by `rearm` and on `session.start`; one
   read per pick, a lost one answered; the pick's answer; an `OPEN` of a
   review served elsewhere left to it; `opensBrowser` false from `fromHome`
   down; the claim per request in place of `PICK_MS`, in `home.mjs` and
   `HomeView.tsx`. The docs: `docs/review-file.md` (the inbox, the answers,
   the claims), CLAUDE.md's layout (`link.mjs`). Follows piece 1.
3. **The review in the app's page** (decision 3). `server.json` from
   `server.mjs`; the `/reviews/<id>/` route on `localhost` alone, its checks,
   its forwarding, SSE included and counted as activity; the shell's base,
   read by `api.ts`, the script and the chunks; the version check. These follow piece 1 alone; the home opening the
   review from the pick's answer follows piece 2. The docs:
   `docs/review-file.md` (`server.json`).
4. **The host on the panel** (decision 4). The host's state and reviews in
   `state.json`, `claude agents --json` read beside it, *Waiting for you*,
   **Open its session** (`claude attach`) and **Start the host again**;
   `server.mjs`'s line when no page
   listens; the host stopping itself after `TRANCHANT_HOST_IDLE_MS`; the
   agents across hosts on the home. The docs: `docs/settings.md`
   (`TRANCHANT_HOST_IDLE_MS`). Follows piece 1.
5. **Reviews side by side** (concurrency). The queues taken in turn; one
   cleaning again per lens in a session, every review waiting on it
   released. Stands alone, and changes the session flow too: an issue of its
   own.

## Checked in piece 1

Live, on macOS with Claude Code 2.1.349, a probe mod in a `claude --bg`
session:

- **The marker costs no turn.** The `--bg` prompt reaches `prompt.submit`
  with `origin.kind` `composer` (no different from a typed prompt: the token
  is what tells it apart); `{ drop }` leaves `turns` at 0, starts no
  `turn.start`, and the session's screen says *Prompt dropped by a hook*.
- **How a session is signed in.** `$.session.identity()` is refused to a
  plugin's mod where `sec-default` loads (*answers only a mod that managed
  settings enable*); `$.session.authorize()` is answered: `bearer` for a
  claude.ai sign-in, `null` with an `apiKeyHelper` set through `--settings`.
  The host accepts `bearer` alone.
- **Stopping itself.** `claude stop <its own short id>` from the session's
  mod stops it (`claude agents --all` says `stopped`), though the command,
  killed with its session, exits 1.
- **A folder not trusted.** `claude --bg` exits 1 with *Workspace not
  trusted. Run `claude` in … once and accept the trust prompt, then retry.*
  on stderr; an older Claude Code says *unknown option '--bg'*. `-n` names
  the session in `claude agents`, where the prompt would name it otherwise.

## Open questions

- **A host restarted.** Does `claude respawn` keep a background session's
  id, and run `session.start` again? If it does, `host.mjs again` finds it
  in `state.json` and it reads its inbox again; if not, `host.json`'s id is
  no longer listed, and the next pick starts a new host. Not checked live.
- **A lens cleaned in two sessions.** Two hosts, or a host and a session,
  may still clean the same stale lens at once. A claim in the cleaning's own
  folder could stop it, if the tokens it costs ever matter.
- **A cap across the machine.** Hosts on several checkouts each run
  `maxReviewAgents`. A shared count in the state folder, taken by each
  host's pump as a lock is, would hold one cap for the machine; left for
  when a user runs reviews in several projects at once.
- **The plugin in a checkout that turns it off.** A host started where the
  project's settings disable Tranchant loads no mod: the marker would reach
  the model. The app could read `claude plugin list` for that folder first,
  or start the host with the plugin's folder. To settle in piece 1.
- **Background sessions on Linux and Windows.** `claude --bg` was checked on
  macOS only; decision 1 keeps the terminal where it is missing.
