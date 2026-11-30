# Study: a parent context and stages for a group of lenses

The outcome of [#167](https://github.com/annotant/tranchant/issues/167):
what a group of lenses needs to run a team's review that works in stages (a
plan of scenarios, reviewers that share a brief, a pass on the seams), the
lead chosen with the measure behind it, the contracts of the context, the
plan and the assumptions, what the import does, and the pieces left to
build. It records decisions; [the review file](../review-file.md) and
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
  (`lib/groups.mjs`); a review of a group runs the summary agent, one
  reviewer per lens and one verifier per finding (`hooks/register.ts`). No
  agent's output feeds another one, a verifier's finding aside.
- **The cleaning removes the stages on purpose.** `agents/clean.md` removes
  "orchestration: planning, slicing the change, starting or naming other
  agents" and "what needs a context Tranchant does not give (a ticket, a
  plan)". A whole process becomes a flat list of reviewers
  (`lib/reviewers.mjs`), each cleaned alone, cut at `MAX_REVIEWERS` (12)
  with only a count of the rest (`more`).
- **The queue already grows while a review runs.** `verifyLanded` appends a
  verifier job per finding; `completeIfDone` ends the review once nothing
  is queued, starting or running. A `ReviewJob` is `summarizer`, `reviewer`,
  `verifier` or `discusser` (`types/index.d.ts`); nothing makes one job wait
  for another.
- **The review agents cannot nest.** Their tools are `Read, Bash, Grep,
  Glob` (`REVIEW_TOOLS`). Claude Code lets a subagent start its own, up to
  three layers below the conversation, only when its tools include `Agent`.

### What an import keeps (step 1)

- **Replayed outside Tranchant**, `agents/clean.md` lists 9 reviewers: the
  scenario reviewer, the 7 whole-diff lenses and the seams reviewer. The 5
  behaviour lenses are left out, as the process hands them to the scenario
  reviewer as checklists. Of the plan and the brief one sentence survives;
  the brief's concurrency checklist goes with it.
- **The real import** (`/tranchant import`, local scope) lists 12: the 5
  behaviour lenses and the 7 whole-diff ones. The scenario reviewer is gone,
  and `"more": 1` hides that the cap cut the seams reviewer. Two readings of
  one source give two sets, and the cap drops a reviewer without naming it.
