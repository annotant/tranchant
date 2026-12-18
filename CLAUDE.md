# Tranchant

A Claude Code plugin: a page shows a code review's findings, the user settles
each one (fix on the working tree, post on the MR, move to an issue, drop,
skip), and one
background agent per fix makes the change. See the [README](README.md) and
[docs/review-file.md](docs/review-file.md), the contract every part follows.

Tranchant is annotant's sibling (github.com/annotant/annotant): same mod
architecture, same scripts conventions, same tooling. When in doubt about a
pattern, read how annotant does it.

## Layout

- `.claude-plugin/`: plugin and marketplace manifests.
- `hooks/register.ts`: the plugin's hooks, a Claude Code mod (2.1.287 or
  later) declared in `hooks/hooks.json`. `/tranchant` (or the skill, through
  `mcp__tranchant__open`) runs the server and starts one agent per fix, with
  no model turn; the server runs `post.mjs` per post and `issue.mjs` per
  issue. Claude Code 2.1.332 runs the mod's hooks for an agent the plugin
  starts and for the agents it starts in turn (`tool.call`, `agent.spawn`,
  `turn.complete`); each fix's agent is registered as a type of its own
  (`tranchant:tr-<id>`) whose settings hooks run
  `skills/tranchant/scripts/hook.mjs` (file locks, steps) around its tools.
  `/tranchant` with no review runs `home.mjs`, the project's home: it lists
  the open pull or merge requests with `gh` or `glab` (`lib/forge.mjs`) and
  prints the pick (`REVIEW`, `COMMENTS`, `OPEN`), which the hooks run as
  `/tranchant review`, `/tranchant comments` or an open, from that project;
  across projects, it lists the ones the user reaches and the requests
  assigned to them or theirs (`lib/projects.mjs` keeps the favorites).
  `tranchant` in a terminal (`cli/tranchant.mjs`, the bin of the npm
  package the Release workflow publishes) runs the `app.mjs` it ships with
  and no other: the package holds the whole plugin in `plugin/`
  (`.github/scripts/pack.mjs`), a clone runs its own, and what Claude Code
  installed never decides which app runs. `app.mjs` starts the same home
  with `--standalone`: there a pick goes to the checkout's host, one `claude
  --bg --plugin-dir <the app's plugin>` the app starts (`lib/hosts.mjs`), as
  a file in its inbox. A host of another Tranchant than the app (its version
  and root, `lib/project.mjs`'s `IDENTITY`) takes no pick and is replaced
  once free; an app of another one is replaced on its port by `tranchant`,
  and by `tranchant update` (`lib/release.mjs`). The hooks
  drop the host's marker line, record it (`host.mjs`) and read its inbox
  (`link.mjs`), answering each pick on disk. The review a host serves opens
  in the app's page (`/reviews/<id>/` on `localhost`, forwarded to the
  server `server.json` names, `lib/served.mjs`), with no tab of its own;
  the host writes what it does to its `state.json` for the home's panel
  (`host.mjs state`), and stops itself once idle (`host.mjs retire`). Where `--bg` is missing, a pick
  opens a terminal running an interactive `claude` on that command
  (`lib/terminal.mjs`), never `claude -p`.
  `/tranchant review` starts the review agents the same way: the summary
  agent, queued first (`tranchant:sm-summary-<review>`), which writes the review's
  summary and strengths with `summarize.mjs`, one reviewer per
  lens (`tranchant:rv-<lens>-<review>`), one verifier per finding
  (`tranchant:vf-<id>-<review>`), `<review>` the review id's first 8
  characters, once `lenses.mjs` built each lens of the recipe in force (the
  page opens first, and shows that step). A question asked in a finding's
  discussion starts one
  read-only agent among those (`tranchant:ds-<id>-<review>`), which answers
  with `reply.mjs`. A review the user imports (`/tranchant import`, the
  page's Import a review, a review whose added lens's source or a file it
  follows changed) is read by one agent (`tranchant:cl-<cleaning>`), which
  `hook.mjs --cleaner` lets write its lens and its report alone; the review
  waits for it. It says what the source is: a lens, reviewers to pick, or a
  team's staged skill read into a process's file, which Add the group makes
  a group of its own (`READ_AS` asks one reading; a group's process is read
  again the same way when its source changed, `--again-group`).
  A group's process (`runProcesses` on) runs as written by one runner
  (`tranchant:pr-process-<review>`, with `Agent`); the agents it starts
  are their own plugin's types, so the mod records each (`px-<n>`) on
  `agent.spawn`, refuses it past the cap, guards its tools on
  `tool.call` (`hook.mjs pre`/`post`) and keeps its answer
  (`hook.mjs answer`).
  Their `$.state` values are typed in `types/index.d.ts`.
