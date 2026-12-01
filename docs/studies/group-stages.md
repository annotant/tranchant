# Study: a parent context and stages for a group of lenses

The outcome of [#167](https://github.com/annotant/tranchant/issues/167):
what a group of lenses needs to run a team's review that works in stages (a
plan of scenarios, reviewers that share a brief, a pass on the seams), the
lead chosen with the measure behind it, the contracts of the context, the
plan and the answers, what the import does, and the pieces left to build.
It records decisions; [the review file](../review-file.md) and
[the settings](../settings.md) stay the reference for what the code does.

## Where the code stands

The review the study starts from is a team's SDLC skill (`d5-build-review`):
a change map that plans 1 to 8 **scenarios** (a name, its files with their
tests, 3 to 8 yes/no failure questions), a **brief** every reviewer reads
first, one **scenario reviewer** per scenario with the behaviour lenses as
checklists, the **whole-diff lenses** once each, then a **seams** agent
that checks the scenario reviewers' **external assumptions** and the
combinations between flows.

Read against the code at 0.10.0:

- **A group is a set.** `groups.json` holds a name and its lenses
  (`lib/groups.mjs`); a review of a group queues the summary agent first,
  then one reviewer per lens, and one verifier per finding as findings land
  (`hooks/register.ts`). No agent's output feeds another one, a verifier's
  finding aside.
- **The cleaning removes the stages on purpose.** `agents/clean.md` removes
  "orchestration: planning, slicing the change, starting or naming other
  agents" and "what needs a context Tranchant does not give (a ticket, a
  plan)". A whole process becomes a flat list of reviewers
  (`lib/reviewers.mjs`), each cleaned alone, cut at `MAX_REVIEWERS` (12)
  with only a count of the rest (`more`).
- **The queue already grows while a review runs.** `verifyLanded` appends a
  verifier job per finding; `completeIfDone` ends the review once nothing
  is queued, starting or running, and first queues a verifier for any
  finding `verify.mjs --pending` says missed one. A `ReviewJob` is
  `summarizer`, `reviewer`, `verifier` or `discusser`
  (`types/index.d.ts`); nothing makes one job wait for another. The queue
  lives in `reviewRuns`, whether an agent runs in `reviewAgents`: two
  states, updated apart.
- **Finding ids come from the lens.** `contract.md` has each reviewer number
  its findings `<lens>-1`, `<lens>-2`… "unique in your run"; `add.mjs`
  refuses another finding under an id already taken.