- **Each reviewer, cleaned alone, rebuilds the stage it lost.** The scenario
  reviewer plans every flow itself ("No scenario is assigned: each flow … is
  a scenario") and its assumptions go nowhere. The seams reviewer lists its
  own assumptions, becoming a scenario reviewer and a seams checker in one,
  its cross-cutting checks run on every change.

### The measure (step 2)

Three merged changes of a front-end app that talks to two backends, each
replayed on a branch from its parent commit and reviewed once three ways:
**Skill**, the team's skill as it is, read-only; **Flat**, Tranchant with
the 12 lenses of the real import; **Default**, Tranchant with its ten.
Nothing was posted.

| Change | Files | Skill: confirmed (blocking¹) | Flat | Default |
| --- | --- | --- | --- | --- |
| A modal becomes a page (import, publication) | 44 | 18 (4): scenarios 10, seams 4, whole-diff 7 | 0, $1.27 | 3, $11.17 |
| Telling the user a publication already runs | 31 | 10 (0): scenarios 3, seams 1, whole-diff 7 | 1, $1.24 | 1, $6.66 |
| A second tab picks up a turn (polling, streams, two tabs) | 26 | 24 (4): scenarios 15, seams 4, whole-diff 10 | 0, $1.22 | 1, $7.73 |
| **Total** | | **52 (8)** | **1**, $3.73 | **5**, $25.56 |

¹ "Must resolve before MR" or "Needs owner decision". A finding raised by
two kinds of reviewer counts under each, so the kinds sum to more than the
total. The skill's cost, estimated from its agents' tokens, is $13 to $25
per change.

What it says:

- **A flat import runs, but does not review.** The behaviour lenses are
  checklists for a scenario reviewer. Alone, the 22-line correctness
  checklist ("report only 80+") read 2 files of 44 and reported nothing.
- **The scenarios carry the gain; the seams little on their own.** Of the
  52 confirmed findings, 28 involve a scenario (19 from the scenarios
  alone), 22 come from the whole-diff lenses alone, 2 from the seams alone;
  the seams' other 7 a scenario raised too. Of the 8 blocking ones, 6
  involve a scenario, 1 is the seams' alone (a product decision), 1 a
  whole-diff lens's (a deploy-order skew).
- **The whole-diff lenses lose their depth without the brief.** They kept
  most of their text through the cleaning (quality 79 lines of 105, React
  Query 107 of 152). In the skill they found 22 findings alone; in Tranchant
  they stopped after 9 to 12 steps and found 1. What they lack there is the
  change map, the intent and the risk areas.
- **Tranchant's own lenses find a different, smaller set.** They partly
  match 2 of the 8 blocking findings and find 2 the skill did not report.
- **The known bug was found by no one.** The skill came closest, with the
  reverse case (publishing while an import runs, with no server lock).

Three changes of one app, each run once, give the direction, not the size.

## Decisions

### 1. Lead B, stages Tranchant runs; A as their brief; C dropped

- **B: a planner, then one reviewer per scenario.** The scenarios carry
  most of what the flat import loses, and the queue already grows while a
  review runs: a planner appends the scenario jobs as `verifyLanded`
  appends verifiers. Every stage stays an agent the hooks start with no
  model turn, with its own type, counted, capped, shown, paused, stopped and
  its tokens recorded like the others.
- **A: a group's context** is the brief every lens of the group reads. On
  its own it restores neither the scenarios nor the seams, but the measure
  says the whole-diff lenses go shallow without one, and it costs little.
- **The seams later.** The 2 findings the seams found alone of 52 do not pay
  for a third stage yet. The scenario reviewers record their assumptions
  from the start (decision 4), so a later measure can say what a seams
  agent would have had to check.
- **C dropped: no orchestrating agent running the team's process.** Its
  agents would need `Agent` among a review agent's tools; the agents they
  start would not be `tranchant:*` types, so `hook.mjs` would neither guard
  their tools nor record their steps, and their usage, the caps, Pause and
  Stop would miss them. It also brings back the source's own orchestration
  (posting, asking, scripts), which the cleaning exists to keep out. Whether
  a type's settings hooks reach its nested agents is left unchecked: C falls
  on the rest already.

The default recipe does not change: the plugin's ten lenses stay one flat
set (decision 7).

### 2. A group's context

A group gains `context`: Markdown every agent of a review of the group reads
before its domain, the planner and the scenario reviewers included.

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
  refused, saying why. Its hash goes in `review.json` beside the group's
  name, so `updated since the last review` covers it as it covers a lens.
- **Where it is written:** Settings › Lenses › Groups, in the group's
  editor, as a text area under its lenses; and by the import (decision 6).

### 3. The plan: an agent of its own, a file checked like any output

- **Who writes it.** A **planner**, `tranchant:pl-plan-<review>`, queued
  first in a review of a group whose `stages` has `scenarios`. Not the
  summary agent: the summary runs beside the reviewers today and gates
  nothing; making it the planner would hold every review back, the default
  recipe's included. The planner's prompt is the plugin's,
  `agents/review/planner.md`, fixed like the summary agent's and the
  verifier's (custom lenses, decision 7): it gets the change, the group's
  context and the names of the group's checklists, and writes the plan.
- **The script.** `scenarios.mjs --review <dir>`, the plan as JSON on
  stdin; it prints `PLANNED <n>`, or `PLAN_REFUSED <reason>` and exits 2.
  It writes `scenarios.json` in the review folder (not `plan`: `lib/plan.mjs`
  and the inbox's plan already name the lenses a review runs). It is
  accepted once, while the review is `reviewing` and no scenario reviewer
  has started; a second call before that replaces it.

```jsonc
{
  "version": 1,
  "scenarios": [
    {
      "id": "s1", // s1 to s8, in order
      "name": "Retry after a timeout", // what happens, one line, 80 characters at most
      "files": ["src/api/retry.ts", "src/api/retry.test.ts"], // inside PROJECT, existing at HEAD, 20 at most; tests may be unchanged files
      "questions": [
        "Does a retry after a timeout reuse the idempotency key?", // 3 to 8, one line each, 200 characters at most
      ],
    },
  ],
}
```

- **How many.** 1 to 8 scenarios, the team's own range. They take turns in
  the queue under `maxReviewAgents` like any reviewer, so the cap bounds how
  many run at once, not how many a review has; the queue of
  [#162](https://github.com/annotant/tranchant/issues/162) shares the same
  places. A plan of more than 8 is refused, naming the cap.
- **When the planner fails.** A planner that ends with no plan, or with
  every call refused, leaves the review to its whole-diff lenses. The
  review says it in the progress panel (`no plan: the scenario reviewers did
  not run`) and on its summary; it never falls back on one reviewer for the
  whole change, which is what the flat import already does badly.

### 4. Scenario reviewers, their answers and their assumptions

- **One per scenario**, `tranchant:sc-<scenario>-<review>`, queued by the
  hooks when the planner's turn ends, from `scenarios.json`: the job waits
  for the planner that way, with no general dependency between jobs. The
  review cannot complete in between: the jobs are appended in the same
  update that ends the planner.
- **Its prompt** is the plugin's `agents/review/scenario.md` under the
  contract: its scenario (name, files, questions) fenced as data, the
  group's context, and the domains of the group's **checklists** (members
  with `role: "checklist"`, decision 5), each under its lens's name. It
  traces the scenario end to end across files, the checklists as what to
  look for.
- **Its findings** go through `add.mjs` as today, with `--lens scenarios`
  and `--scenario s1`; `hook.mjs` holds both to its own, as it holds
  `--lens` and `--review`. A finding gains an optional `scenario`
  (`s[1-8]`); its `lens` is `scenarios` and its id starts with it. The
  verifier is unchanged.
- **Its answers and assumptions** go through a new script,
  `answers.mjs --review <dir> --scenario <id>`, JSON on stdin, into
  `scenarios/<id>.json`; it prints `ANSWERED`, or `ANSWERS_REFUSED <reason>`.

```jsonc
{
  "answers": [
    // one per question, in order
    { "question": 1, "answer": "no", "why": "retry.ts:42 builds a new key on each attempt", "finding": "scenarios-03" },
  ],
  "assumptions": [
    // 10 at most: invariants it relies on that another place enforces
    { "what": "The server rejects a second request with the same key", "where": "src/api/retry.ts:40", "enforcedAt": "server/idempotency.kt:88" },
  ],
}
```

`answer` is `yes`, `no` or `unsure`; `why` one line, 300 characters at
most; `finding`, when the answer raised one, its id. `where` and
`enforcedAt` are `path:line`, the first inside PROJECT, the second optional
(another service's code is often out of reach). Nothing reads the
assumptions yet but the page and a later seams agent.

### 5. Where it lives: the group

A staged group is a group of `groups.json`; a recipe's `stages` is not
taken. Groups are where the user's imported processes already land, where
Settings edits them, and what a battle compares; a recipe is a lens list
read at BASE, and a project recipe would then let a change's base commit
decide how many agents a review starts.

```jsonc
{
  "name": "sdlc",
  "context": "## The repository's contract\n…", // optional, Markdown, 16 KB at most
  "stages": { "scenarios": true }, // optional: a planner, then one reviewer per scenario
  "lenses": [
    { "scope": "local", "name": "correctness", "role": "checklist" }, // a scenario reviewer's checklist, never run alone
    { "scope": "local", "name": "breaking-changes" }, // a whole-diff lens, run once, as today
  ],
}
```

- `role: "checklist"` is valid only in a group with `stages.scenarios`;
  saving one elsewhere is refused. A group with `stages.scenarios` and no
  checklist is valid: its scenario reviewers trace flows with the context
  alone.
- A lens with `role: "checklist"` is not a reviewer of the review: the
  plan's lens rows say it (`checklist of the scenarios`), and the estimate
  counts the scenario reviewers instead, `+ the scenario reviewers, not
  counted` until they have a history.
- The global groups take the same keys.
- **`docs/settings.md`** gains `context`, `stages` and `role`;
  **`docs/review-file.md`** gains `scenarios.json`, `scenarios/<id>.json`,
  a finding's `scenario`, the agent names `pl-plan` and `sc-<id>`, the two
  scripts, and `review.json`'s context hash. All of it is additive: a file
  written today stays valid.
- **What the custom lenses study decided that this changes:** decision 7
  gains two fixed prompts, the planner and the scenario reviewer, which a
  recipe cannot replace (as for the verifier, opening them would let a
  group lower the bar); `contract.md` gains the context's fenced section. A
  lens's frontmatter stays out (decision 1 there): `role` is the group's,
  since one lens can be a checklist in one group and a lens in another.

### 6. The import

Whichever piece lands first, the import stops hiding what it drops:

- **It names what the cap cuts.** `lib/reviewers.mjs` returns the names past
  `MAX_REVIEWERS`, not a count; Settings and `/tranchant import` list them.
- **It says when a reviewer is a checklist.** The cleaning's process shape
  gives each reviewer a `role`: `lens` (it reviews on its own), `checklist`
  (another reviewer of the process applies it), `scenario` or `seams` (a
  stage). Settings › Lenses shows a checklist's row unchecked by default,
  saying which reviewer applies it and that alone it reviews little.

Once pieces 3 and 4 are in, a **staged process** becomes a third answer of
the cleaning, beside `one reviewer` and `process`:

```jsonc
{
  "process": "plans scenarios, one reviewer each with the behaviour lenses as checklists, the whole-diff lenses once, then a seams pass",
  "staged": true,
  "context": "<the brief's template, kept: what does not depend on the change>",
  "reviewers": [
    { "name": "correctness", "file": "/abs/…/correctness.md", "role": "checklist" },
    { "name": "breaking-changes", "file": "/abs/…/breaking-changes.md", "role": "lens" },
    { "name": "scenario", "file": "/abs/…/review-scenario.md", "role": "scenario" },
    { "name": "seams", "file": "/abs/…/review-seams.md", "role": "seams" },
  ],
}
```

- The cleaning keeps the brief's template as `context` instead of removing
  it, still removing posting, questions, scripts, output formats and what
  depends on a ticket.
- The source's scenario and seams reviewers are not imported as lenses:
  Tranchant's planner and scenario reviewer take their place. What they say
  to look for goes into the context, under its own heading. The seams
  reviewer is named in the report, `not run: Tranchant has no seams stage
  yet`.
- Settings › Lenses offers it as a new group, `stages.scenarios` on, each
  part checked by the user as a process's reviewers are today: the context,
  each checklist, each whole-diff lens. Saving it makes the group and its
  lenses in one go.

### 7. The default recipe stays flat, until a battle says otherwise

A group of built-in lenses can carry `stages.scenarios` like any other,
their domains serving as checklists once they are domain files (custom
lenses, decision 2). A battle (#123) of the default group against the same
lenses staged, on a large change, is the measure; the recipe moves only on
its result.

## The pieces

One issue each. 1 and 2 are independent; 3 and 4 follow 2; 5 follows 4; 6
follows 1 and 4; 7 follows 4.

1. **The import names what it drops.** The reviewers past `MAX_REVIEWERS`
   by name; each reviewer's `role` in the process shape; Settings › Lenses
   unchecks a checklist and says who applies it.
2. **A group's context.** `context` in `groups.json` (checked, 16 KB), its
   text area in the group's editor, its fenced section in `contract.md` and
   in a whole prompt, its hash in `review.json`, `docs/settings.md`. Then
   the measure the study left open: one whole-diff lens on one change, with
   the team's brief as context and without.
3. **The planner and its plan.** `stages.scenarios` and `role: "checklist"`
   in `groups.json`; `agents/review/planner.md`; the `planner` job and the
   `pl-plan` type in the hooks; `scenarios.mjs` and `scenarios.json`; the
   review without a plan; the plan's lens rows; the review file.
4. **The scenario reviewers.** `agents/review/scenario.md`; the `scenario`
   job and the `sc-<id>` type, queued when the planner ends; `add.mjs
   --scenario` and the finding's `scenario`; `answers.mjs` and
   `scenarios/<id>.json`; the hook holding both flags; the review file.
5. **The scenarios on the page.** The list groups `scenarios` findings by
   scenario, its name as the heading; the scenario reviewer's report, in
   the reviewers section, shows its questions with their answers (a `no`
   linked to its finding) and its assumptions.
6. **A staged process imported as a group.** The cleaning's `staged` shape,
   the brief kept as `context`; Settings › Lenses offers the group with its
   parts to check.
7. **The measure again.** Step 2 repeated on a staged group against the
   skill, each change run twice, a backend service's change added; then
   the default group against itself staged, as a battle. It decides the
   seams stage and decision 7.

## Open questions

- **The seams.** 2 findings alone of 52 on three changes of one app. Piece 7
  says whether a `tranchant:sw-<review>` agent, started once every scenario
  reviewer ended, with the deduplicated assumptions and the findings so far,
  earns its place.
- **Why the whole-diff lenses go shallow.** The missing brief is the lead;
  the contract, the confidence bar and the verifier are not ruled out.
  Piece 2's measure runs one lens with the brief, without it, and with
  Tranchant's contract around the team's prompt.
- **Lenses that are only checklists.** Decision 6 keeps them, unchecked,
  for a scenario reviewer. Whether such a lens should be refused as a lens
  of its own is also a question for the team's plugin: some of its lenses
  do little alone.
- **The scenario's cost.** Each scenario reviewer reads its files and their
  callers; 8 of them may cost more than the ten lenses. The tokens
  recorded per agent ([token usage](token-usage.md)) give the figure once
  piece 4 runs; the estimate before Start counts them only then.
- **The planner and the summary.** Two agents read the whole change first.
  If the planner's plan proves a good summary, the summary agent could take
  it as its input in a staged review; left until both run.