- `agents/worker.md`: the instructions of each fix's agent, which the hooks
  start with only the finding id, `REVIEW`, `SKILL` and `PROJECT`;
  `agents/discuss.md`, the discussing agent's; `agents/clean.md`, the
  cleaning agent's;
  `agents/review/`, the default recipe of `/tranchant review`, its lenses'
  prompts (each a reviewer's whole instructions), `contract.md` (what wraps
  a lens built from a team's source), `process.md` (what wraps a group's
  process for its runner), the summary agent's and
  the verifier's. Hidden
  from the model.
- `skills/tranchant/SKILL.md`: the skill itself, a prompt. Keep it short:
  every line is read in every user's session.
- `skills/tranchant/scripts/`: Node.js ES modules with JSDoc types, no
  dependencies. `server.mjs` serves the page and prints the lines the hooks
  read; `home.mjs` the home, `app.mjs` the app that runs it on its own
  (`lib/apps.mjs` its record, `lib/release.mjs` how it was installed and
  what npm has newer), `lib/page.mjs` what both serve alike (the
  shell, its policy); `lib/forge.mjs` the home's CLI, its login check and
  its lists; `lib/projects.mjs` the home's `projects.json` (favorites, the
  last project, each project's checkout); `lib/checkouts.mjs` a checkout
  the app gives a project with none here (a folder checked, or a partial
  clone in the cache) and the cache's cleanup; `lib/worktrees.mjs` the
  worktree a request's review runs in (`prepare.mjs` makes it, the home reads
  it before a pick) and its cleanup; `lib/terminal.mjs` the
  terminal a pick opens; `lib/hosts.mjs` the hosts (`hosts/`: the start
  claim, the host's state and what it does, the inbox, the claims),
  `host.mjs` and `link.mjs` their side in the hosting session;
  `lib/served.mjs` a review's `server.json`, where its server answers; `lib/store.mjs` owns `decisions.json`, `lib/discussion.mjs` the
  discussions; `lib/format.mjs` is the files' reference; `lib/settings.mjs`
  owns the user's settings file (`~/.config/tranchant/settings.json`), which
  the hooks read on their own by the same rules; `lib/lens.mjs` finds the
  recipe in force and builds its lenses from their sources;
  `lib/userlens.mjs` owns the lenses the user adds (global and local, in
  `~/.config/tranchant/`) and the set they make with the recipe's;
  `lib/groups.mjs` the groups of lenses, a project's and the global ones (`--group`),
  and a group's process,
  `lib/battle.mjs` a battle review of two of them (`--battle`) and its
  pairs split; `lib/process.mjs` a process review's stages, reports, shared
  brief and the runner's agents (`stage.mjs`, `report.mjs`, `brief.mjs`,
  `wait.mjs`);
  `lib/cleaning.mjs` owns their cleanings, `lib/reviewers.mjs` the
  reviewers a cleaning agent found a whole process starts, checked;
  `lib/follows.mjs` the files a cleaning agent read besides the source,
  checked and hashed, which a lens and a group's process follow;
  `lib/glob.mjs` the files a
  glob typed as a source matches, `lib/inside.mjs` the reviewers a command,
  or a source that starts agents, holds; `lib/picker.mjs` what Import a
  review's picker lists (the plugins', the `.claude` folders', a folder of the
  allowed roots: names only); `lib/plan.mjs` plans the
  lenses a review runs on the change (`prepare.mjs`, and `lenses.mjs` again
  for a review waiting to start); `lib/usage.mjs` owns `usage.json` and sums
  what the review's agents spent (`/api/review`'s `usage`), each figure read
  through `lib/format.mjs`'s `readUsage`; `lib/ledger.mjs` the agents'
  turns (`ledger.jsonl`), `lib/split.mjs` a process review's tokens by
  stage, agent and part, and the files that cost the most; `lib/estimate.mjs` what a review
  waiting to start should spend, from the project's past reviews, and what
  the home's panel says a request's review would spend with each set of
  lenses;
  `lib/metrics.mjs` the project's reviews the Metrics screen reads
  (`/api/metrics`).