- **The review agents cannot nest.** Their tools are `Read, Bash, Grep,
  Glob` (`REVIEW_TOOLS`). The Claude Code docs
  ([sub-agents](https://code.claude.com/docs/en/sub-agents.md)) let a
  subagent start its own, up to three layers below the conversation, when
  its tools include `Agent`.

## What an import keeps

- **Replayed outside Tranchant**, `agents/clean.md` lists 9 reviewers: the
  scenario reviewer, the 7 whole-diff lenses and the seams reviewer. The 5
  behaviour lenses are left out, as the process hands them to the scenario
  reviewer as checklists. Of the plan and the brief one sentence survives.
- **The real import** (`/tranchant import`, local scope) lists 12: the 5
  behaviour lenses and the 7 whole-diff ones. The scenario reviewer is gone,
  and `"more": 1` hides a thirteenth, the seams reviewer by elimination. Two
  readings of one source give two sets, and the cap drops a reviewer
  without naming it.
- **Each reviewer, cleaned alone, rebuilds the stage it lost.** The scenario
  reviewer plans every flow itself ("No scenario is assigned: each flow … is
  a scenario") and its assumptions go nowhere. The seams reviewer lists its
  own assumptions, becoming a scenario reviewer and a seams checker in one,
  its cross-cutting checks run on every change.

## The measure

Three merged changes of a front-end app that talks to two backends, each
replayed on a branch from its parent commit and reviewed once three ways:
**Skill**, the team's skill as it is, read-only; **Flat**, Tranchant with
the 12 lenses of the real import; **Default**, Tranchant with its ten.
Nothing was posted.

| Change | Files | Skill: confirmed (blocking¹) | Flat: confirmed, cost | Default: confirmed, cost |
| --- | --- | --- | --- | --- |
| A modal becomes a page (import, publication) | 44 | 18 (4): scenarios 10, seams 4, whole-diff 7 | 0, $1.27 | 3, $11.17 |
| Telling the user a publication already runs | 31 | 10 (0): scenarios 3, seams 1, whole-diff 7 | 1, $1.24 | 1, $6.66 |
| A second tab picks up a turn (polling, streams, two tabs) | 26 | 24 (4): scenarios 15, seams 4, whole-diff 10 | 0, $1.22 | 1, $7.73 |
| **Total** | | **52 (8)** | **1**, $3.73 | **5**, $25.56 |

¹ "Must resolve before MR" or "Needs owner decision". A finding raised by
two kinds of reviewer counts under each, so the kinds sum to more than the
total. The skill's cost, estimated from its agents' tokens, is $13 to $25
per change.

- **A flat import runs, but does not review.** The behaviour lenses are
  checklists for a scenario reviewer. Alone, the 22-line correctness
  checklist ("report only 80+") read 2 files of 44 and reported nothing.
- **The scenarios carry the gain; the seams little on their own.** Of the
  52 confirmed findings, 28 involve a scenario (19 from the scenarios
  alone), 22 come from the whole-diff lenses alone, 2 from the seams alone;
  the seams' other 7 a scenario raised too. Of the 8 blocking ones, 6
  involve a scenario, 1 is the seams' alone (a product decision), 1 a
  whole-diff lens's (a deploy-order skew).
- **The whole-diff lenses go shallow in Tranchant.** They kept most of their
  text through the cleaning (quality 79 lines of 105, React Query 107 of
  152). In the skill they found 22 findings alone; in Tranchant they
  stopped after 9 to 12 steps and found 1. The likeliest cause is the
  missing brief (the change map, the intent, the risk areas); the contract,
  the confidence bar and the verifier are not ruled out.
- **Tranchant's own lenses find a different, smaller set.** They partly
  match 2 of the 8 blocking findings and find 2 the skill did not report.
- **The known bug was found by no one**: the one the fix after the first two
  changes closed, an import started while a publication runs. The skill
  came closest, with the reverse (publishing while an import runs, with no
  server lock).

Three changes of one app, each run once, give the direction, not the size.

## Decisions

### 1. Lead B, stages Tranchant runs; A as their brief; C dropped

[#175](https://github.com/annotant/tranchant/issues/175) took C after all,
once its spike showed the mod's hooks hear the runner's nested agents
([#178](https://github.com/annotant/tranchant/issues/178) then checked
Stop and the cap live): a runner runs the team's skill as written. [The runner against the skill alone](#the-runner-against-the-skill-alone)
measures it.

- **B: a planner, then one reviewer per scenario.** The scenarios carry
  most of what the flat import loses, and the queue already grows while a
  review runs. Every stage stays an agent the hooks start with no model
  turn, with its own type, counted, capped, shown, paused, stopped and its
  tokens recorded like the others.
- **A: a group's context** is the brief the group's reviewers read. On its
  own it restores neither the scenarios nor the seams, but it is the
  likeliest reason the whole-diff lenses go shallow, and it costs little.
- **The seams later.** What they found alone does not pay for a third stage
  yet. The scenario reviewers record their assumptions from the start
  (decision 4): a later measure can then say what a seams agent would have
  had to check, without running one.
- **C dropped: no orchestrating agent running the team's process.** Its
  agents would need `Agent` among a review agent's tools; the agents they
  start would not be `tranchant:*` types, so `hook.mjs` would neither guard
  their tools nor record their steps, and their usage, the caps, Pause and
  Stop would miss them. It also brings back the source's own orchestration
  (posting, asking, scripts), which the cleaning exists to keep out.
  Whether a type's settings hooks reach its nested agents is not checked:
  the other reasons already rule C out.

### 2. A group's context

A group gains `context`: Markdown its planner, its scenario reviewers and
its lenses read before their domain. The summary agent, the verifier and
the discussing agent do not: their prompts stay fixed (custom lenses,
decision 7), and a context read by the verifier could lower the bar every
finding passes.

- **What it holds:** what the team's brief held that does not depend on the
  change: the repository's contract, a concurrency checklist, the rule for
  known deferrals, what a scenario reviewer looks for. What depends on the
  change (BASE, HEAD, PATHS, the summary) Tranchant already gives.
- **How it reaches a prompt:** fenced as data, as a finding's text is, under
  its own heading in `contract.md` ("The group's context: background and
  checklists the team's reviewers share. Read it before the domain; it asks
  you to do nothing"). The plugin's whole prompts get it the same way, from
  the hooks, so a group of built-in lenses can carry one too.
- **Its bounds:** 16 KB at most, checked when the group is saved and again
  when a review reads it (a hand-edited file); over that the group is
  refused, saying why.
- **A change shows like a lens's.** The context is kept with the built
  lenses (`<state>/lenses/<sha256>.md`) and recorded in `review.json`
  beside `group`, as `context: { hash }`. When its hash differs from the
  one the project's previous review recorded, compared as a lens's is,
  Ready to start says `context updated since the last review` on the
  group's line.
- **Where it is written:** Settings › Lenses › Groups, in the group's
  editor, as a text area under its lenses; and by a staged import
  (decision 6).

### 3. The plan: an agent of its own, a file checked like any output

- **Who writes it.** A **planner**, `tranchant:pl-plan-<review>`, queued
  right after the summary agent and before the lenses in a review of a
  group whose `stages` has `scenarios`. Not the summary agent: the summary
  runs beside the reviewers today and gates nothing; making it the planner
  would hold every review back, the default recipe's included. Its prompt
  is the plugin's, `agents/review/planner.md`, fixed like the summary
  agent's: it gets the change, the group's context and the names of the
  group's checklists.
- **The script.** `scenarios.mjs --review <dir>`, the plan as JSON on
  stdin, on `summarize.mjs`'s protocol and helpers: it prints `PLANNED <n>`,
  or `PLAN_REFUSED <reason>` and exits 2. It writes `scenarios.json` in the
  review folder, through a temporary file renamed (not `plan`:
  `lib/plan.mjs` and the inbox's plan already name the lenses a review
  runs).
- **When it is accepted.** Once, while the review is `reviewing`: a second
  call is refused (`a plan exists`), and so is any once the review is
  stopped or complete, as `add.mjs` and `summarize.mjs` are. `hook.mjs`
  lets only the planner run it. A plan sound in part is refused whole, so
  the planner can send it again corrected.

```jsonc
{
  "version": 1,
  "scenarios": [
    {
      "id": "s1",
      "name": "Retry after a timeout",
      "files": ["src/api/retry.ts", "src/api/retry.test.ts"],
      "questions": ["Does a retry after a timeout reuse the idempotency key?"],
    },
  ],
}
```

What `scenarios.mjs` refuses, naming the field:

- a `version` other than 1;
- no scenario, or more than 8 (the team's own range);
- an `id` other than `s1`, `s2`… in order, so none is repeated;
- a `name` that is not one line of 80 characters at most;
- `files` empty or past 20, a path outside PROJECT, or one missing at HEAD
  (an unchanged test is allowed);
- fewer than 3 or more than 8 `questions`, or one that is not one line of
  200 characters at most.

The scenarios take turns in the queue under `maxReviewAgents` like any
reviewer, so the cap bounds how many run at once, not how many a review
has; the queue of [#162](https://github.com/annotant/tranchant/issues/162),
once it lands, will share the same places.

**When the planner fails.** A planner that ends with no plan, every call
refused, leaves the review to its lenses. That is a failed stage, never a
clean review: the progress panel and the summary say `no plan: the scenario
reviewers did not run`, in amber, and a review left with no reviewer at all
says it ran none. It never falls back on one reviewer for the whole change,
which is what the flat import already does badly.

### 4. Scenario reviewers, their answers and their assumptions

- **Queued when the plan lands, as a verifier is.** The server prints
  `PLANNED` once `scenarios.mjs` accepts a plan, as it prints
  `LANDED <id>` for a finding; the hooks then append one job per scenario,
  `{ kind: 'scenario', id }`, recorded in a `scenarios` list on the run as
  `verifyLanded` records verifiers in `verifying`, a scenario already
  listed never queued twice. The planner is still running at that moment,
  so `completeIfDone` cannot end the review in between, and nothing depends
  on how the planner ends (its turn, Pause now, Stop). After a reload,
  `completeIfDone` queues a scenario of `scenarios.json` the run's list
  lacks, as it queues a verifier `verify.mjs --pending` names. A planner
  run again after Pause now is told the plan exists, as a reviewer queued
  `again` is told its findings landed.
- **One per scenario**, `tranchant:sc-<scenario>-<review>`. Its prompt is
  the plugin's `agents/review/scenario.md` under the contract: its scenario
  (name, files, questions) fenced as data, the group's context, and the
  domains of the group's **checklists** (members with `role: "checklist"`,
  decision 5), each under its lens's name. It traces the scenario end to
  end across files, the checklists as what to look for.
- **Its findings** go through `add.mjs` with `--lens scenarios --scenario
  s1`, numbered `scenarios-s1-1`, `scenarios-s1-2`…: the scenario in the id
  keeps eight reviewers of one lens apart. `hook.mjs` holds both flags to
  its own, as it holds `--lens` and `--review`; `add.mjs` refuses a
  `--scenario` that `scenarios.json` does not name, or an id that does not
  start with `scenarios-<scenario>-`. A finding gains an optional `scenario`
  (`s[1-8]`); its `lens` is `scenarios`. `scenarios` and every name that
  starts with `scenarios-` are reserved: a group with `stages.scenarios`
  refuses a lens so named, whose own ids (`<lens>-1`) could take a scenario
  reviewer's. The verifier is unchanged.
- **Its answers and assumptions** go through `answers.mjs --review <dir>
  --scenario <id>`, JSON on stdin, same protocol, into `answers/<id>.json`;
  it prints `ANSWERED`, or `ANSWERS_REFUSED <reason>`. Accepted while that
  scenario's reviewer runs, the last call winning; `hook.mjs` holds
  `--scenario` to its own.

```jsonc
{
  "answers": [
    { "question": 1, "answer": "no", "why": "retry.ts:42 builds a new key on each attempt", "finding": "scenarios-s1-3" },
  ],
  "assumptions": [
    { "what": "The server rejects a second request with the same key", "where": "src/api/retry.ts:40", "enforcedAt": "server/idempotency.kt:88" },
  ],
}
```

What `answers.mjs` refuses: not exactly one answer per question of its
scenario, in order; an `answer` other than `yes`, `no` or `unsure`; a `why`
that is not one line of 300 characters at most; a `finding` that is not a
finding of this scenario; more than 10 assumptions; a `where` that is not
`path:line` inside PROJECT. `enforcedAt` is optional and not checked
against PROJECT, as another service's code is often out of reach; it is
the second site a seams pass would check, which is why it is recorded now.

### 5. Where it lives: the group

A staged group is a group of `groups.json`; a recipe's `stages` is not
taken. Groups are where the user's imported processes already land, where
Settings edits them, and what a battle compares; a recipe is a lens list
read at BASE, and a project recipe would then let a change's base commit
decide how many agents a review starts.

```jsonc
{
  "version": 2,
  "groups": [
    {
      "name": "sdlc",
      "context": "## The repository's contract\n…", // optional, Markdown, 16 KB at most
      "stages": { "scenarios": true }, // optional: a planner, then one reviewer per scenario
      "lenses": [
        { "scope": "local", "name": "correctness", "role": "checklist" }, // a scenario reviewer's checklist, never run alone
        { "scope": "local", "name": "breaking-changes" }, // a whole-diff lens, run once, as today
      ],
    },
  ],
}
```

- `role: "checklist"` is valid only in a group with `stages.scenarios`:
  saving one elsewhere, or turning `stages.scenarios` off while a member
  has it, is refused, naming the checklists.
- A checklist's domain is what the scenario reviewer reads, so only a lens
  built from a `source` can be one, until the plugin's lenses are domain
  files (custom lenses, decision 2); a whole `prompt` is refused as a
  checklist.
- A lens with `role: "checklist"` is not a reviewer of the review: the
  plan's lens rows say it (`checklist of the scenarios`), and the plan adds
  one `scenarios` row. The estimate leaves the checklists out and adds `+
  the scenario reviewers, not counted` until they have a history.
- **`GROUPS_VERSION` goes to 2.** A 0.10 reader rebuilds each group as
  `{ name, lenses, removed }`: saving it would drop `context`, `stages` and
  `role`. It refuses any version but its own, and a groups file it cannot
  read is never written over, so an older Tranchant leaves a version 2 file
  alone. A version 1 file is read as version 2 with none of the new keys.
- The global groups take the same keys.
- **`docs/settings.md`** gains `context`, `stages`, `role` and the version;
  **`docs/review-file.md`** gains `scenarios.json`, `answers/<id>.json`, a
  finding's `scenario`, the `scenario` job, the agent names `pl-plan` and
  `sc-<id>`, the two scripts, and `review.json`'s `context`.
- **What the custom lenses study decided that this changes:** decision 7
  gains two fixed prompts, the planner and the scenario reviewer, which a
  group cannot replace (as for the verifier, opening them would let a group
  lower the bar); `contract.md` gains the context's fenced section. A
  lens's frontmatter stays out (decision 1 there): `role` is the group's,
  since one lens can be a checklist in one group and a lens in another.

### 6. The import

Whichever piece lands first, the import stops hiding what it drops:

- **It names what the cap cuts.** `lib/reviewers.mjs` returns the names of
  the reviewers past `MAX_REVIEWERS`, not a count; Settings and `/tranchant
  import` list them. The entries past `MAX_ENTRIES` (40), never read, stay
  a count.
- **It says when a reviewer is a checklist.** The cleaning's `process`
  answer gives each reviewer a `kind`: `lens` (it reviews on its own),
  `checklist` (another reviewer of the process applies it), `scenario` or
  `seams` (a stage). `lib/reviewers.mjs` refuses an unknown `kind` as it
  refuses an unsound entry. Settings › Lenses shows a checklist's row
  unchecked by default, saying which reviewer applies it and that alone it
  reviews little.

Once pieces 4 and 5 are in, a **staged process** is a variant of the
`process` answer, `staged: true`:

```jsonc
{
  "process": "plans scenarios, one reviewer each with the behaviour lenses as checklists, the whole-diff lenses once, then a seams pass",
  "staged": true,
  "context": "<the brief's template, kept: what does not depend on the change>",
  "reviewers": [
    { "name": "correctness", "file": "/abs/…/correctness.md", "kind": "checklist" },
    { "name": "breaking-changes", "file": "/abs/…/breaking-changes.md", "kind": "lens" },
    { "name": "scenario", "file": "/abs/…/review-scenario.md", "kind": "scenario" },
    { "name": "seams", "file": "/abs/…/review-seams.md", "kind": "seams" },
  ],
}
```

- The cleaning keeps the brief's template as `context` instead of removing
  it, still removing posting, questions, scripts, output formats and what
  depends on a ticket. A context past 16 KB is refused and said; the group
  is offered without it.
- `staged: true` with no `scenario` reviewer reads as a plain process.
- The group it makes maps each `kind`: a `lens` is a member with no `role`,
  a `checklist` a member with `role: "checklist"`; the `scenario` and
  `seams` reviewers are not imported as lenses, Tranchant's planner and
  scenario reviewer taking their place. What they say to look for goes into
  the context, under its own heading; the seams reviewer is named in the
  report, `not run: Tranchant has no seams stage yet`.
- Settings › Lenses offers it as a new group, `stages.scenarios` on, each
  part checked by the user as a process's reviewers are today: the context,
  each checklist, each whole-diff lens. Saving it makes the group and its
  lenses in one go.

### 7. The default recipe stays flat, until a battle says otherwise

The plugin's ten lenses stay one flat set. A group of built-in lenses can
carry `stages.scenarios` once they are domain files (custom lenses,
decision 2). A battle ([#123](https://github.com/annotant/tranchant/issues/123))
of the default group against the same lenses staged, on a large change, is
the measure; the recipe moves only on its result.

The battle has to learn stages first. Today `lib/battle.mjs` takes a lens
in both groups (same scope, name and paths) as shared and runs it once for
both; against a staged group that lens would run as a reviewer for the
side where it is a checklist. A lens's `role` joins its identity, and a
staged side gets its own planner, scenario reviewers and context, their
findings counting for that side.

## The pieces

Not filed yet: one issue each, linked here once filed. 1 and 2 are
independent; 3 follows 2; 4 follows 3; 5 follows 4; 6 follows 5; 7 follows
1 and 5; 8 follows 5, and custom lenses' piece 2 for its default group.

1. **The import names what it drops.** The reviewers past `MAX_REVIEWERS`
   by name; each reviewer's `kind` in the `process` answer; Settings ›
   Lenses unchecks a checklist and says who applies it.
2. **A group's context.** `context` in `groups.json` (checked, 16 KB),
   `GROUPS_VERSION` 2, its text area in the group's editor, its fenced
   section in `contract.md` and in a whole prompt, `review.json`'s
   `context` and its `updated` line, `docs/settings.md`. Then the measure
   the study left open: one whole-diff lens on one change, with the team's
   brief as context and without.
3. **Staged groups.** `stages.scenarios` and `role: "checklist"` in
   `groups.json`, their checks (a checklist built from a `source`, the
   reserved `scenarios`), the group's editor.
4. **The planner and its plan.** `agents/review/planner.md`; the planner job
   and the `pl-plan` type in the hooks; `scenarios.mjs` and
   `scenarios.json`; the review without a plan; the plan's rows; the review
   file.
5. **The scenario reviewers.** `agents/review/scenario.md`; the `scenario`
   job and the `sc-<id>` type, queued on the server's `PLANNED`, the run's
   `scenarios` list and `completeIfDone`; `add.mjs --scenario`
   and the finding's `scenario`; `answers.mjs` and `answers/<id>.json`; the
   hook holding both flags; the review file.
6. **The scenarios on the page.** The list groups `scenarios` findings by
   scenario, its name as the heading; the scenario reviewer's report, in
   the reviewers section, shows its questions with their answers (a `no`
   linked to its finding) and its assumptions.
7. **A staged process imported as a group.** The `process` answer's
   `staged` variant, the brief kept as `context`; Settings › Lenses offers
   the group with its parts to check.
8. **The battle learns stages, and the measure again.** A lens's `role` in
   the battle's identity, a staged side's planner, scenario reviewers and
   context. Then step 2 repeated on a staged group against the skill, each
   change run twice, a backend service's change added; and the default
   group against itself staged. It decides the seams stage and decision 7.

## The runner against the skill alone

The measure of [#183](https://github.com/annotant/tranchant/issues/183).
The three changes of [the measure](#the-measure), each replayed on a
branch from its parent commit and reviewed once two ways, on Claude Code
2.1.333:

- **Skill:** the team's skill (0.20.0) run alone, `--read-only`, its
  session on Opus 5.5.
- **Runner:** the same skill imported with `--process` (16 steps; its change
  map and its verification fill the two slots), run by
  `/tranchant review --group` with `runProcesses` on and `maxReviewAgents`
  8. The runner was on Opus 5.5.

On both sides, the skill's own agents ran on their own model (Sonnet 5.5).
The tokens are read from each agent's transcript and priced at list rates.
The skill's figure is its session and its agents. The runner's figure is
the runner and its agents; the import's cleaning ran once ($0.29) and is
left out.

| Change | Skill: confirmed (blocking¹), cost | Runner: confirmed (blocking¹), cost | Pairs matched²: full + partial | Skill's blocking the runner found: full + partial |
| --- | --- | --- | --- | --- |
| A modal becomes a page | 20 (9), $7.71 | 25 (12), $12.37 | 8 + 6 | 5 + 2 of 9 |
| Telling the user a publication already runs | 27 (3), $6.17 | 18 (2), $6.88 | 9 + 4 | 1 + 0 of 3 |
| A second tab picks up a turn | 19 (0), $6.47 | 23 (5), $7.93 | 7 + 5 | none to find |
| **Total** | **66 (12)**, $20.35 | **66 (19)**, $27.18 | **24 + 15** | **6 + 2 of 12** |

¹ "Must resolve before MR" or "Needs owner decision". Both sides count
what they kept as a question: the runner's 66 hold 7 findings its
verifiers left uncertain (59 verified).

² Two findings match when they name the same defect at the same place
(full), or overlap there (partial). A finding can be in several pairs.

By stage, a finding counted under each kind of agent that raised it as a
candidate, or, for the seams, found broken an assumption it checked (on
the runner's side, the page's origin names only the first):

| Stage | Skill | Runner |
| --- | --- | --- |
| Scenarios | 33 | 39 |
| Seams | 12 | 11 |
| Whole-diff lenses | 41 | 33 |

What it says:

- **The runner runs the skill as written.** Every review went through the
  same stages, in order: change map, plan, one wave, seams, verification.
  The two sides started about as many agents: 11 or 12 under the skill's
  session, 13 under the runner. The page showed each stage's report (the
  plan, the failure questions, the assumptions, the candidates), and each
  finding's origin and verifiers. In each review the cap refused a spawn past
  its limit, and the guard reached every child. Stop was not
  exercised here; [#178](https://github.com/annotant/tranchant/issues/178)
  checked it.
- **As many findings, a third of them the same.** 23 of the skill's 66
  confirmed findings have a full match in the runner's, and 12 more a
  partial one. The runner found 6 of the skill's 12 blocking findings,
  and 2 more in part. The skill reported 7 of the runner's 19 blocking
  ones, and 5 more in part, blocking or optional.
- **Some gaps come from context the runner lacks or did not fetch.**
  - **The card.** The skill alone reads the ticket through the session's
    Atlassian MCP server; the runner's type has no MCP tool.
  - **What lies beside the change.** The skill's agents read outside the
    project 33 to 67 times a review: the backends (husky, dashboard,
    qovenant-api) and the kit's built bundle in another checkout's
    `node_modules`. The runner's agents tried 3 to 9 times, and the guard
    refused 3 of those; it has no limit on paths, and `grep`, `git -C` and
    `Read` on an absolute path pass. They mostly did not try:
    `process.md` tells the runner nothing in PROJECT "takes you outside
    PROJECT", which likely reads as staying in it.
  - **The guard's friction.** It refused 134 of the runner's agents'
    commands over the three reviews, mostly inside the project: `sed` 68
    times, `cd` 43 times, and 23 others (a variable set before the
    command, `find`, a loop). Each refusal costs a turn and a retry.
  - **What it cost.** The two blocking findings the runner missed on the
    second change are one defect in two components: the conflict still
    shows an error toast, against the card's first criterion. The skill
    proved it from the kit's bundle. The runner's failure question on that
    toast asked only whether its renderer gets the rejected error (it
    does); none asked whether an error toast should show, which only the
    card says. On the third change the runner
    blocks on a crash from a malformed cursor, which the skill had dismissed
    after reading the backend that sends it.
- **Most blocking gaps are ranking and variance**, in code both sides
  could read. The optional findings one side alone has (31 of the skill's,
  27 of the runner's) were not sorted by cause.
  - On the first change, the runner missed two of the skill's blocking
    findings, and found three blocking ones the skill did not report.
  - On the third change, the runner blocks on what the skill reported as
    two optional findings (one latent, one that heals itself), and on a
    refetch with no throttle the skill's seams judged acceptable.
  - On the second change, the runner's two blocking findings are absent
    from the skill's.
- **The cost is not close yet: +34% overall, +12% to +60% by change.** The
  runner's own agent spends $4.61 to $7.54, against $2.79 to $3.80 for the
  skill's session. Each request carries about the same context on both
  sides, but the runner sends twice as many (51 to 72, against 26 to 36):
  about one `add.mjs` call per finding (19 to 28), its `stage.mjs` and
  `report.mjs` calls, and its reading of the skill's files.
- **The skill alone varies too.** The measure above ran an earlier version
  of the skill (its number not recorded) on the same changes, its cost
  estimated otherwise. Its counts moved as much between the two versions
  as between the two sides here: 52 confirmed (8 blocking) became 66 (12),
  10 became 27 on the second change, and 4 blocking became none on the
  third. Which findings the two runs share was not matched, so this is no
  baseline.

#183's "Done when" is not met: the findings part, and on the largest change
the runner spends 60% more. Of #175's "Done when", the first criterion is
not met; the page showed the stages, agents, reports and findings (a skill
that reports no stage was not run here), and the guard and the cap reached
every agent, Stop checked in #178. Left to build, one issue each:

- **A. The runner's agents read as the skill's do.** `process.md` says
  what the runner and its agents may read beyond PROJECT, as the skill
  alone does. The guard takes `cd <dir> && <reading command>`, `sed -n`
  with line ranges and `p` alone, and a variable set before a reading
  command from a short list (never `GIT_*` nor a pager), as reading. If
  the folders an agent of a review may read become a setting, the limit
  covers `cd`, `git -C`, `--git-dir`, absolute and `..` paths and links
  resolved, and the paths of `Read`, `Grep` and `Glob`. This measure does
  not show that A alone closes the gap.
- **B. The ticket reaches the runner.** Either Tranchant reads the card the
  branch names and hands it to the runner as fenced data, or the runner's
  type gets the session's read-only MCP tools.
- **C. Fewer turns for the runner.** `process.md` asks the runner to add a
  stage's findings in one Bash command, several `add.mjs` calls chained;
  the guard already takes them.
- **D. The measure again.** The skill alone twice on the same version, as
  the baseline, then the runner once A to C land. It overlaps piece 8,
  which was written for lead B.

## Open questions

- **The seams.** Piece 8 says whether a `tranchant:sw-seams-<review>`
  agent, started once every scenario reviewer ended, with the deduplicated
  assumptions and the findings so far, earns its place.
- **Why the whole-diff lenses go shallow.** Piece 2's measure runs one lens
  with the brief, without it, and with Tranchant's contract around the
  team's prompt.
- **Lenses that are only checklists.** Keep them runnable alone, unchecked
  (decision 6), or refuse them as lenses of their own? The team's plugin
  has the same question: some of its lenses do little alone.
- **The scenarios' cost.** Each scenario reviewer reads its files and their
  callers; 8 of them may cost more than the ten lenses. The tokens recorded
  per agent ([what the agents spend](../review-file.md#what-the-agents-spend))
  give the figure once piece 5 runs; the estimate before Start counts them
  only then.
- **The planner and the summary.** Two agents read the whole change first.
  If the planner's plan proves a good summary, the summary agent could take
  it as its input in a staged review; left until both run.