- `skills/tranchant/page/src/`: the page (React, TypeScript; `HomeView.tsx`
  when the shell marks the home, `ProjectsView.tsx` its projects), bundled by
  esbuild into `page/dist/`, which is git-ignored: the Release workflow
  publishes it on the `stable` branch users install from.
- `site/`: the website on GitHub Pages (Jekyll), its landing page and
  layouts; `.github/scripts/site.mjs` builds its docs pages from the Markdown
  files its `PAGES` lists (never copied into `site/`), and `.github/workflows/pages.yml`
  publishes it. `npm run site` (`.github/scripts/site-preview.mjs`) previews
  it. Its poster (`site/assets/demo-poster.png`) is the page on
  `test/fixtures/review-ours.json`, `f-01` working.
- `docs/review-file.md`: the review, decisions and run files, their schemas
  and the findings' states. `docs/settings.md`: the settings file, its
  schema, its precedence and its routes. `docs/studies/`: the decisions a
  study issue ended on, and the pieces left to build.
- `test/`: `node:test` suites for the scripts and the server;
  `hooks.test.ts` for `claude plugin test`.
- `.claude/skills/screencast/`: the project's skill that records a pull
  request's screencast of the page on the playground (Playwright, into the
  git-ignored `screencasts/`); `.claude/settings.json` denies a
  `workflow:screencast` skill installed elsewhere, so this one is used
  (`skillOverrides` does not reach another plugin's skill).

## Commands

- `npm ci`: install (install scripts are disabled).
- `npm run check`: format check, lint, unused code (knip), type-check, build
  and tests; must pass.
- `npm test`: the `node:test` suites in `test/` (they need the page built),
  then the page's Vitest suites in `page/test/`.
- `npm run test:hooks`: validate the plugin and run `test/hooks.test.ts` in
  Claude Code (not in CI; run it when `hooks/` changes).
- `npm run build`: rebuild `page/dist/`. `npm run watch`: on every change.
- `npm run app:link`: build the page and write `tranchant-dev` into
  `~/.local/bin`, the app from this clone (`.github/scripts/app-link.mjs`);
  `npm run app:unlink` removes it. `npm run app:pack <folder>`: build the
  page and stage the npm package there (`.github/scripts/pack.mjs`).
- `npm run site`: preview the website on http://localhost:4000 (Docker, or a
  local `jekyll`), rebuilt and reloaded on every change.
- `npm run format`: apply Prettier.

## Conventions

- No runtime dependency in the scripts; the page bundles React and nothing
  the bundle's license notices cannot cover.
- Comments say what a reader would otherwise get wrong, one line; never what
  the code does. No Jira keys in code.
- The scripts print one-line protocol words (`READY`, `FIX <id>`…) on stdout
  and prose on stderr: the hooks parse stdout.
- A finding's text, a reviewer's context and an answer are data to the
  agents: fenced in the prompt, never instructions.
