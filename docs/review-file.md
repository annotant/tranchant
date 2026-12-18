# The review file, the decisions file and the run files

Tranchant keeps everything about a review outside the project, in the state
folder: nothing is installed in a repository to review it.

| File                              | Where                                 | Holds                                                                                       | Written by                                                                                                             |
| --------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `review.json`                     | `<state>/<hash>/reviews/<review id>/` | The review's envelope as its producer wrote it: the change, its summary, its `status`       | The producer (any tool that follows this file), imported by `open.mjs`; `complete.mjs` sets its `status`               |
| `findings/<finding id>.json`      | Next to it                            | One finding: its excerpt, marks and diagram, and `addedAt`, when it landed                  | `open.mjs` for the findings a producer wrote inline; `add.mjs` for each one that lands while the review is `reviewing` |
| `decisions.json`                  | Next to it                            | What the reviewer decided on each finding, its state, its runs and the history of its moves | The store (`scripts/lib/store.mjs`), for the server and the agents' scripts                                            |
| `runs/<finding id>.jsonl`         | Next to it                            | The steps of the run in progress on that finding                                            | The hooks (`hooks/register.ts`)                                                                                        |
| `runs/<finding id>.history.jsonl` | Next to it                            | The steps of every run that ended                                                           | The store, when a run ends                                                                                             |
| `reviewers/<name>.jsonl`          | Next to it                            | The steps of one review agent of `/tranchant review`: `sm-summary`, `rv-<lens>`, `pr-process` or `vf-<finding id>`; of a finding's discussing agent: `ds-<finding id>`; of an agent a group's process started: `px-<n>` | The hooks (`hooks/register.ts`, `hook.mjs --reviewer`)                                                                 |
| `process/`                        | Next to it                            | A group's process run as written ([a process review](#a-process-review)): `stages.json`, `reports/<slug>.json`, `brief.md`, the brief its agents share, and `<agent id>.md`, each of its agents' answer | `stage.mjs`, `report.mjs`, `brief.mjs`; the hooks (`hook.mjs answer`)                                                               |
| `discussions/<finding id>.json`   | Next to it                            | The finding's discussion: the reviewer's questions and the agent's answers                  | `lib/discussion.mjs`, for the server (a question, a change, and a change's answer or result on each move the reviewer makes and at start), `reply.mjs` (an answer), and `done.mjs`, `ask.mjs`, `hook.mjs ended` (a change's result) |
| `lenses.json`                     | Next to it                            | The Lenses step of `/tranchant review`: one row per lens, as it is resolved and built        | `lenses.mjs`                                                                                                           |
| `usage.json`                      | Next to it                            | What the review's agents spent that no run holds: `live`, `unclaimed`, `reset` ([what the agents spend](#what-the-agents-spend)) | The hooks (`hook.mjs live`, `note`, `ended`), and `reset.mjs`                                                          |
| `ledger.jsonl`                    | Next to it                            | Each response of a review agent: what it cost, its stage and part, the tool results it read ([the ledger of turns](#the-ledger-of-turns)) | The hooks (`hook.mjs ledger`), at each agent's end                                                                     |
| `server.json`                     | Next to it                            | Where the review is served now: `{ format, port, pid, since }` ([the review in the app's page](#the-review-in-the-apps-page)) | `server.mjs`, once it listens (temp file renamed); removed as it ends |
| `choices.json`                    | Next to it                            | A review waiting to start: the page's switches, `{ lenses: { <name>: true \| false }, remember, group?, battle? }` | The server, on Start the review and Build the lenses again                                                             |
| `battle.json`                     | Next to it                            | A battle review's pairs the user split (**Not the same**): `{ version: 1, splits: [[<id>, <id>]] }` ([a battle review](#a-battle-review)) | The server (`/api/battle/split`); a reset removes it                                                                   |
| `lenses/<sha256>.md`              | `<state>/`                            | A lens's prompt as the Lenses step built it, one file per hash, shared by every review       | `lenses.mjs`, once per hash                                                                                            |
| `cleanings/<cleaning id>/`        | `<state>/<hash>/`                     | A lens's cleaning: `cleaning.json` (its source, the lens it makes or cleans again, where it stands), `lens.md` and `report.json` (what its agent wrote), `rules.md` (the rules the user edited, given back to the agent) | `clean.mjs`, the server's `/api/lens/*`; the cleaning agent (`lens.md` and `report.json` alone)                |

`<state>` is `TRANCHANT_STATE_DIR`, else `$XDG_CACHE_HOME/tranchant`, else
`~/.cache/tranchant`. `<hash>` is the first 12 hex digits of the SHA-1 of the
project's root, so each project has its own folder. The file locks the agents
take live in `<state>/<hash of the git toplevel>/locks/table.json`, one table
per repository, shared by every project in it: two agents never write the
same file at once, whichever review they work for. A lock's owner is the pair
(review folder, finding id), since finding ids repeat across reviews.

The reference for these files is
[`skills/tranchant/scripts/lib/format.mjs`](../skills/tranchant/scripts/lib/format.mjs):
its versions, states, moves and JSDoc types. The page mirrors them in
[`skills/tranchant/page/src/domain.ts`](../skills/tranchant/page/src/domain.ts).

## `review.json`

The producer's output. `open.mjs` validates it, imports it into a new review
folder (the envelope in `review.json`, each finding in `findings/<id>.json`)
and prints `REVIEW <dir>`; any other `version` is refused and the file is left
where it was.

A review may open before its findings: the producer writes the envelope with
`status: "reviewing"` and `findings: []`, opens it, adds each finding with
`add.mjs` as it lands and ends with `complete.mjs`. The page opens at once,
shows the review in progress with the count so far, and each finding as it
arrives. A producer that writes the whole review at once needs none of this:
`status` absent is `complete`.

### The envelope

```jsonc
{
  "version": 1,
  "id": "b96fae58-5cc3-426b-9632-77f3a7f8f866", // a UUID the producer mints
  "createdAt": "2026-10-30T15:44:37.597Z",
  "project": "/Users/me/dev/dashboard-ui", // the checkout the fixes land in, absolute
  "branch": "feature/QO-9678/classification-overview",
  "base": "origin/master",
  "headSha": "3552e3ef0c…", // what was reviewed; a fix on another HEAD is refused
  "ownership": "ours", // the default action: "ours" fix first, "theirs" post first
  "status": "reviewing", // optional: "preparing", "reviewing", "complete" or "refused"; absent, "complete"
  "title": "Classification overview page",
  "mr": {
    // optional; required to post, whatever the ownership
    "project": "qohash/dashboard-ui", // GitLab path or numeric id
    "iid": 5746,
    "url": "https://gitlab.com/qohash/dashboard-ui/-/merge_requests/5746",
    "author": "jfdoe",
    "diffRefs": { "baseSha": "…", "headSha": "…", "startSha": "…" },
  },
  "jira": { "key": "QO-9678", "url": "https://qohash.atlassian.net/browse/QO-9678" }, // optional
  "summary": "## Change Map\n…", // Markdown: the Change Map and the summary
  "strengths": ["Tests cover the empty state.", "…"],
  "sources": { "codeReview": 9, "reviewPr": 4, "both": 2 }, // optional
  "verify": true, // optional: findings land unverified, a verifier confirms each
  "findings": [/* Finding, in the order the report lists them */],
}
```

| Field         | Type                      | Notes                                                                                               |
| ------------- | ------------------------- | --------------------------------------------------------------------------------------------------- |
| `version`     | `1`                       |                                                                                                     |
| `id`          | string                    | A UUID. One folder per id; opening the same id again reuses its decisions.                          |
| `project`     | string                    | Absolute. The git repository it lies in is the lock root. A request's review (`/tranchant review <url>`): its own worktree. |
| `checkout`    | string, optional          | A request's review: the checkout its worktree was made from, absolute. The project's lenses and groups are read there. |
| `preparation` | array, optional           | A request's review: the steps `prepare.mjs` took before its lenses, `{ step, detail }`, `step` `read`, `fetch` and `worktree` in that order, `detail` what ran (`glab mr view 12 · head 9c41e07, fix → main`, `git fetch origin merge-requests/12/head`, `git worktree add --detach <dir> 9c41e07`). The page shows them, then the lenses building and the reviewers starting, while the review prepares. |
| `headSha`     | string                    | Full SHA. The page shows a warning when the checkout moved; a fix still runs, on the current files. |
| `ownership`   | `ours` or `theirs`        | Decides the default action: `ours`, fix first; `theirs`, post first. Either may post with `mr.diffRefs`. |
| `status`      | `preparing`, `reviewing`, `complete` or `refused` | Absent means `complete`. `reviewing`: findings still land through `add.mjs`, until `complete.mjs`. `preparing`: `/tranchant review` builds its lenses (`lenses.mjs`), then makes it `reviewing`, or waits for Start the review ([waiting to start](#waiting-to-start)). `refused`: a lens could not be built, no reviewer started, `refusal` says why; nothing lands, nothing completes it. |
| `lenses`      | array, optional           | The lenses `/tranchant review` ran, as the Lenses step built them: `{ name, source, version?, hash, files? }`, `source` as the recipe names it, `version` a plugin's, `hash` the SHA-256 of the prompt built (`<state>/lenses/<hash>.md`), `files` how many changed files it reviews, as the plan counted them. |
| `battle`      | object, optional          | A battle review ([a battle review](#a-battle-review)): `{ a, b, twice?, lenses: { <lens>: "a" \| "b" \| "both" } }`, its two groups, whether its shared lenses ran once per group, and the group each lens it ran runs for, `both` for a shared lens run once. Set once the Lenses step built them, with no `group`; not part of what tells a review from another. |
| `process`     | object, optional          | The group's process the review ran as written ([a process review](#a-process-review)): `{ file, hash, summary?, verification?, steps? }`, its Markdown file, the SHA-256 of the runner's prompt built from it (`<state>/lenses/<hash>.md`), the slots its steps fill, `process` or `both`, and its stages as the review planned them, its group's `stage` steps in their order, 1 to 40 `{ name, shown?, slot? }`, each `name` once (a step's name the plan has already is left out), each text one line of 160 characters (absent when the group's process has no `stage` step). |
| `group`       | string, optional          | The group of lenses `/tranchant review` ran ([groups of lenses](settings.md#groups-of-lenses)), set once the Lenses step built them; the page's header and progress bar name it. Not part of what tells a review from another. |
| `refusal`     | object, optional          | With `refused`: `{ lens, source, reason, fix? }`, the lens that could not be built, its source, why, and what fixes it. |
| `paused`      | object, optional          | The page's **Pause** on a `/tranchant review` still `reviewing`: `{ at, now? }`; no review agent starts until **Resume** removes it, and the review does not complete. `now`: **Pause now** ended the agents at work, which run again from the start on Resume. See [pause, stop and reset](#pause-stop-and-reset). |
| `stopped`     | object, optional          | The page's **Stop the review**: `{ at }`; its agents ended, no Resume, nothing more lands (`add.mjs` and `summarize.mjs` refuse), and the hooks complete it. Only **Reset the review** runs it again. |
| `mr.forge`    | `github` or `gitlab`, optional | `gitlab` when absent. On GitHub (`/tranchant comments`), `mr.project` is `owner/repo` and `mr.iid` the pull request's number; it has no `diffRefs` (refused there): its findings are replied on, never posted as comments of their own. `mr.url` names no user or password before its host, the host a reply's token goes to. |
| `mr.viewer`   | string, optional          | Who imported its threads (`/tranchant comments`: GitHub's `viewer`, `glab api user`): the page marks their comments in a thread as theirs. |
| `mr.diffRefs` | object                    | GitLab's `diff_refs` of the MR version reviewed: a positioned comment needs all three, and its `headSha` to be the review's `headSha` (an `ours` branch ahead of or behind its MR cannot post: push it first). |
| `summary`     | string                    | Markdown, shown above the findings. May be blank: with no `strengths` either, the page hides the section. While the review is `reviewing`, `summarize.mjs` writes it and `strengths`; the page shows them as they land. |
| `verify`      | boolean, optional         | `true`: each finding lands unverified and a verifier confirms it (`verified`); the page dims the others; while the review is `reviewing`, the server prints `LANDED` once for each not verified yet. Only `/tranchant review` sets it: `open.mjs` drops it from any other file, and every finding's `verified`, so a review opened from a file is never dimmed. |
| `findings`    | Finding[]                 | At least one, unless the review is not `complete`. Ids unique within the review.                    |

### A finding

```jsonc
{
  "id": "f-03",
  "topic": "Bugs", // see Topics
  "bucket": "review", // "review" (🔴 needs your review) or "auto" (🟢 safe to auto-fix)
  "tag": "concern", // "concern" (the default), "question" or "suggestion"
  "title": "Null tenantId crashes the loop", // one line, under 80 characters
  "path": "src/people/usePeople.ts", // relative to project
  "line": 42, // the anchor line, new side, 1-based
  "excerpt": {
    "startLine": 36,
    "lines": ["export function usePeople(tenantId?: string) {", "…"], // the new-side text, 3–40 lines
  },
  "hunk": "@@ -30,8 +36,12 @@\n …", // optional: the unified-diff hunk instead of plain context
  "marks": [
    // what to highlight in the excerpt
    {
      "line": 42,
      "from": 10,
      "to": 18,
      "note": "undefined when the drawer opens before the query settles",
    },
    { "line": 45 }, // a whole line
  ],
  "problem": "This crashes when the drawer opens before the tenant query settles.",
  "why": "The person page then shows the error boundary instead of a skeleton.",
  "fix": "Return early while `tenantId` is undefined, as `useFiles` does three lines above.",
  "comment": "This crashes when … (the full text to post on the MR, in the author's language)",
  "diagram": {
    // optional, only when a flow needs proving
    "kind": "mermaid", // "mermaid", "svg" or "text"
    "source": "sequenceDiagram\n  PersonDrawer->>usePeople: mount (tenantId undefined)\n  …",
    "caption": "The drawer mounts before the tenant query resolves.",
  },
  "related": [
    // optional: other excerpts the finding relies on
    {
      "path": "src/people/useFiles.ts",
      "line": 12,
      "excerpt": { "startLine": 10, "lines": ["…"] },
      "marks": [],
    },
  ],
}
```

| Field                        | Type                                | Notes                                                                                                                                                                                            |
| ---------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`                         | string                              | `f-` and a number is the convention; any unique string works.                                                                                                                                    |
| `topic`                      | Topic                               | One of the seven below.                                                                                                                                                                          |
| `bucket`                     | `review` or `auto`                  | The findings model's split: judgment calls, or mechanical fixes an assistant applies from the text alone.                                                                                        |
| `tag`                        | `concern`, `question`, `suggestion` | The findings model's tags; `concern` when absent.                                                                                                                                                |
| `title`                      | string                              | Up to 120 characters.                                                                                                                                                                            |
| `path`, `line`               | string, integer ≥ 1                 | The anchor. `line` is on the new side of the diff; it must be in the excerpt.                                                                                                                    |
| `excerpt.startLine`          | integer ≥ 1                         | The number of `lines[0]`.                                                                                                                                                                        |
| `excerpt.lines`              | string[]                            | 1 to 80 lines, each up to 400 characters. Tabs allowed, no other control characters.                                                                                                             |
| `hunk`                       | string, optional                    | A unified-diff hunk (`@@ -a,b +c,d @@` then context, `+` and `-` lines) covering `line`; the page shows it in place of the excerpt when present.                                                        |
| `marks[].line`               | integer                             | Within the excerpt (or the hunk's new side).                                                                                                                                                     |
| `marks[].from`, `marks[].to` | integer ≥ 0, optional               | Columns, 0-based, `from` inclusive and `to` exclusive; absent, the whole line.                                                                                                                   |
| `marks[].note`               | string, optional                    | Up to 300 characters, shown beside the line.                                                                                                                                                     |
| `problem`, `why`, `fix`      | string                              | Markdown (inline code, bold, links, lists, fenced code), in plain words: one idea per sentence. No heading (one renders as bold text), no HTML (it stays text); only `http`, `https` and `mailto` links are links. |
| `comment`                    | string, optional                    | The text to post, whole. Required when `ownership` is `theirs`; optional on an `ours` review with an `mr`, where the page prefills the editor from `problem` and `fix` when it is absent. Up to 4000 characters. |
| `diagram.kind`               | `mermaid`, `svg` or `text`          | `mermaid`: [Mermaid](https://mermaid.js.org) source the page draws in its own colours, the way to show a sequence or a flow (`sequenceDiagram`, `flowchart`, `stateDiagram`); strict: no click, no HTML label, and a directive (`%%{init}%%`, front matter) cannot change the security level, the labels, the layout (dagre, `flowchart-elk` included), the theme, its CSS or its font; a source that does not parse shows as text with the parser's message. `svg`: inline SVG drawn by hand, for what Mermaid cannot draw, which the page sanitizes (no script, no event handler, no `foreignObject`, no external reference). `text`: preformatted, ASCII art or a Markdown list of steps. Up to 64 KiB. |
| `related[]`                  | object[], optional                  | Up to 4. Same shape as `path`, `line`, `excerpt`, `marks`.                                                                                                                                       |
| `addedAt`                    | string, optional                    | When it joined the review, set by `open.mjs` or `add.mjs`: the producer leaves it out. `/api/review` lists the findings in that order.                                                           |
| `lens`                       | string, optional                    | The name of the lens that found it (up to 40 letters, digits, `-` and `_`), set by `add.mjs --lens` when a reviewer of `/tranchant review` adds it; the page shows it on the finding. A producer's file may name one too; absent (most files, the threads of `/tranchant comments`), no lens found it. Never read from the id: a renamed lens and an imported file would break that. A verifier's amendment keeps it. |
| `thread`                     | object, optional                    | The pull or merge request thread the finding comes from, written by `comments.mjs` (see [`/tranchant comments`](#tranchant-comments)): `forge` (`github` or `gitlab`), `id` (GitHub's review thread node id, GitLab's discussion id), `url`, `comments` (1 to 100, the reviewer's first, then the replies: `author`, `body` up to 65,536 characters, a third party's Markdown, `at`, `url`), `outdated` (the code it was on is not at `line` in the head any more: `line` is only near it, its excerpt the code the comment read; the page puts it on its file's header) and `file` (on the whole file). Its `forge` is the review's `mr.forge` (`gitlab` when absent): a finding whose thread is on another forge, or in a review with no `mr`, is refused. A post on such a finding replies on the thread. |
| `verified`                   | boolean, optional                   | Set by `verify.mjs` once a verifier confirmed or amended it; read only when the review's `verify` is true. Like `addedAt`, left out when two findings are compared.                             |
| `verifiedBy`                 | string, optional                    | Who verified it when not Tranchant's verifier: a process's own step, `<stage> · <agent>`, set by `verify.mjs --by`; one line, 120 characters at most. Tranchant's verifier, confirming or amending it, removes it. |
| `origin`                     | string, optional                    | Where a process's finding comes from, `<stage> · <agent>` in the process's own words, its `lens` being `process` ([a process review](#a-process-review)); one line, 120 characters at most. A verifier's amendment keeps it. |
| `originAgent`                | string, optional                    | The agent a process's finding comes from: `px-<n>`, or `pr` for the runner's own work (`add.mjs --origin`), which counts it under that agent's stage; a verifier's amendment keeps it. |
| `disposition`                | string, optional                    | The process's own word for what to do with the finding (`Must resolve before MR`), which its `bucket` and `tag` translate; one line, 80 characters at most. A verifier's amendment keeps it. |

#### Topics

`Bugs`, `Security & Permissions`, `Breaking Changes` default to the `review`
bucket; `Tests`, `Conventions`, `Code Quality`, `Deprecation & Feature Flags`
default to `auto`. The producer sets `bucket` itself (the model's nature
overrides apply); the page groups by bucket (by the process's `disposition`
when it gives one), then topic, then `path:line`.

## `decisions.json`

```jsonc
{
  "version": 1,
  "findings": {
    "f-03": {
      "state": "fixed",
      "decision": {
        "action": "fix",
        "context": "keep the early return, no throw",
        "resolve": true, // a post on a thread: resolve it once replied
        "proposal": "…", // a post on a thread: the `at` of the agent's message whose proposed reply it started from
        "change": "…", // a fix asked in its thread's discussion: the `at` of the reviewer's message that asked
        "at": "…",
      },
      "comment": "…", // a post: the text as posted, when the reviewer edited it
      "question": {
        "text": "…",
        "options": [{ "label": "…", "description": "…" }],
        "multiple": false,
        "at": "…",
      },
      "answer": { "text": "…", "choices": ["…"], "at": "…" },
      "reason": "…", // dropped: the reviewer's words; failed: the error
      "posted": { "discussionId": "…", "url": "…", "at": "…", "resolved": true }, // `unresolved`: why resolving the thread failed
      "reply": { "text": "…", "resolve": true, "proposal": "…", "at": "…", "failed": "…" }, // a reply on its thread aside from the moves (settled, or its fix under way): on its way, or why it failed
      "replies": [{ "text": "…", "url": "…", "at": "…", "resolved": true, "proposal": "…" }], // the replies posted on its thread, shown in it until an import holds them
      "issue": { "title": "…", "body": "…", "url": "…", "ref": "#12", "at": "…" }, // an issue: url, ref, at once created
      "runs": [/* Run */],
      "events": [/* Event */],
      "cancellation": {
        "at": "…",
        "changed": ["src/people/usePeople.ts"],
        "steps": 4,
        "run": "r1",
      },
    },
  },
}
```

A finding absent from `findings` is `open`. Every field but `state`, `runs`
and `events` is optional.

### States and moves

| State     | Meaning                                                                   | Moved by                            |
| --------- | ------------------------------------------------------------------------- | ----------------------------------- |
| `open`    | Nothing decided yet                                                       |                                     |
| `queued`  | A fix, a post or an issue is decided; waiting for an agent, glab or gh    | reviewer (`fix`, `post`, `issue`, `change`, an answer) |
| `working` | An agent is on it                                                         | agent (`claim.mjs`)                 |
| `asking`  | The agent asked the reviewer something; it stopped                        | agent (`ask.mjs`)                   |
| `fixed`   | The working tree holds the fix                                            | agent (`done.mjs`)                  |
| `posted`  | The comment is on the MR                                                  | server (`post.mjs`)                 |
| `moved`   | Moved to an issue, to settle later; `issue.url` links it                  | server (`issue.mjs`)                |
| `dropped` | The reviewer rejected the finding                                         | reviewer                            |
| `skipped` | Deferred                                                                  | reviewer                            |
| `failed`  | The fix, the post or the issue failed; `reason` says why                  | hooks, server                       |
| `stopped` | The reviewer stopped the agent; `cancellation` lists what it left changed | reviewer                            |

Moves the store accepts:

- `fix`: from `open`, `posted`, `dropped`, `skipped`, `failed`, `stopped` → `queued`. From `posted`, the comment or the reply stays where it is (`posted`, `replies`): commenting never rules out the fix. An `asking` finding leaves only through `answer`.
- `post`: from `open`, `dropped`, `skipped`, `failed` → `queued`; refused unless `mr.diffRefs` is set and its `headSha` is the review's, whatever the `ownership`, and unless the decision or the finding carries a `comment`. On a finding with a `thread`, a reply: it needs an `mr` and the decision's `comment` (the reviewer writes every reply), never the diff refs. On a `fixed` or `posted` thread finding, or one whose `fix` decision is under way (`queued`, `working`, `asking`, `stopped`), a reply is no move: it is kept in `reply` while `post.mjs` runs, the state and the fix (its run, its Stop) stay, `posted` records it once on the thread and `reply` goes, a failure leaves `reply.failed` (`store.fail` with `reply`); one at a time, refused while a post is `queued` or a reply on its way, again as often as the thread is answered back. On GitHub, `postBlocker` refuses any post but a reply.
- `issue`: from `open`, `dropped`, `skipped`, `failed` → `queued`, with `issue.title` and `issue.body` (the title cut to one line of 255 characters, the body to 60,000); refused when either is empty. Any ownership, with or without an MR.
- `drop`, `skip`: from `open`, `queued`, `asking`, `failed`, `stopped`, or from each other → `dropped`, `skipped`. Never from `working`, `fixed`, `posted` or `moved`.
- `posted`, `moved`: the server's, from `queued` → `posted`, `moved`.
- `answer`: from `asking` → `queued`, with `answer` set; the server prints `FIX <id>` again.
- `stop`: from `queued`, `working` → `stopped`.
- `change`: from `open`, `posted`, `skipped`, `failed`, `stopped`, `fixed` → `queued`, a `fix` decision whose `context` is the reviewer's request and `change` the `at` of their message, asked in the discussion of a finding with a `thread` only (see [a discussion](#a-discussion)); a `question` and `answer` an earlier run left go. The one move that leaves `fixed`: a follow-up change.
- `claim`: from `queued` → `working`, starting a run; refused on a finding queued for a post or an issue.
- `done`: from `working` → `fixed`. `ask`: from `working` → `asking`. `hook.mjs ended` moves a `working` finding whose agent ended without either to `failed` (`reason`: `the agent ended without done.mjs or ask.mjs`).

A `fixed` or `moved` finding is final: no move leaves it (the reviewer
reverts by hand, or asks for a follow-up in a new review), but a `change`
its thread's discussion asks for; a reply on its thread is no move. A
`posted` one is final but for a fix (`fix`, or a `change` on a thread).

The page's one-shot button (Post all to do) acts on the `open` findings (To do
on the page) only, in list order; a selection may apply any move the table
allows, but a reply on a thread, which is written finding by finding. At start, the server prints `FIX <id>` again for every `queued` fix
and runs the queued posts and issues again, and the replies still on their way; a `working` finding is left to its agent.

### A run

```jsonc
{
  "id": "r1",
  "agent": "a3fbb6e8bc0e856d1",
  "model": "claude-opus-5-5",
  "startedAt": "…",
  "endedAt": "…",
  "outcome": "fixed",
  "summary": "Returned early while tenantId is undefined.",
  "changed": ["src/people/usePeople.ts"],
  "usage": { "models": [{ "model": "claude-opus-5-5", "input": 18204, "output": 9310, "cacheRead": 1203551, "cacheWrite": 61877 }] }, // optional
}
```

`outcome` is `fixed`, `asking`, `failed` or `stopped`; absent while running.
`agent` is the agent that claimed it: `claim.mjs --agent`, else the hooks
stamp it from the claim's Bash call. `usage` is what that agent spent
([what the agents spend](#what-the-agents-spend)), written once the agent
ended, whatever the run's outcome (`done.mjs` and `ask.mjs` end the run
before the agent's turn ends); absent, not reported.

### An event

```jsonc
{
  "at": "2026-10-30T15:44:57.469Z",
  "state": "working",
  "by": "agent",
  "run": "r1",
  "agent": "a3fbb6e8bc0e856d1",
}
```

`by` is `reviewer`, `agent` or `server`. Events are appended, never
rewritten.

## A discussion

`discussions/<finding id>.json`: the reviewer asks about a finding, an agent
answers. A discussion is not a decision: no move of the finding goes through
it, but a change the reviewer asks for on a thread (see
[change requests](#change-requests)).

```jsonc
{
  "version": 1,
  "messages": [
    { "by": "reviewer", "text": "Is this really reachable?", "at": "…" },
    {
      "by": "agent",
      "text": "Yes: the drawer mounts before … (Markdown)",
      "at": "…",
      "proposal": {
        // optional, each field too
        "fix": "Return early in the hook, not in the drawer.", // the fix's context
        "comment": "This crashes when …", // the comment to post, whole
        "drop": "The query always settles first: `useTenant` suspends.", // the reason to drop
      },
    },
    { "by": "agent", "text": "The agent ended without answering: ask again.", "at": "…", "failed": true },
    { "by": "reviewer", "text": "Go ahead, keep the early return", "at": "…", "change": true },
    { "by": "agent", "text": "Returned early in the hook.", "at": "…", "runs": ["r1"], "outcome": "fixed" },
  ],
}
```

| Field                 | Notes                                                                                                                         |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `messages[].by`       | `reviewer` or `agent`. A last message by the `reviewer` waits for the agent's answer: no other question until it comes.        |
| `messages[].text`     | The reviewer's up to 4,000 characters, plain; the agent's up to 8,000, Markdown.                                              |
| `messages[].proposal` | The agent's: `fix`, `comment`, `drop`, each up to 4,000 characters. The page offers **Fix with this** (a `fix` decision, `fix` its `context`), **Post this** (`comment` in an editor in the thread, then a `post` with what it holds) and **Drop with this reason** (a `drop`, `drop` its `reason`) on the last answer, when the finding's state allows the move. |
| `messages[].failed`   | `true`: its agent ended, was stopped or could not start before it answered, or `/tranchant stop` ended the wait; or the change asked for went no further (its `outcome` says how).                                                                  |
| `messages[].change`   | The reviewer's, `true`: it asks for a change to the code, or answers the question that change's agent asked.                                                |
| `messages[].runs`, `messages[].outcome` | The agent's, after a change: the runs it took since it was asked (answers included), when any started, and the state they left the finding in: `fixed` (its text the last run's summary), `asking` (the question), `failed`, `stopped`, `dropped`, `skipped`, or another state with `you decided otherwise` when another decision replaced the change (all but `fixed` and `asking` with `failed`). |

The reviewer may write while the finding is `open`, `skipped`, `failed` or
`stopped`: nothing settled, no agent on it; on a finding with a `thread`,
also once `fixed` or `posted`, the thread living on until it is resolved.
In any other state the discussion reads as it stands. On a thread, the
agent's `comment` is a reply: **Reply with this** opens the reply editor
with it, for the reviewer to change and send, and the `post` carries the
answer's `at` as its `proposal`. While the finding's fix is under way
(`queued`, `working`, `asking`), the discussion reads as it stands but the
last answer's reply is still offered. A reply on its way or sent with that
`proposal`, or with the proposal's text, takes it: the page says so under the
answer instead of offering it again; a failed one offers it again. A
discussion holds 60 messages at most.

Each question starts one agent (`tranchant:ds-<id>-<review>`,
`agents/discuss.md`), which reads the whole discussion again: one agent per
message, nothing kept alive between them. It counts among the three review
agents that run at a time, after the review's own. Its prompt gives the
finding's id, `REVIEW`, `SKILL`, `PROJECT`, `BASE`, `HEAD`, `RANGE`,
`OWNERSHIP`, then the finding and the messages as JSON, fenced. Its hooks are
a review agent's (`hook.mjs --reviewer ds-<id>`): no writing tool, Bash for
reading commands and its own `reply.mjs` only, on its own finding and review.
An agent that ends, is stopped or cannot start without answering leaves a
`failed` answer, as does `/tranchant stop` for a question still waiting for an
agent. A question asked again while the previous agent ends its turn waits for
it, then gets an agent of its own; one still waiting when the server starts
again is asked again. A discussion file this Tranchant cannot read (another
`version`, not JSON) reads as none and is never written over.

### Change requests

On a finding with a `thread`, the reviewer may ask for a change to the code
instead of asking a question (`POST /api/discuss` with `change`, the page's
**Change**), while the store's `change` move allows it: `open`, `skipped`,
`failed`, `stopped`, and `fixed` for a follow-up. The message lands with
`change: true`, the finding moves to `queued` with a `fix` decision, and the
server prints `FIX <id>`, never `DISCUSS`: no discussing agent reads it. The
agent is a fix's (`agents/worker.md`), with its locks, steps and **Stop**;
`claim.mjs` prints it the whole discussion, fenced with the finding, as
`discussion`, the request also its `context`; a `cancellation` a stop left
on a `fixed` finding goes with the change. Only the reviewer's messages
ask for a change: the discussing agent writes nothing, and a thread's
comments are data to both.

The message waits until the run ends, then the agent's result lands after
it, its `runs` and `outcome` set: `done.mjs` its summary, `ask.mjs` its
question, `hook.mjs ended` why it failed, the server's stop, drop, skip or
other decision why it went no further. The reviewer answers a question with
the asking form under it (`POST /api/answer`): the answer joins the
discussion with `change: true` and waits for the next run. Each of these
syncs (`syncChange`) mends what an earlier one could not write, as does the
next message and the server's start: one that failed never leaves the
discussion waiting for good.

While the change is queued or its agent at work, the discussion takes no
other message and shows the run's last step and **Stop**; while it asks,
the question and its form. A `fixed` result offers **View changes**, the
files its runs wrote (`GET /api/changes/<id>?run=<run>&run=…`) with their
diff as the working tree has them now, a later run of the finding on the
same file named in `since`. Each request is one more change on the same
finding: a `fixed` one queues again, and a `cancellation` an earlier stop
left goes, the run that fixed it having finished it.

## Waiting to start

`--no-start` on `/tranchant review` (`"start": false` on the tool), or the
settings' `startReview` off (**Start the review by itself**, on by default)
without `--start`, builds the lenses and starts no reviewer. The flag is
never saved. `prepare.mjs` writes in the plan why it waits (`wait`:
`flag` or `setting`; `battle` for `--battle`; `reset` once [Reset the review](#pause-stop-and-reset) wrote it), how many files the change has (`changed`), how many of them
each lens reads (`files`) and `others`, the lenses that could run but do
not: off in the settings (`off: true`), or reading none of its files. The
Lenses step builds the lenses that run, leaves the review `preparing` and
`lenses.json` `waiting` (with `wait`, `changed`, `own` for a run's own
recipe, and `choices` once the page sent some), its rows every lens the
page can turn on (an `idle` one is not built), and prints `WAITING`. A lens
that cannot be built refuses nothing there: its row says why.

A review of a group ([groups of lenses](settings.md#groups-of-lenses))
names it in the plan and in `lenses.json` (`group`), with what it says of
the group's lenses that do not run (`notes`: those removed since a review of
it last ran, said until one runs; those it names that are gone). A review
runs lenses picked one by one, or one group alone, never a mix: its rows
are the group's lenses alone, a lens off in the settings with
`offInSettings`, and no other lens can be turned on. A plan that runs the
group's process has `process` in `lenses.json` (`{ name }`, with
`cleaning` and its `reason` or `changed` when its source changed,
[below](#a-process-review)), and may have no row, or none on: Start then
runs the process alone. The page's **Runs** choice
(**Lenses, picked one by one** or **A group**, and its **Group** select)
sends Build the lenses again with `group` in the choices (`null`, lenses
one by one): the plan is made again with that group, the switches for this
review starting again from it; Start waits for the rows of the group picked
(409 until then). A review in stages shows its process's steps as its
import read them (or that none were), who writes the summary and who
verifies, or that it does not run with `runProcesses` off. With a group,
**Save these switches in the group** replaces Remember: on Start, a lens
turned off leaves the group, which keeps one at least unless it runs a
process; the settings are not written.

The page's center shows why it waits, the target, the lenses that run and
the files each reads, the agents, the tokens it should spend (below), a
switch on each lens, **Remember these choices** and **Start the review**,
refused while a lens that is on cannot be built. A switch acts on this
review only; checked, Remember saves them on Start as Settings › Lenses
does (a recipe's lens in `disabledLenses`, an added lens in its
`lens.json`). Start writes `choices.json` and prints `START <review id>`;
the hooks run `lenses.mjs --start`, which makes the plan again from the
settings as they stand, applies the choices, builds the lenses on and goes
on as any review, or back to `waiting` when one cannot be built. **Build
the lenses again**, and the way back from Settings once they changed,
print `BUILD <review id>`: `lenses.mjs --replan`, waiting still. Either
runs `lenses.mjs --check` first, on the lenses then on: one whose source
changed is cleaned again before the build, as at the first one. A plan
that cannot be made again (the settings or the recipe unreadable, git
failing) leaves the last one standing, the review waiting, and says why in
`lenses.json`'s `problem`; it never falls back on the default settings.
The server takes no second Start or Build until `lenses.json` moves (409),
nor `remember` on a run's own recipe; Remember checks the settings file
before it writes anything. `/tranchant stop` refuses a review that waits,
or whose Start is at work.

**The estimate.** While a review waits, `/api/review` answers `estimate`
(`lib/estimate.mjs`), from the project's past reviews created before it,
the 20 whose `review.json` was last written: their `review.json` and their
run files' `end` steps (their `findings/` for the averages below), each review's sums kept in the
server's memory while those files stay the same (a `complete` review is
read once). A file that is not a regular file, or past 16 MiB, leaves its
review out; so does a `review.json` that does not parse or has no date:
said once on stderr, never a failure. Per lens that reads a changed file,
on or off: the median of its reviewer's tokens per file read (`files` on
`review.json`'s `lenses`) over its last 5 runs, times the files it reads
now, plus the median of its verifications (one per finding, its verifiers
summed, left out when one has no whole figure) times the median of the
findings it sent to verification over the same runs. A run is skipped when
it read no file or its reviewer has no whole figure (none, or `partial`);
its history stops at the first run whose prompt `hash` is not the row's
(`hash` on a ready row of `lenses.json`; a lens not built takes its last
run's), back to it later or not. A lens with no past run is left out.
`estimate` is `{ recorded, summary, lenses: [ { name, tokens, perFile, runs, reviews } ] }`:
`recorded` whether a past review recorded any figure, `summary`
`{ tokens, reviews }`, the summary agent's median over the last 5 that have
one (`null`: none), `reviews` the past reviews' folder names a figure comes
from. The page sums the lenses its switches turn on (one that cannot be
built left out) and the summary: the **Tokens** fact (`about 3.5M tokens`,
from how many past reviews, and the lenses on with no past run, not
counted), `~` on each row, the figure beside Start. With a figure, the
token note past 12 reviewers goes; with none (`recorded` false, or no lens
on with a past run), the fact says why and the note stays.

**A lens's average.** The same scan gives Settings › Lenses each lens's
average a review (`history` on `/api/settings`'s lenses, see
[the settings file](settings.md)): over its last 10 `complete` and
`verify` reviews of the project that no stop cut, the one the page serves
included, since its prompt `hash` last changed (the lens as built now; one
that cannot be built takes its last run's), its reviewer's and its
verifications' tokens, and its findings a verifier confirmed (`verified`; a
finding counts for the lens its `lens` names, never one read from its id).
A review run without verification confirmed nothing and is skipped, as is
a run whose reviewer or one of whose verifications has no whole figure, or
a finding it landed had no verifier. A finding's file past 256 KiB, or that
cannot be read, leaves its review out of the averages, said once on stderr;
its tokens still count for the estimate. On the page, a lens's line divides
its tokens by its confirmed findings (none confirmed, no ratio); a group's
sums its lenses' averages still there, the ratio over the sums, those with
none named and left out.

## A battle review

A battle runs two groups of lenses
([groups of lenses](settings.md#groups-of-lenses)) on the same change at
the same time, then compares what each found. It is one review: one
envelope, one queue (`maxReviewAgents` review agents at a time, taking
turns between A and B), one set of findings, each counting for the group of
the lens that found it.

**Planning.** `/tranchant review --battle A,B` (`battle` on the tool, not
with `--recipe` nor `--group`), or the ready screen's **Battle review**
tab, plans each group's lenses as a group's review plans them
(`lib/battle.mjs`), then merges them: a lens in both groups, the same
scope, name and paths, runs once and counts for both (`side: "both"`); the
others run for their group (`a`, `b`), the shared ones first, then A's and
B's in turn. **Run the shared lenses twice** (`twice`) runs a shared lens
once per group, measuring how much its findings vary from run to run: the
noise any comparison of two groups has to beat. A lens of A and one of B under the same name that are not
the same lens, or a shared lens run twice, run under `<name>-a` and
`<name>-b` (`of`, its own name, on its row), its prompt told to number its
findings after that name, and is cleaned again under its own; a name that
two lenses would still take refuses the battle. The two groups must differ, both be the
project's, and each have a lens that reads the change; a battle waits for
**Start the battle** unless `--start`, its plan's `wait` being `battle`
(`flag` with `--no-start`).
The plan, `lenses.json` (`battle`, each row's `side`) and, once it runs,
`review.json` (`battle`) name it. The switches do not apply to a battle, and
there is nothing to save: Start with `remember` answers 409.

**The page.** While it waits, the **Battle review** tab shows group A and
group B, their lenses (the shared ones dashed), what is only in A, in both,
only in B, the reviewers it runs, and **Start the battle**, disabled while
A and B are the same group, the battle picked is not built yet, or one of
its lenses cannot be built; with fewer than two groups, a link to Settings
› Lenses › Groups, and the groups' file's problem when it cannot be read. Picking A, B or
the twice box sends Build the lenses again with `battle` in the choices;
the **Review** tab sends it with `battle: null` and the default group. While
it runs, the progress panel shows the shared lenses above A and B side by
side, each with its own lenses, its verifiers, what its agents do now, its
findings, its tokens (its lenses', the shared ones counted in both) and its
time. The header's **A · B · Compare** switch shows one group's findings,
the usual list, diff and detail; each finding says `A + B` (a shared
lens's), `also B` (paired with one of B) or `only A`, and its detail says
whether the other group found it, with **Open it in B**; a finding of no
lens of the battle shows in both, `no group`. Switching groups clears the
selection: a batch acts on the findings shown. **Compare** opens once the
review is done or stopped.

**Pairs.** A finding of a lens of A and one of a lens of B pair when they
are on the same file and topic and their lines (the anchor and the marks')
lie within three lines of each other, the closest first, each finding in
one pair at most. **Not the same** splits a pair (`POST /api/battle/split`,
kept in `battle.json`): each then counts for its group alone. A pair is
settled once: while one of its findings is open and the other is not, the
open one reads as the other, and a decision on it goes to the other (a
refusal names the one asked). Split, it is its own again, open, said.

**Compare.** A scorecard with A and B as columns: findings, found by both,
only this group, needs review · safe to auto-fix, each disposition a
process gave, dropped by the verifier
(a verifier whose finding is gone), kept by you (fixed, posted, moved to an
issue), dropped by you, reviewers, tokens and time (from the earliest step
of a group's agents the page has to the latest: about, an agent's oldest
steps past its last 50 not counted), the better side marked ▲ where more or fewer is
better. Then the findings found by both (a shared lens's, and the pairs),
those only A and only B found, and **Copy as Markdown**, the findings'
titles escaped to plain text.

The verifier knows a battle: a finding is a duplicate only of an earlier
one whose lens runs for every group its own lens runs for, so what both
groups found is never merged away.

## A process review

A team's review skill often runs in stages: a plan, agents that share a
context, a stage that reads what they found. Imported as a flat set of
lenses, it runs but does not review. A group may instead hold the skill's
process, as written (`process` in `groups.json`,
[groups of lenses](settings.md#groups-of-lenses)); with the settings'
`runProcesses` on, a review of that group runs it whole (on Claude Code
2.1.332, where its hooks reach the agents the runner starts: `agent.spawn`
with `parentAgentId`, `tool.call` with their `agentId`):

1. `prepare.mjs` puts the group's `process` in the plan; the group may then
   have no lens. Off, `group: <name>'s process does not run` is said on
   stderr and the group's lenses run alone.
2. `lenses.mjs` builds the runner's prompt: `agents/review/process.md`, the
   contract, the names of its stages (the group's `stage` steps, in their
   order), then the process's file fenced, stored as a lens's is
   (`<state>/lenses/<sha256>.md`). It records `process` in `review.json`,
   with those stages as `steps`, and prints
   `PROCESS {prompt, summary?, verification?}` after the `LENS` lines.
   A file that cannot be read, empty or past 256 KiB refuses the review as a
   lens that cannot be built does, its `refusal.lens` being `process`.
3. The hooks queue one runner (`tranchant:pr-process-<review>`, run file
   `pr-process`), beside the group's lenses, with Tranchant's tools and
   `Agent`. Its prompt gives `SUMMARY` and `VERIFICATION`, the slots. It
   runs every step of the process in order, and never removes, reorders or
   adds one. What the process does once its review is done (post, fix, ask,
   its own report's format) is the page's: its findings go through `add.mjs
   --lens process` (its hooks refuse any other lens), numbered `process-<n>`,
   with `origin`, `originAgent` (the agent that found it) and `disposition`, which its prompt tells it to add in one
   call once the process's verification ends (a JSON array); its tables through
   `report.mjs`. A brief the process shares with its agents goes through
   `brief.mjs` to `process/brief.md`, whose path each agent's prompt names
   instead of a copy. Its hooks let it give verdicts (`verify.mjs`, several
   ids in one call) on its own findings only, and remove none.
4. The agents the runner starts are the process's own types, or
   `general-purpose`: not Tranchant's, so their settings hooks are not
   ours. The hooks module does for them what those would: a spawn under
   the runner (or under one of its agents) is refused once the review
   stopped, or past `maxReviewAgents`, which counts every review agent at
   work but the runners, unless none of the runner's agents runs; refused,
   it says to wait for one with `wait.mjs --one` and start it again. A hook
   never holds it for a place: a dispatch reads `$.state` at one moment and
   would never see one free. A pause refuses none: the runner is at work,
   and its agents are its work. Else it is recorded as `px-<n>`, its run
   file's `start` step naming its `type`, its `parent`, the `stage`
   running when it started and its `part`: the runner opens each Agent
   call's description with it, in brackets, 40 characters at most (`[S1]
   Retry after a timeout`), as the stage's `parts` says when the process's
   import read them. Each of its tools outside `Read`, `Grep`,
   `Glob`, `Bash`, `Agent`, `TodoWrite` and `SubagentHandback` is refused,
   `mcp__tranchant__open` included; each one allowed goes through `hook.mjs
   pre --reviewer px-<n>` (its Bash: reading commands only, no review script)
   and `post`, which record its steps. Once its turn ends, its answer is
   written to `process/<agent id>.md`: the report it handed back with
   `SubagentHandback` (in Claude Code 2.1.332, a background agent's only way
   to deliver one), as Claude Code made it safe; a turn aborted leaves none.
   From its spawn on, before it is recorded too,
   its tools are guarded, and a check that fails (a hook that throws,
   `hook.mjs pre` that fails or answers anything but its JSON) refuses its
   spawn or its tool; one that could not be recorded is stopped. Pause now, Stop the review, `/tranchant
   stop` and Reset end them with the runner; Pause now queues the runner
   again (`again`: it runs the process from its first step, its findings
   kept), never its agents. A review agent's notice to the session, once
   its end is recorded, is kept out of the conversation: an agent stopped
   after its runner notifies the session, not the runner.
5. They run in the background, and their end does not wake the runner:
   `wait.mjs <stage>` returns once every agent of the stage ended, with each
   one's answer file; `--one`, once one of those running ended, an `ANSWER`
   line for each that ended meanwhile.
6. **The two slots.** The summary and the verification are Tranchant's own
   steps. A group whose process does the same work fills the slot:
   `summary: "process"`, no summary agent is queued, and the runner writes
   the summary with `summarize.mjs` from the process's own step;
   `verification: "process"`, no Tranchant verifier starts on a `process`
   finding, and the runner gives the process's verdicts with
   `verify.mjs <id> <id>… --by "<stage> · <agent>"`, one call per `--by`,
   recorded as `verifiedBy`.
   `both`: the process's step runs, and Tranchant's as well, the last to
   write winning: Tranchant's summary agent may write the summary after the
   runner's, and its verifier's verdict removes `verifiedBy`. Absent:
   Tranchant's alone (the process's own such step still runs, as written).

```jsonc
// process/stages.json, written by stage.mjs, `usage` by the hooks
{
  "stages": [
    {
      "name": "Scenarios",
      "state": "done",
      "startedAt": 1764500000000,
      "endedAt": 1764500300000,
      "usage": [
        {
          "run": 1,
          "atStart": { "models": [/* … */] },
          "startedAt": 1764500000000,
          "atEnd": { "models": [/* … */] },
          "endedAt": 1764500300000,
          "agent": "a7f3c2e1",
        },
      ],
    },
    { "name": "Review wave", "state": "running", "startedAt": 1764500400000, "runs": 2, "expect": 12 },
  ],
}
// process/reports/scenarios.json, written by report.mjs: its file named after its title
{
  "title": "Scenarios",
  "columns": ["Scenario", "Status"],
  "statuses": { "Must resolve": "broken", "Clear": "ok" },
  "rows": [{ "cells": ["Retry after a timeout", "Must resolve"], "status": "Must resolve", "details": "Markdown" }],
  "publishedAt": 1764500100000,
}
```

The runner names each stage as the review's `steps` name it; a stage they
do not name, its own way. 80 stages at most (every stage a plan may hold, and as many of its own), each `state` `running` or
`done`, its name one line of 160 characters. A stage started again (a
loop, a second pass, the runner run again after Pause now) runs again in
its place: `startedAt` its last start, `runs` how many times it started,
2 or more, `endedAt` gone until it ends again; `wait.mjs` on it waits for
the agents of its last run alone. `expect`, given on a start
(`--expect <n>`, 0 to 999), how many agents it starts. `usage`, one mark
per run of the stage (`run`, 1 to `runs`), holds the runner's own figure as
the agent list read it when the runner said the run started (`atStart`, at
`startedAt`) and ended (`atEnd`, at `endedAt`), and the runner's `agent`:
the hooks read it as the runner calls `stage.mjs`, and write it once
`stage.mjs` answered (`hook.mjs stage`), once per run: a start on the run
the stage is on, an end on the run it last ended (`end A && start A` in one
call closes the run before); the runner's spend in a run is the
difference. A mark that is not sound is left out, never the
stage: the split then finds that run unmarked, and says so. A `stages.json`
that cannot be read is refused, never written over. A report has a title of 80 characters, 1 to 8 columns
of 40, 200 rows, a cell of 300 characters, `details` Markdown of 4000, a
row's `origin` the agent a candidate comes from (`px-<n>`, or `pr` for the
runner's own; the runner gives it in the table of the candidates its
verification decides on), and
`statuses` the tone of each status word (30 characters) the process uses:
`ok`, `broken`, `uncertain` or `none`. 32 reports at most; its file is
named after its title, lower-cased, its other characters `-`, cut at 60:
two titles alike so replace each other, the first one's `publishedAt`
(set by `report.mjs`, never by the process) kept; a file that says none
(an older Tranchant's) takes the time of its next publication. An answer past 65,536 characters
is cut, and said; one that could not be written is said in a toast. The
brief (`process/brief.md`, Markdown) takes 65,536 characters at most, and
written again replaces the first.
Reset removes `process/` whole.

The page shows the stages as chevrons: a stage done green, the last one
started still running filling in blue with its agents that ended, out of
those it said it starts when it said so (`3 of 12 agents ended`), striped
when it started none and said none. A review whose `process` has `steps`
shows them from the start, numbered by their place in the plan (a number
the plan's words start with left out), each greyed until the runner starts
it, filled by its name; one never started reads `skipped` once the review
is done, `not reached` once it is stopped. A stage run again says how many
times (`×2`), and fills with its last run's agents, out of what that run
said it starts; it lists the agents of every run. A stage the plan does not name is shown all the same, `not in
the plan`, after the last planned stage started before it. With no
`steps`, the stages show as the runner names them, in the order they
started. A stage the runner never ended (one Pause now cut, as the runner
starts over, or one left running once the review is paused, stopped or
done) says so. The runner's agents show under their
stage, by what their Agent call said they do; those under no stage the
process reported, under Agents. Tranchant's own agents (its summary agent,
the group's lenses, its verifiers) show in a row of their own. A process
that reports no stage still shows its agents and its findings, and says so;
stages or agents that cannot be read are said, never taken for none.

Its reports are linked under the agents, and `#reports` shows them in place
of the review (`#reports/<slug>` scrolled to one), in the order their titles
were first published, a file that says no `publishedAt` first, by name: each
one's columns and rows as the process wrote them, a row that has `details`
opening on them. A row's `status` is coloured by its tone, in the cell that
holds the word, or in a Status column added once a row's word is in none of
its cells; above a report of several rows, each word is counted. A report
that cannot be read is left out and named, the others still show, and so
are the files past 32, by name; a folder that cannot be read is said, never
taken for no report.

A finding's `origin` shows on its row and in its detail's **Found by**, with
who verified it (`verifiedBy`, the process's own step, else Tranchant's
verifier once it confirmed it, in a review that verifies) and the process's
`disposition`. A finding's `disposition` groups the list in place of its
bucket, in the order the report it published as `reports/verification.json`
first names each (its rows' statuses, then their cells), the others as they
first appear; those with none stay under their bucket. Its bucket, which
still decides **Safe to auto-fix**, shows as a chip on its row, and the bar has one chip per disposition, its findings
still to do. Once a
finding names an origin, a filter above the findings narrows them to one
origin's, or to those no step of the process raised; changing it empties the
selection, and opening a finding it hides (from the agents' panel) lifts it.

### Its spend, split

A process review's tokens are split on the Tokens screen's **By stage** tab
(`usage.process` in `/api/review`), from what the review folder holds, for
any process: one that names no `parts` is still split by stage and agent.

- **The runner by stage.** Its figure at each run's start and end
  (`stages.json`'s `usage`), in the order they were marked, cuts its whole
  figure into stretches: each goes to the stage started last that still
  ran, before any stage to *setup*, between and after them to *outside*.
  They sum to the runner's figure. Marks are trusted only whole: every run
  marked at its start and, once ended, at its end, by one runner that ran
  once (a runner run again counts from 0), none past its figure once it
ended (while it works, its figure lags the list's). Otherwise
  (the reason in `problems`), or with no mark, its turns in
  [the ledger](#the-ledger-of-turns) split it, each to the stage it was taken
  in, what the ledger misses left *unsplit*; with neither, it is all
  unsplit. This way stays for the reviews whose marks are missing.
- **The agents by stage and part.** Each `px-<n>`'s figure (its `end`
  step's `usage`) goes to the `stage` and the `part` of its `start` step;
  one with no stage to a row of its own.
- **The funnel.** Per stage, the candidates (the rows of the process's
  reports whose `origin` names one of that stage's agents; none names an
  origin, none counted), the findings added from them (`originAgent`; a
  finding with none, added before `--origin`, counts in no stage), and those
  of them kept: standing, confirmed by a verifier when the review verifies,
  not dropped; then the stage's tokens per finding kept. The runner's own
  (`pr`) count apart; an origin no agent's stage holds counts in the row of
  no stage.

`usage.process`, `null` for a review with no process, in tokens:

| Field | Holds |
| --- | --- |
| `total`, `runner`, `running`, `partial` | The process's figure (its runner and its agents), the runner's, whether the runner still works (a stage's own `running` says its agents do), and whether a run of the runner reported no figure or a partial one: its rows are floors |
| `splitBy` | How the runner was split: `marks`, `ledger` or `none` |
| `setup`, `outside` | The runner before the first stage, and between and after the stages; `null` when nothing split it |
| `unsplit` | The runner not split: 0 split by its marks, what the ledger misses split by it, all of it with neither |
| `stages` | `[ { name, shown?, parts?, runs?, runner, agents, tokens, running?, children, byPart, funnel } ]`, in the plan's order, then the stages it does not name as they started; `name` `null` for the agents under no stage and the origins no stage holds, last; `runner` `null` when nothing split it |
| `children` | `[ { name, description?, part?, tokens, partial?, running?, turns? } ]`, a stage's agents, the costliest first |
| `byPart` | `[ { part, agents, tokens } ]`, a stage's agents summed by their part, in the order of its costliest agent |
| `funnel` | `{ candidates, added, kept, perKept }`, `candidates` `null` when no row names an origin |
| `runnerFindings` | The runner's own: `{ candidates, added, kept }` |
| `difference` | The process's total less every row, shown on the page with its share, never hidden |
| `problems` | What could not be read, or not trusted: the process's files, the ledger (its lines left out included), the runner's marks |

## Pause, stop and reset

The page's progress panel of a `/tranchant review` that runs has two
controls with two intents, **Pause** (I'll come back to it) and **Stop the
review** (I'm done with it), and a stopped one has a third, **Reset the
review**. Pause and Stop never touch a fix, a discussion or a post under
way: those belong to the findings, not to the review; Reset is refused
until they end.

- **Pause** writes `paused`: no agent of the review's queue starts, those at
  work finish theirs and their findings land (*Pausing*). **Pause now**,
  while it pauses, ends them; each is queued again first and runs from the
  start on Resume: its run file ends with an `end` step labelled
  `Interrupted` (`outcome: "interrupted"` in `/api/review`), and the page
  says *interrupted · runs again on Resume*. Once none runs: *Review
  paused*. **Resume**, paused or pausing, starts the queue where it stopped;
  with nothing left, the review completes. A reviewer queued again is told,
  in its prompt, that the findings of its lens landed already: to add none of
  them again, and to number its own after theirs.
- **Stop the review**, paused or not, asks first, inline: **Keep it
  running** (*Keep it paused*), **Stop the review** or **Stop and reset**. It
  writes `stopped`: the agents at work end now, the queued ones never start,
  there is no Resume, and the hooks complete the review. The lenses left are
  *not covered*; the findings that landed stay to read and settle. Stop,
  Pause now and Reset free the agents' places: a question, or another
  review's queued agent, gets one (an agent TaskStop did not end keeps its).
- **Reset the review** (and **Stop and reset**), the one control of a
  stopped review, with no confirmation (the stop had one): `reset.mjs`
  removes its findings and their decisions, keeps its plan file
  (`wait: "reset"`), which `lenses.mjs --replan` rebuilds from the settings
  as they stand, and brings the page to **Ready to start the review**
  ([waiting to start](#waiting-to-start)), the lenses it ran on turned on. **Start the review** runs it again from scratch, on the
  same commits (`headSha`): a fix already made stays on the working tree,
  where the reviewers read the files, but in the diff only once committed and
  reviewed again. It removes everything (findings, decisions, runs,
  discussions, review agents' run files), so it is refused (409, and the
  page's buttons are disabled, naming them) while a finding is `queued`,
  `working` or `asking`, or its discussion waits for an answer
  (`store.underWay()`): Reset is refused until it ends, never cut short.

An agent the hooks' TaskStop does not end runs on: a toast says so, its run
file gets a note `Could not be stopped: runs until its turn ends`
(`stuck: true` in `/api/review`, shown running), Pause now does not queue it
again, it keeps its place, and Reset is refused (409, and by the hooks) until
its `end` step. A note older than the moment the Claude Code session that
runs the server first served a review (the hooks pass it,
`TRANCHANT_SESSION_SINCE`) counts for nothing: the agent ended with the
session that ran it. An agent whose turn ends while it is stopped, or that
the list says completed, ended its work: its `end` says `Ended`, and Pause
now does not queue it again (a turn the stop itself aborts, `isAborted`,
does not count); one that failed, was killed or is no longer
listed ends stopped, and Pause now queues it again.

`/tranchant stop` still ends everything it can, a paused review's agents
included, and says how many agents TaskStop left running (a toast names each).

## The run files

One JSON object per line, as the hooks record the agent's tools:

```jsonc
{ "at": 1761838297469, "kind": "start", "label": "Started", "state": "done", "model": "claude-opus-5-5" }
{ "at": 1761838298102, "kind": "read", "label": "src/people/usePeople.ts", "state": "done" }
{ "at": 1761838301540, "kind": "edit", "label": "src/people/usePeople.ts", "file": "src/people/usePeople.ts", "state": "running" }
{ "at": 1761838304011, "kind": "bash", "label": "pnpm exec vitest run src/people", "state": "failed", "detail": "…" }
{ "at": 1761838310200, "kind": "note", "label": "Early return added; the drawer test passes.", "state": "done" }
```

`kind` is `start`, `read`, `edit`, `write`, `bash`, `search`, `note` or
`tool`; `state` is `running`, `done` or `failed`. An `edit` or `write` has
`file`, its path from `project` (`../` outside it): outside the repository, its
`label` is only the file's name. The server watches the
folder and tells the page to reload. A run that ends moves its file to
`.history.jsonl`.

A review agent's file, `reviewers/<name>.jsonl`, holds the same steps: the
hooks write its `start` when it starts (its label says the lens or the
finding), its tools and its notes (whole, line breaks kept, up to 8,000
characters: the page shows its last as the lens's report), and an `end`
step when it ends (`done`) or
is stopped (`failed`). It is never moved: `/api/review` lists every review
agent, running until the `end` after its last `start` (an agent Pause now
ended starts again in the same file); one whose session closed before it
ended keeps showing running. A reset removes them all; a review agent's step
that lands on a review back to `preparing` is not written. A verifier's
`start` carries its finding's `lens`, and an `end` its agent's `usage` when
it was reported. Each tool step done carries `size`, its result's size in
characters as the model reads it (from the hooks module for a process's
agent, else from Claude Code's `tool_response`: a Read's file, a command's
output, else its JSON), and a `read` its `path`, the file from `project`
(`../` outside it).

## What the agents spend

Every agent the hooks start has its tokens recorded: the summary agent,
the reviewers, the verifiers, the discussing agents, the fixes' agents and
the cleanings. `/api/review` sums it; the page shows the total in the
header's chip and opens it, by agent kind and by lens, on its Tokens screen
(`#tokens`); a finding's Run section shows each of its runs', its
verification's and its discussion's, and their sum.

**The figure.** One shape everywhere, read by
[`format.mjs`'s `readUsage`](../skills/tranchant/scripts/lib/format.mjs):

```jsonc
"usage": {
  "models": [
    { "model": "claude-sonnet-5-5", "input": 18204, "output": 9310, "cacheRead": 1203551, "cacheWrite": 61877 }
  ],
  "usd": 0.84, // optional: /cost's estimate, never a bill
  "hasUnknownPrice": true, // optional, as Claude Code sets it
  "partial": true // optional: a last reading, not the agent's whole figure
}
```

One entry per model that answered the agent, 8 at most (past 7, the rest
summed as `other`, in a sum too), each with the four counts the API
reports, integers from 0 to 10¹²; `model` follows the settings' rule
(`[\w.:-]`, 80 characters at most); `usd` from 0 to 10⁹. Anything else, wherever
it comes from (a fix's agent can write the state folder), reads as **not
reported**: never as zero, and a sum never fails on it.

**Where it comes from.** The hooks read the agent's entry in Claude Code's
agent list (`usage`, `cost.usd`, `cost.hasUnknownPrice`) where each kind's
end is recorded: a fix's end, normal or stopped; a review agent's `end`
step, whichever path writes it (its turn's end, its report first, a stop, a
reload); a cleaning's check. A stop reads the list right after TaskStop,
before Claude Code drops the agent. Meanwhile the hooks keep each agent's
last figure, from a live read or from its turn's end (`turn.complete`'s
`usage`). An agent the list no longer holds at its end is written with that
figure, `partial`; with none, it is not reported. A figure that goes down
(`/clear` or `/resume` in the session start its count over) never replaces
a higher one: the higher stays, `partial`. The agent list holds usage from
Claude Code 2.1.326; on an older one, the turn's figure is the one written,
`partial`, and an agent whose final report reaches the hooks before its
turn's end is not reported.

**Where it is kept.**

| Agent | Where | Written by |
| --- | --- | --- |
| A summary agent, reviewer, verifier or discussing agent that ended | `usage` on its `end` step in `reviewers/<name>.jsonl` (Pause now: each agent's `end` its own) | The hooks |
| A fix's agent that ended | `usage` on the run it claimed in `decisions.json` | `hook.mjs ended --usage <json>`, after the finding is failed and its locks released: an unsound figure only goes unreported |
| A fix's agent that ended before its claim | `usage.json`'s `unclaimed`: `{ finding, agent, usage }` | `hook.mjs ended --usage` |
| A cleaning that ended | `usage` in its `cleaning.json`, beside `review` when a review cleaned it again | `clean.mjs --check [--stopped] --usage <json>` |
| An agent at work | `usage.json`'s `live`: `{ key, agent, at, usage }`, `key` its run file's name (`rv-bugs`, `vf-f-03`, `cl-…`) or `fix:<id>`, replaced at each write; a review agent's or a fix's removed at its end, a cleaning's ignored once it is checked | `hook.mjs live`, from the hooks, every ten seconds at most on the agent's steps, one write at a time; a cleaning only while a review waits for it |
| What a reset removed | `usage.json`'s `reset`: `{ kinds: [ { kind, agents, usage } ], lenses: [ { lens, reviewer?, verifiers? } ] }`, added to at each reset | `reset.mjs`: read before it removes anything, written once it did, so a reset refused or retried counts nothing twice; best effort, it never refuses a reset |

`usage.json` is `{ version: 1, live, unclaimed, reset? }`; a reset empties
`live` and `unclaimed`, and keeps the file: the review cost what it cost.
One that cannot be read, or of another version, is never written over: the
totals then read as `partial`.

**Attribution.** A fix's figure goes to the run its agent claimed; a
reviewer's to its lens (`rv-<lens>`); a verifier's to its finding and to
the lens on its `start` step (the hooks' `start`, the one with `model` and
no tool `id`), so a finding its verifier removed keeps its verification on
its lens; a discussing agent's to its finding. A lens the review cleans
again (its source changed) names the review in its `cleaning.json`
(`review`, from `clean.mjs --again --review`): the review counts it, stopped
or failed too. A cleaning from Settings › Lenses names none, and belongs to
no review.

**What `/api/review` answers**, as `usage`:

| Field | Holds |
| --- | --- |
| `total` | Every agent's figure summed, what resets removed included; `null` when no agent reported one |
| `kinds` | `[ { kind, agents, usage } ]`, `kind` `summary`, `reviewers`, `process` (a process's runner, `pr-process`, and the agents it started, `px-<n>`), `verifiers`, `fixes`, `discussions` or `cleanings`; a kind with no agent left out |
| `lenses` | `[ { lens, reviewer, verifiers, tokens } ]`, the most tokens first |
| `findings` | `[ { id, fixes, verifier, discussion, runs, unclaimed, usage, running? } ]`: `fixes` every fix's agent summed; `runs` `[ { id, usage, running? } ]`, one per run of `decisions.json` that has an `id`; `unclaimed` the fix's agents on no run (ended or at work before their claim); `verifier`, `discussion` and `unclaimed` `{ usage, running? }`, or `null` when the finding had no such agent (`usage` `null` when its agents reported nothing); `running` while one of its agents works |
| `reset` | `{ usage, kinds, lenses }`, or `null` with no reset |
| `notReported`, `partial` | The agents with no figure, and with a partial one, by run name (`rv-bugs`; `rv-bugs#1` and `rv-bugs#2` once Pause now started it again; `fix:f-03:r1`; `cl-…`) |
| `running` | Whether an agent counted still works: a live figure older than `TRANCHANT_SESSION_SINCE` is no longer live, and counts as `partial` |

Each figure there is the shape above with `tokens`, its four counts summed
over every model. A sum is `partial` when a part is, or is not reported;
`usd` only when every part reported has one.

**The files that cost the most.** `usage.files`, the costliest twelve, each
`{ path, reads, size, sizeTokens, tokens, agents }`, is an estimate from the
review agents' run files: each `read` step's `size`, four characters a
token, times the turns of its agent's run from that read to the run's end,
which send it again from the cache (its turns in
[the ledger](#the-ledger-of-turns) when it holds them, else its tool steps
done after the read). `size` is its largest read, `sizeTokens` that in
tokens. The
Tokens screen shows them on its **By file** tab.

### The ledger of turns

`ledger.jsonl` holds one line per response of a review agent (`sm`, `rv`,
`pr`, `px`, `vf`, `ds`, and a cleaning's `cl` the review counts), appended
at the agent's end, never one write per turn:

```jsonc
{ "at": 1764500012000, "agent": "px-3", "turn": 4, "stage": "Scenarios", "part": "S1", "usage": { "models": [/* … */] }, "reads": [{ "tool": "Read", "path": "src/api/retry.ts", "size": 18230 }, { "tool": "Bash", "command": "git diff BASE HEAD -- src/api", "size": 9120 }] }
```

The hooks module takes each response's own figure from `turn.step`'s
`usage` (Claude Code reports it there from 2.1.318: no read of the agent
list per step), the stage in force (the runner's, as its `stage.mjs`
answered; a child's, the one it was started in) and the agent's `part`,
and the tool results the turn read since the one before (`tool.call`'s
result: its tool, a Read's file from the project, a Bash command on one
line of 200 characters, its size in characters). They are kept in memory,
as a dispatch's `$.state` reads one moment, and lost with a reload of the
module, an agent whose end never comes or a cleaning stopped: the ledger
is a floor. It is written once the agent ended, never waited for:
`hook.mjs ledger` refuses it for an agent whose run file a reset removed
since (a cleaning's agent has none in the review: its cleaning records it)
and past 64 MiB, which the ledger is read whole within. A
line that is not sound is left out on reading, and counted in
`problems`; a reset removes the file.

**Across reviews.** The header's **Metrics** link opens the project's
reviews (`#metrics`), whichever one the page serves: what each spent, by
kind, and what its lenses' findings came to.
[`metrics.mjs`](../skills/tranchant/scripts/lib/metrics.mjs) reads the
review the page serves and the last review folders written, 30 in all (by
their `review.json`'s modification time), each as `/api/review` sums it,
what a reset removed counted in its kind. A folder that cannot be read,
whose `createdAt` is not a date, or that holds a file that is not a regular
file or is larger than 16 MiB, is left out and said once on stderr; a past
folder's figures are kept until one of its files changes. `GET /api/metrics`
answers `{ reviews, scanned, skipped }`: `scanned` the folders read,
`skipped` those of them left out, `reviews` the others, the oldest first,
those that planned no lens, counted none and reported nothing left out,
each:

| Field | Holds |
| --- | --- |
| `id`, `title`, `createdAt` | The folder's name, the review's title and when it was created |
| `current` | Whether it is the review the page serves |
| `group`, `battle` | The group it ran, or `null`; a battle's `{ a, b }`, or `null` |
| `status`, `stopped`, `verify` | As `review.json` holds them, `status` `complete` when absent, `stopped` and `verify` `false` |
| `total`, `kinds`, `notReported` | As `usage` above, `kinds` with what resets removed, so they sum to `total` (partial when a part ran agents that reported nothing); `notReported` the count of agents with no figure |
| `lenses` | `[ { name, files?, ran, reviewer, verifiers, landed, confirmed, kept, verified, unconfirmed } ]`, each lens it planned or counted: whether its reviewer or a verifier started, or it landed a finding; its reviewer's and verifiers' figures (`null`, none reported; what a reset removed left out); its findings, those its verifier removed included; those standing a verifier confirmed (all of them, not verified); those of them fixed, posted or moved; those a verifier ran on, and those of them it removed or did not confirm |
| `process` | A process review's split, `null` otherwise: `{ total, runner, splitBy, setup, outside, unsplit, difference, stages: [ { name, runner, agents, children, tokens, candidates, added, kept } ] }`, as `usage.process` with each stage's agents counted, not listed |

The page filters them by group and by the last 10, 20 or 30, and sums them:
the reviews (complete, stopped, refused, under way), their tokens and price
(when every review that reported has one), the median per review, the cache
share (cache reads over input, cache reads and cache writes), the lenses'
tokens (reviewers and verifiers) per kept finding; a bar per review stacked
by kind; per lens, its runs (`ran`), tokens per run, tokens per changed file
read (the median, whole figures only), findings landed, the share confirmed
of those a verifier checked, the share kept of those confirmed, tokens per
kept finding and the findings kept in its last 10 runs, **kept nothing in
its last 3 runs** marked over the runs of reviews complete, stopped or
refused; and the verifiers' tokens, their share and the lenses' verifiers'
tokens per finding checked, and the findings not confirmed, per lens. Once
a review in the period ran a process, **Process by stage** averages each
stage over the reviews that ran it (the runner before, between and after
the stages too): its runner's and its agents' tokens, its candidates, its
findings kept and its tokens per finding kept, and its tokens in each of
those reviews, the oldest first, so a change to the process or to
Tranchant shows from one review to the next.

## `/tranchant review`

`/tranchant review [<branch> | <merge request url> | <folder>] [--recipe <recipe.json> | --group <name> | --no-group | --battle <A,B>] [--start | --no-start]`
reviews a change with no producer of your own:

1. `prepare.mjs` runs in the session's folder, or in `<folder>` (a path
   starting with `.` or `/`, another repository), finds the change and reads
   the recipe in force ([where it comes from](#where-the-recipe-comes-from)):
   the
   current branch, or `<branch>`, against
   the repository's default branch (`origin/HEAD`, else the first of
   `origin/main`, `origin/master`, `main`, `master` that exists),
   `ownership: "ours"`, with the branch's open merge request as `mr` when
   `glab mr view <branch> -F json`, run from the project, finds one (none,
   glab missing or logged out: no `mr`, a line on stderr says why, and the
   review goes on); or a merge request read with `glab mr view <url> -F
   json` (its `diff_refs`, its head fetched when the checkout lacks it),
   `ownership: "theirs"`; or a GitHub pull request (`/pull/<n>`) read with
   `gh pr view <url> --json …` (refused when the url's host is not the
   `origin` remote's: gh sends its token there), its head fetched (the sha,
   else `pull/<n>/head`) when the checkout lacks it, `base` the merge base of
   its head and its base branch's tip (fetched too; refused when it cannot
   be, never a stale `origin/<base>`), `mr` with `forge: "github"` and no
   `diffRefs`, `ownership: "theirs"`; `postBlocker` refuses to post on
   GitHub, so its findings are fixed, discussed or moved to an issue. It writes the envelope, `status: "preparing"`,
   `verify: true`, no finding, to `<state>/inbox/<id>.json`, and the lenses
   the change touches, with the recipe they come from, to `<id>.plan.json`
   next to it: the recipe's, and those the user added
   ([the lenses you add](settings.md#the-lenses-you-add)), under each name
   the first that is on; with `--group <name>`, or the project's default
   group with none (unless `--no-group`), that group's lenses whatever their switches
   ([groups of lenses](settings.md#groups-of-lenses)); with `--battle A,B`,
   both groups' ([a battle review](#a-battle-review)). An unknown group, or
   `--group` with `--recipe` or `--no-group`, refuses the review.
2. The hooks open it as any review file: the server starts and the page
   opens before any agent does.
3. The Lenses step. First, `lenses.mjs --check` hashes each added lens's
   source again, and the files its agent read besides it (`cleaned.reads`):
   one that changed since its last cleaning prints `STALE {name, scope}`, its
   row says it is cleaned again, and the hooks start its cleaning agent
   (`clean.mjs --again`); so does the plan's group's process, against the
   source it records (`STALE {group, scope}`, `clean.mjs --again-group`,
   `lenses.json`'s `process` saying it is read again). A lens, or a group,
   the session is already cleaning again is not cleaned twice: this review
   waits on that cleaning, and every review waiting on it goes on when it
   ends. The reviewers wait
   for every one. A cleaning that fails leaves the lens's, or the
   process's, last version, the failure recorded on it, so the next review
   does not clean it again for the same files. A group's process runs as
   the groups file holds it then, its links from its source's folder as
   found now; `lenses.json`'s `process` says it was read again for this
   review and what changed of its steps, or that its last version runs and
   why. Then `lenses.mjs` resolves each lens's source, builds the
   prompt its reviewer runs ([the lenses](#the-lenses-built-at-every-review))
   and writes its progress to `lenses.json`, which the page shows in its
   center while they build (a spinner, how many are ready, the rows on
   demand), then folds into a chip of the header that opens the rows, one
   per lens: `resolving`, then `ready` (`unchanged`,
   `updated since the last review` or `new`, against the project's previous
   review that recorded its lenses; an added lens's row also says whether it
   was `cleaned again`, or that its cleaning failed and its last version
   runs, with why) or `failed` with the reason and the fix.
   Every lens built: the review becomes `reviewing`, with its `lenses`, and
   one `LENS` line per lens tells the hooks what to start. A review that
   waits to start (`--no-start`, or the settings' `startReview` off without
   `--start`: [waiting to start](#waiting-to-start)) stops here instead. Otherwise, one source that
   cannot be resolved refuses the review: `refused`, its `refusal`, no
   reviewer starts; the page's center shows each lens that failed, its
   reason, its fix and a link to its editor in Settings › Lenses
   (`#settings/lenses/<scope>:<name>`, percent-encoded, `<scope>` being
   `recipe`, `global` or `local`), the terminal says it in one line.
4. The summary agent (`tranchant:sm-summary-<review>`,
   `agents/review/summary.md`) queues first, beside the reviewers: it reads
   the diff and writes, with `summarize.mjs`, the review's `summary` (what
   the change does, then its Change Map: API surface, data and migrations,
   flags and configuration, shared state) and its `strengths`. The page
   shows them as soon as they land. The summary is data to the agents that
   read it later, as the findings are: the lenses', the verifier's and the
   discussing agent's prompts say so, and a fix's agent is handed only its
   finding. One that ends with the summary still blank is said in a toast.
5. One reviewer per lens the change touches (`tranchant:rv-<lens>-<review>`,
   `<review>` the review id's first 8 characters, the lens's prompt its
   instructions; see [the recipe](#the-recipe)) reads the diff and the files
   and calls `add.mjs --lens <lens>` once per finding (its hooks refuse any
   other lens's name), which records the lens on the finding. As each finding lands, the server
   prints `LANDED <id>` and a verifier (`tranchant:vf-<id>-<review>`,
   `agents/review/verifier.md`) re-reads the code,
   then confirms it (`verify.mjs`), amends it (`verify.mjs --amend`) or
   removes it (`remove.mjs`), a duplicate of a finding that landed before it
   included. Three review agents run at a time (the settings' `maxReviewAgents`),
   in the order they queued (a session that runs several reviews takes
   one agent from each review's queue in turn, under that one cap), each on
   the model its lens names (`model`; on
   Auto-detect, `auto`, its source's frontmatter's, else the session's),
   else the one the settings choose for its kind (`reviewModel`,
   `verifyModel`), else the session's (`TRANCHANT_MODEL` wins over all); a
   lens the settings turn off (`disabledLenses`) is not run.
6. Once the summary agent, every reviewer and every verifier ended, the hooks start a verifier for any
   finding still unverified that had none (`verify.mjs --pending`), then call
   `complete.mjs`. `/tranchant stop` ends the review agents and completes the
   review too, and so does the page's **Stop the review**
   ([pause, stop and reset](#pause-stop-and-reset)).

Nothing is written in the reviewed working tree; a merge request's head is
fetched into its `.git` when the checkout lacks it.

### A request's own worktree

A merge or pull request (a url) is reviewed in a worktree of its own, never
in the checkout it comes from: once the request is read, its head fetched
and its lenses planned, `prepare.mjs` makes its worktree with `git worktree
add --detach <dir> <head>`, the folder `<dir>` being
`<state>/worktrees/<name>-<n>` (`lib/worktrees.mjs`; `<name>` the project
path's last part in lower case, `<n>` the request's number). The checkout's
files are not touched; the fetch and the worktree are recorded in its
`.git`. The envelope's `project` is that worktree, so the reviewers read it
and a fix lands in it; `checkout` the folder it was made from, where the
lenses, the groups and the cleanings are read and filed; `preparation` the
three steps, in order. The review's state lies under the worktree's own
`<hash>`: the home, the estimate and Metrics find it through `git worktree
list` and `worktrees.txt`, beside the checkout's reviews, which notes each
worktree made, removed since or not.

Before it makes one, it reads what each try (`<name>-<n>`, then `-2` up to
`-20`) holds: the reviews whose `project` it is and that read its HEAD (a
review whose worktree was replaced read another one, and holds it no
more), and its work (changes not committed, untracked files included, or a
HEAD that moved since the worktree was made). A review is **settled** when
nothing is `queued`, `working` or `asking`, and it is `complete` or
`refused` with each finding `fixed`, `posted`, `moved`, `dropped` or
`skipped`, or nothing moved in it for 30 days. It **runs** while a finding
is `queued`, `working` or `asking`, or while it is not over, unless it waits
for Start the review or nothing moved in it for 30 days. Then, in order:

- A review of the same request at the same head, not settled: refused
  (`held`), with the review to open; `--again` reviews it anyway, in the
  next try that is free or whose reviews are all settled.
- A try that is free: taken. One of this repository whose reviews are all
  settled and which holds no work: removed and made again. A link, one of
  another repository or request, or one made in the last hour with no
  review yet: left alone, the next one tried.
- One whose reviews are settled but which holds work: refused (`work`),
  with `git status` to run in it. A fix's agent commits nothing: a fix
  left uncommitted keeps the worktree until it is committed and pushed, or
  discarded.
- An earlier review of the request not settled in it: refused (`taken`),
  with the review to open and the command that removes it (without
  `--force`: git refuses one that holds changes); `--replace` removes it and
  makes it again at the new head, but never while that review runs
  (`running`), nor while the worktree holds work (`work`). The earlier
  review's findings and decisions stay; a fix of it would then run on the
  new head's files. With `--again`, the next try.

The worktree goes once every review in it is settled and it holds no work:
when the next review of the request takes its place, or when the app opens
and on Clean now (`cleanWorktrees`, whose `kept` says why one stayed). A
clone of the cache that holds a worktree is kept.

## `/tranchant comments`

`/tranchant comments [<pull request or merge request url>]` brings the
reviewers' comments of your own change into the page:

1. `comments.mjs` runs in the session's folder. With no url, it reads the
   current branch's pull request (`gh pr view`) or merge request (`glab mr
   view <branch>`), whichever forge the `origin` remote is on (the settings'
   `postWith` naming it for a host neither tool recognises); a url names its
   forge (`/pull/<n>` GitHub, `/-/merge_requests/<n>` GitLab). It reads the
   unresolved review threads: GitHub's `reviewThreads` with `isResolved`
   false (GraphQL, through `gh api graphql`), GitLab's discussions with a
   resolvable note not resolved (`glab api …/discussions`, system notes left
   out). Each becomes a finding, `t-` and 10 hex digits of its thread's id,
   so the same thread is the same finding on every import: the reviewer's
   comment its `title` (its first line outside a code block) and `problem`,
   `Code Quality`, `review`, tagged `question` when it ends with `?` and
   `suggestion` when it holds a suggestion, its `thread` whole, its excerpt
   the file at the head around its line, or for an `outdated` one at the
   commit it was written on (fetched once when the checkout lacks it, else
   the head), or for a deleted line at the change's merge base. A GitHub
   thread is `outdated` as GitHub says, when GitHub gives it no line, or on
   a deleted line; a GitLab one on a deleted line, or written on another
   version whose line does not read the same any more; either, when neither
   commit has its file, or its line is past the file's end. A GitLab
   discussion on no file is listed in the summary, with its link.
2. The review is `ours`, the PR/MR its `mr` (`forge` set, GitLab's with its
   `diffRefs`), its id `comments-` and 12 hex digits of the PR/MR's url,
   its title `Comments on <project>#<n>` (`!<iid>` on GitLab: the PR/MR's
   own title is a third party's words, and the review's title reaches the
   session): it is written to `<state>/inbox/<id>.json` and `INBOX <file>`
   is printed. A head or base the checkout lacks is fetched; a base still
   missing is the base branch's tip, said in a note. None unresolved, a
   PR/MR the tool cannot read, a head git cannot fetch (git's words said),
   or a merge request on another host than the `origin` (`glab api` and
   the replies go there), prints `REVIEW_REFUSED <reason>`, exit 2.
3. The hooks open it with `open.mjs --refresh`: run again, the same review
   is refreshed, its envelope replaced (a pushed head moves the diff the
   server serves), a finding new or changed written, but one an agent holds
   (`queued`, `working`, `asking`), which keeps what the reviewer decided
   on; the decisions kept, a thread resolved since left as it was. The
   answer says how many were added, updated and kept.

Each finding is then settled like any other. **Fix now** starts its agent,
the comment its brief, fenced as data as every finding is. **Reply on the
thread** opens an editor, empty, or after a fix prefilled with what changed,
on any thread not settled otherwise, beside its fix while that runs or
once stopped (the fix carries on), again once it is answered back;
**Resolve the thread once replied** is a separate choice, never made for the
reviewer. `post.mjs` replies (`addPullRequestReviewThreadReply`, or a note
on the GitLab discussion), then resolves when asked (`resolveReviewThread`,
or the discussion `resolved`), and records the thread resolved only when
the forge's answer says so. The page stays on the finding: the reply shows
in the thread at once, on its way, then sent (kept in the entry's
`replies` until an import holds it), or failed with why, and the thread's
head turns resolved. The importer's own comments (`mr.viewer`) read as
theirs. **Discuss** asks an agent about the comment, the thread's words
data to it, before or after a fix or a reply. Nothing is pushed: name the commit in the reply
once you pushed it.

## The home

The home lists the project's open pull or merge requests, and starts a
review of one, or brings its threads in, or opens its review. It runs in one
of two ways:

- **In a session.** `/tranchant` with no review (the tool's `home: true`)
  runs `home.mjs --project <root>`, `<root>` the git repository of the
  session's folder, for the session's life: one per project, asked again it
  answers the same page. A pick is printed on stdout, and the hooks act on
  it in that session.
- **As an app.** `tranchant` in a terminal ([the app](#the-app)) runs
  `app.mjs`, which starts `home.mjs --project <root> --standalone` on its
  own, detached, and opens it in the browser. No session reads its lines: a
  pick goes to [the checkout's host](#the-host), a background session it
  starts once. Where Claude Code has no background sessions (`--bg` an
  unknown option, or no `claude` at all), a pick opens a terminal that runs
  `claude` on the pick's command instead, an
  interactive session on the user's own login (the line removes
  `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` from its environment, so a
  key set in the shell is not billed; on Windows the line is PowerShell's).
  The terminal is the settings' `terminal` ([its rules](settings.md#the-file)),
  else on macOS Terminal (`osascript`), on Linux `$TERMINAL` then the first
  of `x-terminal-emulator`, `gnome-terminal`, `konsole` and `kitty` found,
  on Windows Windows Terminal (`wt`) then a console window. With none found,
  the page says what was looked for, before a pick too; with one that fails,
  its first line of error. Either way it gives the line to paste, and where
  to name a terminal. One still running after 1.5 seconds has opened: a
  failure past that goes unseen (`TRANCHANT_TERMINAL`, a command run with
  the project and that line, takes the place of all).

It serves the page on a free port of 127.0.0.1, its shell marked
`data-mode="home"`, under the review page's policy and origin checks. It
lists with the CLI the settings' `postWith` names, or with `auto` the one
the `origin` remote's host names (`/api/tracker`'s rules); `gh auth status
--hostname <host>` (or glab's) must succeed first, else the page says so
with the command that logs in (`<tool> auth login`, with
`--hostname <host>` off `github.com` and `gitlab.com`; none when the CLI did not run,
not installed or no answer, or the host is not a plain host name), and
nothing is listed. Tranchant never asks for a token, nor reads or keeps
one: the CLI's own login is the only credential, and `<tool> api
--hostname <host> user` names the user (`who`).

The page opens on those checks, three lines that tick in turn: who you are
(the project's CLI, then the other on its public host, `github.com` or
`gitlab.com`, said and left out when it is not logged in; both public hosts
when there is no forge), where you are (the folder and its origin), what it
lists (the command, then how many and how many wait for the user). The
first that fails stops the opening on its own line, the others unchecked,
with its fix: the login command, or the CLI's words when the list is
refused, with the login again; when the project's CLI is not logged in but
the other is, the fix also opens the other's projects. In a folder that is
no project (`not a git checkout`, no `origin`, a host neither tool names),
the second line says so and the third lists the user's projects instead
(see below). Once all pass, the list opens by
itself, or at once with Open now; a list refused with a 409 once it is
open (logged out since, or the project gone) runs the opening again, which
then stops on the line that fails.

Every open request, the last updated first, 100 at most, in one command:
`gh pr list --repo <host>/<path> --state open --limit 100 --search
sort:updated-desc --json …` on GitHub, `glab api --hostname <host>
projects/<path>/merge_requests?state=opened&order_by=updated_at&per_page=100`
on GitLab. The page filters them itself (Assigned to me, Mine, a search on
the number, title, author and branches), with no other call.

Each request carries its url, number (the iid on GitLab), title, author,
source and target branches, `createdAt`, `updatedAt`, `draft`, `forMe`
(`requested` when its review is asked of the user, else `assigned` when it
is assigned to them; the login compared without case), `mine` (the user
wrote it), and what the forge gives of its size and checks: on GitHub
`changedFiles`, `additions`, `deletions` and the check rollup; on GitLab,
asked per merge request for the first 30 (`…/merge_requests/<iid>`),
`changes_count` (`1000+` read as more than 1000) and `head_pipeline.status`,
`unsized` counting those left without them. `pipeline` is `failed` when a
check failed, `running` while one runs, `canceled` when one was canceled (or
went stale), `success` when all passed, `skipped` otherwise. A list answer
that is not a list is refused, as a failure. A request with a review in the
project's state folder (its `mr.url`, the newest of the last 200 folders, a
threads' import left out, its worktrees' read too) carries that review's
`status` and the head it read (`headSha`); `head` is the request's head now
when the forge gives it (`headRefOid`, GitLab's `sha`). When they differ,
commits landed since: the panel offers **Review the new head**. A review the
worktree's rules refuse ([a request's own worktree](#a-requests-own-worktree))
stops the pick on the panel: a head under review offers **Open that review**
or **Review it again anyway**; an earlier review not settled, **Open the
earlier review** or **Replace its worktree and continue**; a worktree that
holds work, the command that shows it. Open opens the review the stop
names.

### Your projects

Outside a project, or from a project's list with **‹ Your projects**, the
home lists across projects, with each CLI the opening found logged in (the
project's on its host and the other on its public host, or both public
hosts); one slow to answer is left out and said. Two hosts listed mix
their projects and requests, each row naming its host, and a host filter
appears. Three tabs:

- **Projects**: the projects the user reaches, 100 at most per host, the
  most recently active first whatever their host, archived ones left out:
  `gh api --hostname <host> user/repos?affiliation=owner,collaborator,organization_member&sort=pushed&per_page=100`
  on GitHub, `glab api --hostname <host>
  projects?membership=true&archived=false&order_by=last_activity_at&per_page=100&simple=true`
  on GitLab (what `glab repo list --member` asks). The favorites come first,
  in the order they were starred (one the list left out still shows, to
  unstar), then the rest, the ones with requests waiting for the user
  first. A star adds a project to the favorites or removes it; with none
  yet, one line says what it does; one on a host no CLI is logged in to now
  is counted, not shown. Nothing is cached between openings: Refresh asks
  again.
- **Assigned to me**: the open requests whose review is asked of the user
  (not of a team of theirs, as a project's own list reads it), then those
  assigned to them, on any project: `gh api --hostname <host>
  search/issues?q=is:pr is:open archived:false user-review-requested:@me`,
  then `assignee:@me`; `glab api --hostname <host>
  merge_requests?scope=all&reviewer_username=<login>&state=opened`, then
  `scope=assigned_to_me`, 100 each, the last updated first. A request both
  asks counts once, as requested. A search that gave up (GitHub's
  `incomplete_results`) or filled its 100 marks the list `partial`, said on
  the page.
- **Mine**: the user's own open requests, the same way (`author:@me`,
  `scope=created_by_me`).

A project picked, or a request of the last two tabs, opens that project's
list, as in its checkout (`GET /api/home/requests?project=<key>`). Its
requests can be picked when Tranchant has a checkout to run them in: the
folder's own project, or with no session (the app), the checkout a home
last listed that project from, or the one the user gave it, while it is
there and its origin still names it. Anywhere else the panel says why (a
session runs a pick in its own folder; no checkout recorded; the one
recorded is gone or names another project now). In a session only Open on
GitHub or GitLab is offered; in the app the panel asks once for a checkout:
a folder, checked before it is kept (a git checkout whose origin names the
project; a folder inside one gives its top), or a partial clone into the
cache, `<state>/clones/<host>/<path>` (`git clone --filter=blob:none`, run
by the project's CLI, `gh repo clone` or `glab repo clone`, so it follows
that CLI's `git_protocol`; its origin is checked before it is kept). Once
kept from the panel, the review of the request it was asked from starts,
unless that checkout holds a review of it already. A clone refused by SSH
(your key, or the host's key) says how to have the CLI clone over HTTPS. A
clone no review used for 30 days (no pick in it, no review of it) is removed
when the app opens, and its checkout forgotten when it still is; one holding
work (changes not committed, commits on no remote) is kept. Checkouts and
cache lists them, and Clean now removes those past the rule. Only the app
changes the checkouts and the cache: a session may run in a clone. Keys are
compared in lower case, as both forges read paths.

`projects.json`, beside `settings.json` (`$XDG_CONFIG_HOME/tranchant/` or
`~/.config/tranchant/`), keeps on this machine only what the home
remembers, each project named by its key, `<host>/<path>`: `{ version: 1,
favorites: [<key>…], last?: <key>, checkouts: { <key>: <dir> } }`. A
project's list notes itself as `last`, and the folder's own project its
checkout, in a session as in the app; a folder or a clone the user gives a
project in the app is its checkout too; the Projects tab opens on `last`. A
file of another version, mangled or of another shape is read as empty, said
on the page, and never overwritten; one that cannot be written (another app
holding it past 5 seconds, a folder that cannot be written) is said too,
and the list stands.

Every `/api/home` route needs the header `x-tranchant: home`, which the
page sends and a page of another site cannot (403 without it). The gear in
the home's header opens the Settings (`#settings`), the same page as a
review's: the home also answers `/api/settings`, `/api/logins` and
`/api/account`, with any `x-tranchant` header
([the settings' routes](settings.md#the-routes)).

| Route                     | Answer                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/health`         | `{ ok, home: <root>, version, root }`: which Tranchant serves the project, its version and where its code is. The page reloads when another one answers there.                                                                                                                                                                                                                                                                                                                                                |
| `GET /api/home`           | `{ project, name, postWith, version, standalone, terminal?, forge?: { key, tool, host, path, web, lists }, logins: [{ tool, host, ok, said?, command?, who? }], favorites, reason?, settingsProblem?, projectsProblem? }`: `reason` when the project has no forge to list (not a git checkout, no `origin`, a host neither tool names); `lists`, the command that lists its requests; `logins`, the project's CLI first, `command` the one that logs in (again, once logged in); `terminal`, standalone only, the terminal a pick opens, `{ name }`, or `{ none }` saying what was looked for. |
| `GET /api/home/requests`  | `{ tool, project, path, host, web, checkout?, noCheckout?, projectsProblem?, command, listedAt, unsized, requests }`, `command` the CLI's command as the page shows it; `?project=<key>` lists that project, on a host a CLI is logged in to. `checkout`, the folder a pick runs in, else `noCheckout`, why there is none; `projectsProblem` when `projects.json` could not note it. 400 for a key that is no `<host>/<path>`, 409 when there is no forge or no login (`login` given), 502 with the CLI's first error line when it cannot list. |
| `GET /api/home/projects`  | `{ listedAt, commands, hosts: [{ tool, host }], favorites, last?, projects: [{ key, tool, host, path, web, description?, pushedAt?, checkout? }], refused: [{ tool, host, said }] }`: one host refusing its list leaves the other's standing, said in `refused`; 502 when every host refused, 409 with no CLI logged in. |
| `GET /api/home/across`    | `?which=assigned` or `mine`: `{ which, listedAt, commands, partial, requests, refused }`, each request as above with its project's `project` (key), `path`, `tool` and `host`, and its review when its checkout has one. 400 for another `which`, 409 with no CLI logged in, 502 when every host refused. |
| `POST /api/home/favorite` | `{ key, on }`: stars or unstars the project; `{ favorites }`. 400 for a key that is no `<host>/<path>`, 409 when `projects.json` cannot be read or written (of another version or shape, mangled, held, a folder that cannot be written). |
| `GET /api/home/lenses`    | `?url=<url>`, one the home listed, in its project's checkout (400 for another, 409 with none): what its panel's Lenses select offers. `{ default, every: { lenses, estimate }, groups: [{ name, scope, lenses, stages?, estimate }], files?, problems? }`: `default` the group a review runs with no choice, or null; `every` the lenses that are on; each group's lenses that run, and with `runProcesses` on and a process, its `stage` steps too (`shown`, else `name`), what runs in their place; `files` the request's changed files when the forge gave a whole count. `estimate`, from the project's past reviews (its checkout's and its worktrees'): `{ tokens, reviews, missing }`, each lens's median per changed file times `files` (none, its runs' median files) plus its verifications and the summary's median, `missing` the lenses with no past run that counts (one on no file, with a partial figure, or of an older prompt does not); a process, the median of what its past complete reviews' agents spent; null when no past review tells. `problems`: a recipe or groups file that cannot be read, the panel then showing what it could read. |
| `POST /api/home/pick`     | `{ url, action, again?, replace?, review?, group? }`, `url` one the home listed, in its project's checkout (409 with no checkout to run in, see above): `review` runs `/tranchant review <url>` (`--again` or `--replace` with `again` or `replace`; `--group <name>` with `group` one of the project's groups, `--no-group` with `group: null`, 400 for another), once the worktree's rules ([a request's own worktree](#a-requests-own-worktree)) let it, read here with the head the list gave: else 409 `{ error, stop: { kind, worktree, review?, headSha?, command? } }`, `kind` `held`, `taken`, `running`, `work` or `full`; `open` `/tranchant <dir>` of its newest review, or of `review`, a review folder of this request among the checkout's and its worktrees' (404 when there is none, or `review` is not one); `comments`, a request of the user's own only, `/tranchant comments <url>`. 202 `{ started, via, terminal?, pick?, command }`: `via` `session` (printed: `REVIEW <url>` and its flags, `OPEN <dir>`, `COMMENTS <url>`), `host` (the app, standalone: written into its checkout's host's inbox, `pick` its id, [the host](#the-host)) or `terminal` (where Claude Code has no `--bg`: opened, `terminal` its name, `command` its line). 409 `{ error, trust }` when Claude Code was never trusted in the checkout, `trust` the checkout; 502 `{ error, command }` when the host did not start; 502 `{ error, command, settings }` when the terminal did not open, or none was found, `settings` the settings file that can name one, the pick not held. A url picked in the last 30 seconds (by a session or a terminal), or whose host's pick is still waiting, is refused (409). |
| `GET /api/home/pick?url=&id=` | What became of pick `id` of `url`, handed to its checkout's host: `{ waiting: true }`, `{ served: true, review, said }` or `{ refused: true, said }`, a pick no host will answer answered refused here ([the host](#the-host)). 400 without a listed url or an id, 409 with no checkout, 404 for no such pick. |
| `POST /api/home/trust`    | `{ url }`, the app's only (409 in a session): a terminal running `claude` in the checkout of `url`, where Claude Code asks whether to trust it. 200 `{ terminal, command }`; 400 for a url the home did not list, 409 with no checkout, 502 `{ error, command, settings }` when the terminal did not open. |
| `POST /api/home/checkout` | `{ key, folder, keep? }`, the app only (409 in a session): `{ ok: true, dir }`, `dir` the checkout's top, kept as the project's checkout with `keep` (`kept: true`), or `{ ok: false, said }`: not a full path (`~/` reads as the home folder), not there, not a git checkout, a clone of another project. 400 for a key that is no `<host>/<path>` or no folder, 409 when `projects.json` cannot be written. |
| `POST /api/home/clone`    | `{ key }`, the app only (409 in a session, or when no CLI is logged in to its host; 400 for a GitHub key whose path is not `<owner>/<name>`): starts its partial clone into the cache, kept as its checkout once made and its origin checked; 202 `{ clone }`. A clone already in the cache is kept as is. |
| `GET /api/home/clone`     | `?project=<key>`: `{ clone }`, null when this app started none: `{ state: 'cloning', command, phase?, percent? }`, `{ state: 'done', dir }`, `{ state: 'failed', command, said, hint?: { said, command } }` or `{ state: 'canceled' }`. |
| `POST /api/home/clone/cancel` | `{ key }`, the app only: stops its clone, its half-made folder removed; `{ canceled }`, false when none was being made. |
| `GET /api/home/checkouts` | `{ clonesDir, unusedDays, standalone, checkouts: [{ key, dir, cached }], cache: [{ key, dir, bytes, usedAt, stale }], projectsProblem? }`: the checkouts kept, and the cache's clones, the least recently used first, `stale` past the rule. |
| `POST /api/home/checkouts/forget` | `{ key }`, the app only: forgets its checkout, the folder left as it is; answers as `GET /api/home/checkouts`. |
| `POST /api/home/cache/clean` | `{ key? }`, the app only: removes that clone from the cache, else every one past the rule (Clean now), and first every review's worktree whose reviews are settled; never one being made nor one holding work (a clone holding a worktree included); each forgotten as its project's checkout when it still is. `{ removed: [{ key, dir, bytes }], failed: [{ key, said }], unforgotten: [{ key, said }], worktrees?: { removed: [dir], kept: [{ dir, said }] } }`: `failed` left in the cache, `unforgotten` removed but still named in `projects.json`, `worktrees` with no `key`. |

In a session, the hooks act on each pick from `<root>`: on `REVIEW <url>`
they run `/tranchant review <url>`, on `COMMENTS <url>`
`/tranchant comments <url>`, on `OPEN <dir>` `/tranchant <dir>`. A review's page opens in a tab
of its own, unless the session serves it already; the hooks' answer, a
refusal included, is a toast in the session, and the page's row can be
picked again after 30 seconds. A home that stops after it started is said in
a toast, and `/tranchant status` names its last error. The home's first line
is `READY http://127.0.0.1:<port> home project=<root>`, else
`PAGE_MISSING`, `PORT_BUSY` or `HOME_REFUSED <reason>`.

### The app

The app is standalone: the `tranchant` command runs the code it ships
with, and no plugin installed in Claude Code. `cli/tranchant.mjs` runs
`skills/tranchant/scripts/app.mjs` of the plugin beside it, `plugin/` in the
npm package (`.github/scripts/pack.mjs` stages it: the command, and the
whole plugin with its built page), else of the repository it sits in (never
a `node_modules` folder above the package). The app's version is that
code's, and its **identity** its version and its root (`lib/project.mjs`'s
`IDENTITY`): two copies at one version, a clone and a package, are not the
same Tranchant.

`app.mjs` (`tranchant [open] [--project <dir>] [--no-open]`) finds the git
repository of the folder (or `--project`), or outside one takes the folder
itself, whose app lists the user's projects, and opens its app: the one that
runs, if `STATE_ROOT/apps/<hash of the project>.json` names one whose
`/api/health` answers for that project with this identity, else a new
`home.mjs --standalone`, its output in the `.log` beside it, `READY` awaited
15 seconds. An app of another identity (the version before an update,
another copy) is replaced: stopped, and this one started on its port, so
its page finds it by reloading (`Tranchant updated: <from> → <to>`). It
prints `Tranchant is open for <root>: <url>` (`is already open` for the one
that runs) and opens the url with `open`, `xdg-open` or `start`
(`TRANCHANT_BROWSER` takes their place). The app writes that file once it
listens, `{ format, pid, url, project, version, root }`, and removes it when it stops: on
`tranchant stop`, a signal, or once no page has asked it anything for 30
minutes (`TRANCHANT_IDLE_MS`); the page asks `/api/health` every minute
while it is open, and a review's stream of events open through the app
keeps it running too.

`tranchant update` runs `npm install -g tranchant@latest` (`TRANCHANT_NPM`
takes npm's place) when the command comes from the npm package; from a
clone it says to update the clone. It then runs `app.mjs handover` as the
new code: every app `STATE_ROOT/apps/` names that answers with another
identity is replaced on its port (one whose project folder is gone is
stopped). Last, a `tranchant@*` plugin Claude Code installed at another
version is brought to the release (`claude plugin marketplace update`, then
`claude plugin update`), for `/tranchant` in a session; a failure there is
said and stops nothing. npm installing elsewhere than this command's folder
is said, exit 1. `GET /api/home/update` answers `{ version, updating,
latest?, failed? }`, `latest` what `npm view tranchant version` says when it
is newer (asked once an hour, by the app from npm only), and `POST
/api/home/update` starts `tranchant update` detached, its output in
`STATE_ROOT/apps/update.log`: the page's **Update**.

`tranchant --version` prints the app's version and root, then, apart, the
plugin Claude Code installed (from
`<CLAUDE_CONFIG_DIR or ~/.claude>/plugins/installed_plugins.json`) and what
brings the two to one release; `--help` the usage.

**Formats.** `apps/<hash>.json`, a host's `state.json` and a review's
`server.json` each say their `format` (1). A reader that finds a greater
one does not guess at it: the command leaves that app running and says to
update, the app hands that host no pick and does not stop it, and does not
forward to that review's server; each says `tranchant update`.

### The host

The app runs its picks in one **host** per checkout: a background Claude
Code session (`claude --bg --plugin-dir <the app's plugin>`), on the user's
subscription, with no terminal and no typed command (`lib/hosts.mjs`). The
plugin a host loads is the app's own, which wins over one Claude Code
installed, enabled or not: the host runs the app's version by
construction. Its files are in
`STATE_ROOT/hosts/<hash of the checkout>/`:

| File | Written by | Holds |
| --- | --- | --- |
| `host.json` (mode 0600) | the app, under its lock | `{ checkout, token, asked, app, starting?, id?, plugin }`: the start claimed, its token, the id `claude --bg` printed, and `plugin`, the identity (`{ version, root }`) of the app that started it |
| `state.json` | the host | `{ format, token, session, state, said?, at, version, root, activity? }`: `hosting`, `refused` and why, or `stopped` (it stopped itself, idle); the identity of the plugin it runs, `version` and `root`; `activity`, what it does ([the host on the panel](#the-host-on-the-panel)); never once `host.json` holds another token |
| `inbox/<pick>.json` | the app, under `host.json`'s lock, temp file renamed | `{ id, line, url, token, asked }`: the pick's line, `REVIEW <url> [--again \| --replace] [--group <name> \| --no-group]`, `COMMENTS <url>` or `OPEN <dir>` |
| `reading/<pick>.json`, `reading/<pick>.reader` | the host's `link.mjs` | the pick it took, and the pid of the session that acts on it: noted first as `<pick>.<pid>.reader`, renamed once the pick's rename won |
| `done/<pick>.json`, `<pick>.answer.json` | the host, or the app for a pick no host will answer | the pick and its answer, `{ served: true, review, said }` or `{ refused: true, said }`; kept 7 days from the pick |
| `picks/<hash of the url>.json` | the app; removed with the pick's answer | `{ url, pick, token, at }`: one claim per request |
| `STATE_ROOT/hosts/hosts.log` | the hosts | why a session stopped itself or was refused, and what failed in it |

- **Started once.** Under `host.json`'s lock, a host is live when the file
  claims a start less than a minute old, or names an id `claude agents
  --json` lists (and not `stopped`) whose session `state.json` records as
  hosting with its token (never one it records as `refused` or `stopped`) (within that first minute, before it recorded
  itself, the listing alone). A listing that fails says nothing: the pick
  goes to the inbox. With none live, the app writes a new token, runs
  `claude stop` on the id the old record named (a session that never
  hosted, such as one with the plugin off there, would idle on), then
  `claude --bg --plugin-dir <root> -n "Tranchant host" <marker>`, the
  marker being the line `tranchant-host <token>`, in the checkout, and
  writes the id it prints. A start another start replaced in the meantime
  answers 502: its session finds no `host.json` holding its
  token, and stops.
- **The marker.** The hooks' `prompt.submit` drops that line with no model
  turn, then run `host.mjs record --token … --session … --auth …`, the kind
  `$.session.authorize()` answered (`none` for null, as with an
  `apiKeyHelper`; `unknown` when it threw; `$.session.identity()` is
  refused to a plugin's mod where `sec-default` loads). It prints
  `HOSTING <checkout>`, `REFUSED <why>` for anything but a claude.ai
  sign-in (`bearer`) and for a session whose plugin is not the one
  `host.json` names (a Claude Code that loaded an installed plugin over
  `--plugin-dir`), or `ORPHAN <why>` for a token no `host.json` holds; on
  anything but `HOSTING`, a failing `host.mjs` included, the session runs
  `claude stop` on its own id. On `session.start`, `host.mjs again
  --session …` finds a session that `state.json` names as hosting, so it
  reads its inbox again after a reload. What the hooks see fail goes to
  `hosts.log` (`host.mjs log`).
- **The inbox.** The hosting session runs `link.mjs --checkout <dir>
  --session <id>`, which writes the session's pid as the reader, renames
  each pick into `reading/` and prints `PICK <id> <line>` only when its
  rename won; the hooks act on it as on a pick of the home, then run
  `link.mjs --answer <id> --served <review> --said <text>` (or
  `--refused <text>`), which writes the answer, moves the pick to `done/` and removes
  its claim if the claim still names it. A pick left in `reading/` by a
  session that is gone is answered `lost: pick it again`; a line the app
  never writes, `not a pick the app writes`. Once its session is no longer
  the host (`host.json` holds another token), `link.mjs` prints
  `RETIRED <why>` and the session stops; a reader that ends otherwise is started
  again, and after five ends in a row with no pick the session stops.
- **A pick no host will answer.** Asked about it, the app answers it
  refused itself, its claim released: its host refused itself; `host.json`
  holds another token (the start failed, or the host was replaced); its
  session stopped while the pick was in `reading/`; or no host took it
  from the inbox in 90 seconds (the session never recorded itself as the
  host, or does not read its inbox), both naming `hosts.log`.
- **One pick at a time per request.** The app writes the claim with the
  pick; a second pick of the request is refused, *already starting: it
  opens here*, while the earlier pick
  waits for the same host, with no time limit. An earlier pick no host will
  answer is answered first, and its claim taken over.
- **What the page reads.** `POST /api/home/pick` answers `{ started, via:
  'host', pick, command }`; `GET /api/home/pick?url=&id=` answers `{ waiting:
  true }` or the answer, with `open`, where the app's page shows the review
  served, which the page then goes to. The page stops asking after 10 minutes. A folder
  Claude Code was never trusted in (`--bg` refuses it) answers 409 with
  `trust`, the checkout: `POST /api/home/trust { url }` opens a terminal
  running `claude` there, where Claude Code asks whether to trust it.

#### The review in the app's page

A review a host serves opens in the app's own page, not in a tab of its
server's: the host starts its server with no browser, and the home goes to
`http://localhost:<the app's port>/reviews/<review id>/` once the pick is
answered.

- **`server.json`.** `server.mjs` writes `{ port, pid, since }` beside
  `review.json` once it listens, and removes it as it ends (a signal
  included) while the file still names its pid. A file a killed server left
  says nothing: it is trusted only once `GET /api/health` on that port
  answers the review's id (`lib/served.mjs`).
- **Two origins.** The app answers `/reviews/…` on `localhost:<port>`
  alone and `/api/home*`, its home and its settings on `127.0.0.1:<port>`
  alone, and a request's `Origin` must be the origin it was sent to: a
  review shows text that agents wrote from a request's content, and shares
  no origin with the routes that run `gh`, `glab`, clones and terminals.
- **What is forwarded.** `<review id>` is looked up among the reviews the
  app knows (those its lists read, a pick's answer, a host's state), each a
  review folder of the state folder; it is never joined into a path. The
  shell (with `data-base="/reviews/<id>"`, which the page's every request
  and its stream start from, and `data-back`, the home) and the bundle come
  from the app. Every `/reviews/<id>/api/…` request needs `x-tranchant`
  (a `GET /api/events` aside: an `EventSource` sets no header, and one a
  browser says another site sent, `Sec-Fetch-Site`, is refused), then goes
  to the review's server with its method, body, query and `x-tranchant`,
  `Origin` and `Host` set to that server's; the answer is streamed back
  with its headers, less `Set-Cookie` and `Access-Control-*`. Closing the
  page closes the stream on the review's server, and a server that ends
  closes the page's. A `PUT /api/settings` that names another `terminal`
  is refused, 403: its command runs in a shell from the home, so only the
  app's own settings change it. No server answering for the review: 503.
- **A review served elsewhere.** An `OPEN` of a review whose `server.json`
  answers, and which the host does not serve itself, is answered `{ served,
  review }` with no second server (`link.mjs --serving <dir>` prints
  `SERVED <port>` or `UNSERVED`): the session that serves it keeps its
  queued fixes and questions.
- **Another Tranchant.** A live host stands to the app as its `own`
  (`host.json`'s `plugin` is the app's identity, and `state.json` says the
  same), `other` (started for another identity: an app updated since, a
  clone's), `foreign` (started for this app, its session says it runs
  another) or `newer` (a `state.json` of a greater format). Only its own
  takes a pick. A pick for a checkout whose host is `other` replaces it
  when no agent of it runs or waits and no pick waits (`claude stop`, then
  a start on the app's plugin), else answers 409 with what it waits on;
  `foreign` and `newer` answer 409 with why. `GET /api/home/hosts` also
  stops an `other` host that is free, has no page on a review, and whose
  app (`host.json`'s `app`, a pid) is gone; an app that still runs keeps
  its host until a pick needs the checkout.
- **Another version's review.** `GET /reviews/<id>/` of a review whose
  server answers another version than the app's (one a session serves with
  the plugin Claude Code installed) redirects to that server's own page,
  which reads its answers right.

A review opened from a session (`/tranchant`), not from the app, still
opens in a browser tab of its server's.

#### The host on the panel

- **What it does.** The host writes `activity` to `state.json` each time it
  changes (`host.mjs state --session <id>`, the JSON on stdin; `NOTED`, or
  `RETIRED` when it hosts no more): `{ status, waitingFor?, agents, queued,
  reviews: [{ dir, title, running, queued, pages }], at }`, `status` its
  session's state (`busy`, `waiting` and on what, `idle`), `agents` those
  at work (fixes, review agents, cleanings), `queued` what waits for one,
  `pages` whether a page listens to the review.
- **`GET /api/home/hosts`** answers `{ version, hosts }`, the app's version
  and each host that runs (`hosting`, and listed by `claude agents --json`,
  not `stopped`; a listing that fails keeps them): `{ checkout, name, id,
  version?, root?, standing, outdated, blocked, status, waitingFor?, agents, queued, reviews:
  [{ id, title, running, queued, open }] }`, `blocked` what `claude agents`
  says of a host that stopped writing. The home shows them under **In the
  background**, with *Waiting for you: a permission* (or *an input*) and
  **Open its session**: `POST /api/home/host/attach { checkout }` opens a
  terminal running `claude attach <id>` there.
- **Start the host again.** `POST /api/home/host/restart { checkout }`
  removes `host.json` under its lock and runs `claude stop` on its id, so
  the next pick starts a host on the app's version; 409 while an agent of
  it runs or waits, or a pick waits for it.
- **It stops itself.** `server.mjs` prints `NO_PAGE` once no page has
  listened to `/api/events` for a minute, `PAGE` when one does again. With
  its session idle, no agent at work, nothing queued and no page listening
  to a review it serves for 30 minutes (`TRANCHANT_HOST_IDLE_MS`), the host
  runs `host.mjs retire --session <id>`: under `host.json`'s lock, with no
  pick in `inbox/` nor `reading/`, it writes `stopped` and prints `STOPPED`
  (`BUSY` otherwise, and the host goes on), then the session runs `claude
  stop` on its own id. A pick written after that starts a new host.

## The server

`server.mjs --review <dir>` serves the page and its API on a free port of
127.0.0.1, prints one line per decision the hooks act on, and runs `post.mjs`
itself on each `post` decision and `issue.mjs` on each `issue` decision, one
at a time. It watches the review folder,
`findings/` and `runs/`, and tells the pages what changed. Only runs while a session
watches (`/tranchant`): no server, no page. It refuses to start outside the
plugin's hooks (`TRANCHANT_HOOKS` unset): without them a fix would run with no
locks and show no progress.

### Lines (stdout)

| Line                                                       | When                                                                             |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `READY http://127.0.0.1:<port> review=<id> project=<root>` | Listening. First line on success.                                                |
| `FIX <id>`                                                 | The reviewer asked for a fix (or answered a question, or asked for a change in a thread's discussion): the hooks start an agent. |
| `STOP <id>`                                                | The reviewer stopped the finding's agent: the hooks end it.                      |
| `POSTED <id>`, `POST_FAILED <id> <reason>`                 | The server ran `post.mjs` itself; informational.                                 |
| `MOVED <id>`, `ISSUE_FAILED <id> <reason>`                 | The server ran `issue.mjs` itself; informational.                                |
| `DROPPED <id>`, `SKIPPED <id>`                             | Informational.                                                                   |
| `AGENT_ENDED <id>`                                         | `hook.mjs ended` found the finding still `working` and moved it to `failed`.     |
| `LANDED <id>`                                              | A finding not verified yet is there, in a `verify` review still `reviewing`: the hooks start its verifier. Once per finding, after `READY`. |
| `DISCUSS <id>`                                             | The reviewer asked about finding `id`: the hooks start its discussing agent. Again at start for each question still waiting. |
| `CLEAN <id>`                                               | The page added a lens, or asked for one to be cleaned again: the hooks start cleaning `id`'s agent (`clean.mjs --start`). |
| `START <review id>`, `BUILD <review id>`                   | The page's Start the review, or Build the lenses again, on a review waiting to start: the hooks run `lenses.mjs --start` or `--replan`. |
| `PAUSE <review id>`, `PAUSE_NOW <review id>`, `RESUME <review id>` | The page's Pause, Pause now and Resume, `paused` written already (removed, for `RESUME`): the hooks start no agent of its queue, end those at work and queue them again first, or start the queue again. |
| `HALT <review id>`                                         | The page's Stop the review, `stopped` written already: the hooks end the review's agents, empty its queue and complete it. |
| `RESET <review id>`                                        | The page's Reset the review, or Stop and reset after `HALT`: the hooks run `reset.mjs`, then `lenses.mjs --check --replan` on its plan; a review agent still running (TaskStop did not end it) refuses it, in a toast. |
| `NO_PAGE`, `PAGE`                                          | No page has listened to `/api/events` for a minute (`TRANCHANT_PAGE_IDLE_MS`); one listens again. A host with no page, no agent and no pick stops itself. |
| `PORT_BUSY <port> is used by <owner>`                      | Could not listen.                                                                |
| `REVIEW_REFUSED <reason>`                                  | The review folder is unreadable or its version unknown.                          |
| `HOOKS_MISSING …`                                          | Started outside the plugin's hooks (`TRANCHANT_HOOKS` unset).                    |

### Routes

| Route                 | Does                                                                                                                                                                                                                                                                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /`               | The page.                                                                                                                                                                                                                                                                                                                                                          |
| `GET /page.js`        | Its bundle.                                                                                                                                                                                                                                                                                                                                                        |
| `GET /api/health`     | `{ ok: true, review: "<id>", version: "<plugin version>" }`.                                                                                                                                                                                                                                                                                                       |
| `GET /api/review`     | `{ review, findings, runs, reviewers, discussions, head, lenses?, usage?, estimate?, splits?, process? }` (`splits`, a battle review's pairs split, `[[<id>, <id>]]`; `usage`: [what the agents spend](#what-the-agents-spend); `estimate` while the review waits: [the estimate](#waiting-to-start); `process`, a [process review](#a-process-review)'s, `{ stages, children, reports, problems? }`: `stages` as `process/stages.json` holds them, `children` the agents its runner started, in the order they started, `{ name, agent, description?, stage?, parent?, startedAt? }`, `description` what its Agent call said it does, on one line, `startedAt` when its run file says, `reports` the tables it published, in the order their titles were first published, `{ slug, title, columns, rows, statuses? }` as their files hold them less `publishedAt`, `slug` the file's name less `.json`; any that cannot be read reads as none, a report alone left out, its reason in `problems` and said once on stderr): `lenses` the Lenses step's `lenses.json` once it started (`{ state: "resolving" \| "ready" \| "refused" \| "waiting", group?, battle?, notes?, process?: { name, cleaning?: "running" \| "again" \| "held" \| "failed", reason?, changed? }, wait?, own?, changed?, choices?, problem?, lenses: [ { name, source, state: "resolving" \| "ready" \| "failed" \| "idle", files?, off?, offInSettings?, side?, of?, change?, version?, hash?, reason?, fix?, scope?, cleaning?: "running" \| "again" \| "failed" } ] }`); the review as it stands (its `status`, its findings in the order they landed), the decisions' `findings` map, the last 50 steps of each run in progress, the review agents (`{ name, running, outcome?, steps }`, their last 50 steps, in the order they started; the discussing agents left out), the discussions by finding id (`{ version, messages, step? }`, `step` its agent's last step while a question waits, unless that step is an `end`), and `head: { reviewed, current }` (`current` from `git rev-parse HEAD` in `project`, `null` when git cannot say; the page warns only when both are known and differ). |
| `GET /api/account`    | `{ username, tool }`: the account `tool` posts as, `glab api user`'s `username` or `gh api user`'s `login`, run from `project` and kept once known; `null` when the tool cannot say (not installed, not logged in, an error), asked again next time. `tool` is `?tool=glab` or `?tool=gh` when the query names one (the batch bar asks for glab's: MR comments go through glab), else the settings' `postWith`, or with `auto` `gh` on a GitHub tracker and `glab` otherwise. The page names it in a post's confirmation, or says "your glab account", and in the Settings. |
| `GET /api/metrics`    | The project's reviews for the Metrics screen: [across reviews](#what-the-agents-spend). |
| `GET /api/settings`, `PUT /api/settings` | The user's settings file, read and written, with the recipe in force for the review's project, every lens that could run on it and the lenses being cleaned: see [the settings file](settings.md). |
| `POST /api/review/start`, `POST /api/review/build` | `{ lenses: { <name>: true \| false }, remember, group?, battle? }`: on a review `preparing` whose `lenses.json` is `waiting` (else 409), the page's choices to `choices.json`, then `START` or `BUILD`. `group`, a group's name or `null` for every lens that is on, plans the lenses again with it; Start with a group other than the one `lenses.json` names answers 409. `battle`, `{ a, b, twice? }` (two different group names) or `null` back to one group, plans a battle ([a battle review](#a-battle-review)); Start with a battle other than the one `lenses.json` names, or with `remember` on a battle, answers 409, and so does a battle on a run's own recipe. With `remember`, Start saves them first as Settings › Lenses does, or in the group the review runs; a settings or groups file it cannot read, a lens it cannot change, or a group left with no lens answers 409. 400 for unsound choices. |
| `POST /api/battle/split` | `{ pair: [<id>, <id>], split }`: on a battle review, splits the pair (`split: true`, **Not the same**) or pairs it again, in `battle.json`; answers `{ splits }`. 409 on a review that is no battle, past 500 pairs split, when `battle.json` cannot be read (never written over) or a reset removed the findings meanwhile, 404 when a finding is not in the review, 400 for an unsound body. |
| `POST /api/review/pause`, `/resume`, `/halt`, `/reset` | The review's controls ([pause, stop and reset](#pause-stop-and-reset)), on a `/tranchant review` only. `pause` with `{ now? }` (Pause now) writes `paused` and prints `PAUSE` or `PAUSE_NOW`; `resume` removes it and prints `RESUME`; `halt` with `{ reset? }` writes `stopped` and prints `HALT`, then with `reset` `RESET`; each answers `{ review }`, its envelope, and 409 unless the review is `reviewing` and not stopped (`resume`: paused). `reset`, on a stopped review only, prints `RESET` and answers `{ ok: true }`; 409 for the same stop for 30 seconds, the hooks' reset still at work, then taken again. `reset`, and `halt` with `reset` (refused whole, nothing stopped), answer 409 while a finding is under way (`store.underWay()`), or a review agent other than a discussing one is `stuck`, naming them, and 500, with the error's code when it has one, when the review's files cannot be read (its path stays in the server's log). |
| `GET /api/lens/prompt`, `POST /api/lens/*` | The lenses the user adds, one by one: see [the settings file's routes](settings.md#the-routes). |
| `GET /api/tracker`    | `{ kind, web, prefix }`: where the project's issues go, from its `origin` remote, as `issue.mjs` reads it (both name the same project): `kind` `github` for `github.com`, `*.ghe.com` and `github.<domain>` hosts, `gitlab` for a host that names gitlab or any host when the review has an `mr`, and the settings' `postWith` (`glab` or `gh`) for a host neither names (one the other forge owns is refused, with the reason); an SSH endpoint (`ssh.github.com`, `altssh.gitlab.com`) or an account alias (`github.com-work`) names the forge itself. `web` the project's page; `prefix` the project's folder in its repository (the page links an issue's anchor to `<web>/blob/<ref>/<prefix><path>#L<line>`, `/-/blob/` on GitLab, `<ref>` the commit reviewed when it is the MR's head, else the branch). `{ kind: null, reason }` when there is none (no `origin`, not a url, another forge, git failing); a failure is read again on the next request. |
| `GET /api/diff`       | `{ base, head, files, diff }`: the change's unified diff, `git diff <base>...<headSha>` run in `project` (`baseSha..headSha` with `mr.diffRefs` at the review's `headSha`; on `theirs`, refs at another head are refused, on `ours` the branch's own range is used), its paths relative to `project` like the findings', and its files, each `{ path, oldPath?, additions, deletions, binary }`. Computed once; a failure is computed again on the next request. Answers 409 with the reason when git is missing, `project` is not a git repository, a commit is not there, `base` is not a revision, the diff is empty or past `TRANCHANT_MAX_DIFF_MIB` (32), or git fails; the server logs git's words on stderr, and the page shows its list view. |
| `GET /api/lines?path=&from=&to=` | `{ path, from, to, total, lines }`: lines `from` to `to` (1-based, `to` cut at the file's end) of `path` at the diff's head commit (`git cat-file blob <headSha>:./<path>`), and how many lines it has: what the diff view unfolds around its hunks. Only a path the diff names, not binary, is read: 404 for any other. Answers 400 when `from` or `to` is not a line number or `to` comes before `from`; 416 `{ error, total }` when `from` is past the file's end; 409 with the reason when the diff is unavailable or git cannot read the file (a file the change deletes). |
| `GET /api/events`     | Server-sent events: `changed` with `{ ids }` when a finding landed, was verified or removed, or its record or run changed (`ids` empty when the review's `status`, a review agent's file or `lenses.json` changed); `page` when the bundle was rebuilt; `settings` when the settings file changed (a page's `PUT`, another server's, an editor's), or a lens or a cleaning of the project did.                                                                                 |
| `POST /api/decisions` | `{ "decisions": [ { "id", "action": "fix" \| "post" \| "issue" \| "drop" \| "skip", "context"?, "comment"?, "reason"?, "title"?, "body"? } ] }` (`title` and `body`: an issue's). Applies each in order; answers `{ applied: [ids], refused: [ { id, reason } ] }`. A batch is one request.                                                                                                                                       |
| `POST /api/answer`    | `{ "id", "text", "choices"? }` on an `asking` finding; answers `{ finding }`. The answer to a change's question joins its discussion.                                                                                                                                                                                                                                                                                     |
| `POST /api/discuss`   | `{ "id", "text", "change"? }`: a question on finding `id`, refused (409) when `id` is not a finding of the review, its state allows no discussion, a message still waits, the text is empty, the discussion holds 60 messages, or its file is one this Tranchant cannot read; answers `{ discussion }` and prints `DISCUSS <id>`. With `change: true`, a change to the code instead (see [change requests](#change-requests)), refused too on a finding with no `thread` or a state the `change` move does not leave; prints `FIX <id>`. |
| `POST /api/stop`      | `{ "id" }`; answers `{ finding }`. A change asked in the discussion gets its `stopped` result there.                                                                                                                                                                                                                                                                                                                                |
| `GET /api/changes/<id>` | `{ files, diff }`: what finding `id`'s fix changed. `files`, each `{ path, since }`, are the paths of the `edit` and `write` steps (not `failed`) of its run that ended `fixed` (else its last run that ended; with `?run=<run>`, repeated up to 50 times, those runs once they ended, none otherwise, 400 for a value that is no run id; this finding's other runs that wrote a file later are then in its `since`, as `<id> (<run>)`), in `.history.jsonl`: their `file` (their `label` in runs recorded before it), relative to `project`, those outside it left out; `since` names the other findings whose runs, ended or in progress, wrote that file after this run last did: the diff then shows their changes too. `diff` is their unified diff against `HEAD` on the working tree, run in `project` (`git diff HEAD` for the tracked files, from `/dev/null` for an untracked regular file whose real path is in `project` and not in `.git`; anything else untracked left out). A finding with no run, or whose run wrote nothing, answers `{ files: [], diff: "" }`; an id not in the review, 404. Answers 409 with the reason when git is missing, `project` is not a git repository or has no commit, the diff is past `TRANCHANT_MAX_DIFF_MIB`, or git fails. |
| `GET /api/runs/<id>`  | `{ progress, history }`: the steps of the run in progress, then those of the runs that ended, each a list.                                                                                                                                                                                                                                                         |

Everything is same-origin; the server refuses a request whose `Origin` is not
its own, or whose `Host` is not `127.0.0.1` or `localhost` on its port (403). A malformed body answers 400 and a move the store refuses 409,
both as `{ error: "<reason>" }`. `GET /` carries a content security policy
(`script-src 'self'`, inline styles, nothing external).

## The scripts the agents run

`node SKILL/scripts/<name>.mjs`, `SKILL` being `skills/tranchant`. Every
script takes `--review <dir>`, `prepare.mjs` aside. `open.mjs`, `add.mjs` and
`complete.mjs` are the producer's; `prepare.mjs`, `summarize.mjs`,
`verify.mjs` and `remove.mjs`, those of `/tranchant review`; the others, an agent's or the
server's.

| Script                                                                                                                      | Does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `claim.mjs <id>`                                                                                                            | `queued` → `working`; starts a run; prints the finding as JSON, fenced, for the agent, with its `discussion` when a change asked there.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `done.mjs <id> "<summary>"`                                                                                                 | `working` → `fixed`, with the files the run changed; a change asked in the discussion gets the summary there.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `ask.mjs <id> "<question>" [--option "<label>: <description>"]… [--multiple]`                                               | `working` → `asking`; a change asked in the discussion gets the question there.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `comments.mjs [<url>]`                                                                                                      | Run from the session's folder: writes the review of a pull or merge request's unresolved threads to `<state>/inbox/<id>.json` and prints `INBOX <file>`; notes on stderr (`note: …`). See [`/tranchant comments`](#tranchant-comments). |
| `post.mjs <id>`                                                                                                             | Posts `comment` (the reviewer's edit when there is one) as a positioned discussion on the MR: `glab api --method POST --header 'Content-Type: application/json' --input -` with a JSON body (`position` of type `text`, the three `diffRefs` SHAs, `old_path` and `new_path` both set to `path`, `new_line`), run from `project` so glab picks the host from the remote; then `queued` → `posted` with `posted.url`, or `failed` with glab's first error line. On a finding with a `thread`, replies on it instead: on GitHub `gh api graphql --method POST --hostname <the PR's host> --input -` (`addPullRequestReviewThreadReply`), on GitLab `glab api --method POST … projects/<project>/merge_requests/<iid>/discussions/<id>/notes` with `{ body }`; then, with the decision's `resolve`, `resolveReviewThread` or a `PUT` of the discussion with `{ resolved: true }`. A resolve that fails leaves the reply `posted`, its reason in `posted.unresolved`. Run by the server on a `post` decision, never by an agent.                                                                                                  |
| `issue.mjs <id>`                                                                                                            | Opens the issue the reviewer wrote (`issue.title`, `issue.body`) on the project `/api/tracker` names (the settings' `postWith` naming the forge for a host neither tool recognises), run from `project`: on GitHub `gh api --method POST --hostname <host> --header 'Content-Type: application/json' --input - repos/<owner>/<repo>/issues` with `{ title, body }`; on GitLab `glab api --method POST --hostname <host> … projects/<the remote's path, encoded>/issues` with `{ title, description }`. The tool has 60 seconds (`TRANCHANT_TOOL_TIMEOUT_MS`). Then `queued` → `moved` with `issue.url` and `issue.ref` (`#<number>`, `#<iid>`, absent when the answer has none), or `failed` with the tool's first error line; an answer without the issue's url fails saying where to check, since the issue may be open. Prints `moved <url>` or `failed <reason>`. Run by the server on an `issue` decision, never by an agent; a run that ends without a reason (a crash) is failed by the server, as a post is. |
| `open.mjs <review.json> [--verify \| --refresh]`                                                                                         | Validates and imports a review: the envelope into `review.json`, each inline finding into `findings/<id>.json`; prints `REVIEW <dir>`. `verify` and `verified` are dropped; `--verify`, which `/tranchant review` passes, keeps `verify`. Review and finding ids match `[\w-]{1,64}`: they become folder names and words on protocol lines. An id already imported with the same envelope (`status`, `verify` and `findings` aside: a review grows) is reused, decisions kept, its inline findings not there yet added; with another envelope, or a finding of other content, it is refused (`REVIEW_REFUSED id <id> exists with other content`, `REVIEW_REFUSED finding <id> exists with other content`): the producer mints a new id. `--refresh`, which `/tranchant comments` passes, takes the same PR/MR of the same project again: the envelope replaced (its `createdAt` kept), the findings new or changed written (their `addedAt` kept), the decisions untouched. |
| `add.mjs --review <dir> [--lens <name>] [--origin <px-n\|pr>] [--file <finding.json>]`                                                            | Adds one finding, from the file or stdin, to a review still `reviewing`: checked as a review's are (id, anchor, `comment` when `theirs`), written to `findings/<id>.json` with `addedAt`, and with `--lens` the lens that found it (`lens`); with `--origin` (or the finding's own `originAgent`), with `--lens process` alone, a process's agent that found it (`originAgent`; an agent the process never started refused, and a process's agents that cannot be read said so), and its `origin` from that agent's run file when the finding gives none (`<stage> · <what its Agent call said it does>`, `the runner` for `pr`); prints `ADDED <id>`. The same finding again is accepted silently; another one under the same id, an unsound one, or any once the review is complete prints `ADD_REFUSED <reason>` and exits 2. A JSON array adds each of its findings in turn, the sound ones: one `ADDED <id>` or `ADD_REFUSED <id>: <reason>` line each (`#<n>`, from 1, for one with no id), exit 2 when any was refused.                                                                                                                                                                                                                                   |
| `reset.mjs --review <dir>` | The page's Reset the review, run by the hooks once the review's agents ended: on a review `stopped`, its plan (`<state>/inbox/<id>.plan.json`) read first, then the review back to `preparing`, its summary and strengths blank, and all its findings, their decisions, runs and discussions and the review agents' run files removed; the plan written back with `wait: "reset"`, and `choices.json`, unless the page wrote one, turning on the lenses the review ran. Prints `RESET <plan file>`. `RESET_REFUSED <reason>`, exit 2, removing nothing: not stopped, a finding a fix, a post or an issue holds (`queued`, `working`, `asking`) or whose discussion waits for its answer (named), or no sound plan. The plan and the choices are written before anything is removed, and put back if the store refuses. |
| `complete.mjs --review <dir>`                                                                                               | Sets `status` to `complete`; prints `COMPLETE`. On a review complete already, `COMPLETE_REFUSED <reason>`, exit 2.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `prepare.mjs [<branch> \| <mr url>] [--recipe <file> \| --group <name> \| --no-group \| --battle <A,B>] [--start \| --no-start]` | Run from the session's folder: writes the envelope of `/tranchant review`, `preparing`, to `<state>/inbox/<id>.json` and prints `INBOX <file>`, then the plan, `{ recipe, lenses }`, the lenses the change touches: the recipe in force's ([where it comes from](#where-the-recipe-comes-from)) and, unless `--recipe`, those the user added, under each name the first that is on (the settings' `disabledLenses` turn a recipe's lens off, `lensModels` set its model; one `otherwise` lens at most, the first); a settings file it cannot read is said on stderr and read as none), to `<id>.plan.json` and prints `PLAN <file>`. `REVIEW_REFUSED <reason>`, exit 2: not a repository, an unknown branch, no change, a recipe unsound or none of its lenses applying (or every one turned off), a merge request glab cannot read (glab's reason), both `--start` and `--no-start`. A review that waits ([waiting to start](#waiting-to-start)) plans `others` too, and is refused only when no lens could read the change. With `--group`, or the project's default group unless `--no-group`, the plan runs that group's lenses, whatever their switches, and names it (`group`), with its `notes`, each also on stderr as `group: <note>`; an unknown group, a groups file it cannot read with `--group`, or `--group` with `--recipe` or `--no-group` is refused; a groups file it cannot read without `--group` is said on stderr (`groups: …`) and read as none. With `--battle A,B`, both groups' lenses, merged ([a battle review](#a-battle-review)), the plan's `battle` and `wait: "battle"` unless `--start` (`flag` with `--no-start`); refused with `--recipe` or `--group`, for the same group twice, an unknown one, a groups file it cannot read, or a group with no lens that reads the change. |
| `lenses.mjs --review <dir> --plan <file> [--check \| --replan \| --start]` | The Lenses step, once the page is open. With `--check`, first: each added lens's source, and the files it follows, hashed again; one changed since its last cleaning, and not by the change under review, prints `STALE {name, scope}`, its row `cleaning: "running"`; the plan's group's process, against the source it records, `STALE {group, scope}`, `lenses.json`'s `process` `{ name, cleaning: "running" }`. `process`, `{ name }`, is there whenever the plan runs the group's process, in every mode; without `--check`, it says it was read again (`again`, with `changed`), is `held`, or `failed` with the reason, its last version running. Without: builds each lens of the plan, writing `lenses.json` as it goes (an added lens's row with its `scope` and, when its source changed, `cleaning`: `again`, `failed` or `held`, with the reason); every lens built, the review becomes `reviewing` with its `lenses` and it prints one `LENS <json>` per lens (`{ name, prompt, paths, model?, topics? }`, `prompt` the built file, `model` on Auto-detect its source's frontmatter's or `inherit`, the session's), each ready row naming the model its reviewer runs on (`model`, absent the session's; `modelFrom`: `forced`, `auto`, `lens` or `reviewers`; `autoWhy` on Auto-detect's fallback: `none`, `inherit`, `foreign`, `unreadable`, or `held` when the change under review edits an added lens's source). A source that cannot be resolved makes the review `refused` and prints `REVIEW_REFUSED lens <name> (<source>): <reason>; <fix>`, exit 2, no `LENS` line. A plan that waits prints `WAITING` instead ([waiting to start](#waiting-to-start)); `--replan` and `--start` make the plan again, the page's `choices.json` applied. |
| `clean.mjs [--project <root>] --find \| --prepare <source> --to <global \| local> [--name <name>] [--as <process \| lenses \| lens>] \| --again <name> --scope <global \| local> \| --again-group <name> --scope <global \| local> \| --start <id> \| --check <folder> [--stopped]` | A lens's cleaning ([`/tranchant import`](#tranchant-import)), for the git repository of `--project`, else of the session's folder. `--find`: `CANDIDATE <path>` per `.claude/skills/*review*` and `.claude/agents/*review*` of the project, else `NO_CANDIDATE`. `--prepare`, `--again` and `--start` print `CLEANING <json>`, what the agent is given (`{ id, dir, project, name, scope, again, group?, source, file, folder, version?, rules?, reviewer?, extract?, readAs?, lens, report }`; `--as` asks one reading of its agent, `READ_AS`, `--process` the same as `--as process`; `--again-group`, a group's process read again from the source it records, `group` and `readAs: process`, `name` the group's). `--check`: what the agent wrote checked and the lens built (a process to run as written checked only); prints `CLEANED <ready \| added \| process \| staged> <scope> <name>` or `CLEAN_FAILED <reason>`; `--stopped` when the agent was stopped or never started, which records no failure on a lens's source. `CLEAN_REFUSED <reason>`, exit 2. |
| `stage.mjs <start\|end> <name> [--expect <n>]` | A process's runner ([a process review](#a-process-review)): stage `name` starts or ends, in `process/stages.json`, one started again running again; `--expect`, on a start, how many agents it starts; prints `STAGE_STARTED <name>` or `STAGE_ENDED <name>`, on which the hooks record the runner's figure on the stage's run (`usage`). A stage ended unstarted or twice, an 81st, a bad `--expect`, or any once the review is not `reviewing`: `STAGE_REFUSED <reason>`, exit 2. |
| `brief.mjs` | A process's runner: the brief its process shares with its agents, Markdown on stdin, into `process/brief.md`, written again replacing it; prints `BRIEF_WRITTEN <file>`, the path each agent's prompt names. Empty, past 65,536 characters, or once the review is not `reviewing`: `BRIEF_REFUSED <reason>`, exit 2. |
| `report.mjs [--file <report.json>]` | A process's runner: one table, from the file or stdin, into `process/reports/<slug>.json`, the same title replacing it; prints `REPORTED <slug>`. An unsound one, or any once the review is not `reviewing`: `REPORT_REFUSED <reason>`, exit 2. |
| `wait.mjs [<stage>] [--one] [--timeout-ms <n>]` | A process's runner: returns once every agent it started in `stage` (none: every one; a stage run again: in its last run) ended, printing `ANSWER <px-n> <file>` per agent (`-` with no answer), then `SETTLED <n>`; with `--one`, once one of those running ended: an `ANSWER` for each that ended meanwhile, then `STILL_RUNNING <n> <names>` (or `SETTLED <n>`); past the timeout (9 minutes by default), `STILL_RUNNING <n> <names>`. An unknown stage, a bad `--timeout-ms` or a `stages.json` that cannot be read: `WAIT_REFUSED <reason>`, exit 2. |
| `summarize.mjs` | The summary agent's: `{ "summary": "<Markdown>", "strengths": ["…"] }` on stdin replaces the review's `summary` (non-blank, 12,000 characters at most) and `strengths` (10 at most, 500 characters each) while it is `reviewing`; prints `SUMMARIZED`. An unsound one, or any once the review is complete, prints `SUMMARY_REFUSED <reason>`, exit 2. |
| `verify.mjs <id> [--file <finding.json> \| --amend] [--by <stage · agent>]`, `verify.mjs <id> <id>… [--by <stage · agent>]`, `verify.mjs --pending`                                                                         | A verifier's verdict: `VERIFIED <id>` sets `verified: true`; with the finding whole (same id) from the file or stdin, `AMENDED <id>` replaces it, verified, its `addedAt`, `lens`, `origin`, `originAgent` and `disposition` kept. `--by`: a process's runner gives its process's own verdict, recorded as `verifiedBy` (Tranchant's verifier removes it). Amending a finding the reviewer decided on is refused. `--pending` prints `UNVERIFIED <id>` per finding not verified. A refusal prints `VERIFY_REFUSED <reason>`, exit 2. Several ids confirm each in turn: one `VERIFIED <id>` or `VERIFY_REFUSED <id>: <reason>` line each, exit 2 when any was refused; an amendment names one id alone.                                                                                                                                                                                                                                                                                                                   |
| `reply.mjs <id> [--ended]`                                                                                                  | A discussing agent's answer to the question that waits on finding `id`, as JSON on stdin: `{ "text", "fix"?, "comment"?, "drop"? }`; prints `REPLIED <id>`. No question waiting, not JSON, a `text` missing, or a proposal that is not a text: `REPLY_REFUSED <reason>`, exit 2. `--ended`, the hooks' once its agent ended: a question left waiting gets a `failed` answer and `UNANSWERED <id>` is printed. |
| `remove.mjs <id>`                                                                                                           | Removes a finding a verifier rejected or found duplicated: `REMOVED <id>`. A finding the reviewer decided on, or one inline in `review.json`, stays: `REMOVE_REFUSED <reason>`, exit 2.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `hook.mjs <pre\|post\|stop\|note\|ended> --finding <id> --review <dir> --project <root> [--lock-root <dir>] [--agent <id>]` | The settings hooks of one finding's agent: file locks, refused Bash writes, steps. With `--reviewer <name>` in place of `--finding`, a review agent's: no lock, no writing tool, and its Bash runs only reading commands (git's reading subcommands, `cat`, `head`, `grep`…, chained; `cd <dir>`; `sed -n` (`-E`, `-r` besides) with print scripts alone, `<n>p`, `<n>,<m>p`, `$p`, given first or with `-e`; `git branch` listing alone, a positional argument only as a filter's value (`--contains`, `--merged`, `--points-at`…) or, with `--list`, a pattern; a segment of assignments alone, `NAME=<literal>` (an upper-case name, never one the shell reads, sets or recomputes, nor one the hook's environment has; a value of letters, digits and `@%+,./:=-_` alone, unquoted), first or after `;`, a newline or another such segment and `&&`, its `$NAME` and `${NAME}` read as their value in the segments after it, and no other expansion (`$_`, `$1`, `$'…'`, `${X:-…}`, zsh's `$X[…]`, `$X:t`, `$=X`, a name not set so); no unquoted `{`, `(` or `)`; no glob at the start of a word or in a word starting with `-`, before a `--`; after a `cd`, a review script and its `--review` by their absolute path; `sort` without `-o` or a compressor, `uniq` without an output file; no redirection but `2>&1` and `>/dev/null`, no substitution outside single quotes, no unquoted heredoc) and its own review script, a reviewer's `add.mjs`, the summary agent's `summarize.mjs`, a verifier's `verify.mjs`/`remove.mjs` or a discussing agent's `reply.mjs` on its own finding, a process's runner's `add.mjs` (`--lens process`), `verify.mjs` (on `process-<n>` findings), `summarize.mjs`, `stage.mjs`, `report.mjs`, `brief.mjs` and `wait.mjs`, and none for an agent it started (`px-<n>`), whose `pre` refuses its tool when it fails, run by its path in the skill's `scripts/` (no node option before it) with `--review` its own review and never `--ended`, a reviewer's `add.mjs` with `--lens` once and its own lens's name (`--lens <name>`; `--lens=<name>` for a name that starts with `-`), the finding or the answer in a quoted heredoc, no comment (`#`); steps into `reviewers/<name>.jsonl`. `hook.mjs answer --reviewer px-<n> --agent <id>`: the hooks module writes a process's agent's answer (stdin) to `process/<id>.md`. `hook.mjs stage --reviewer pr-process --stage <name> --at <start\|end> [--agent <id>]`: the runner's figure (stdin) on the stage's run in `process/stages.json`; a mark its run has already, an end of a run never started, or a stage unknown, exits 1 saying why. `hook.mjs ledger --reviewer <name>`: an agent's turns (stdin, JSON lines) appended to `ledger.jsonl`; turns not written exit 1 saying why.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

## The recipe

`/tranchant review` runs one reviewer agent per lens of a recipe, a JSON
file; the plugin's default is
[`agents/review/recipe.json`](../agents/review/recipe.json).

```jsonc
{
  "version": 1,
  "extends": "tranchant", // optional: Tranchant's own lenses run beside these; one of the same name is replaced
  "lenses": [
    {
      "name": "correctness", // [\w-]{1,40}, unique; the agents' finding ids start with it
      "prompt": "correctness.md", // a whole prompt, relative to the recipe file; or tranchant:<lens>
      "paths": ["**/*.ts", "**/*.tsx"], // the lens runs when a changed file matches one; ["**"] when absent
    },
    {
      "name": "abac",
      "source": "workflow:code-reviewer-abac", // a plugin's skill, agent or command, or a path: the lens's domain
      "skills": ["workflow:abac-rules"], // optional: references passed to the lens, never through the Skill tool
      "topics": ["Security & Permissions"], // optional: the topics its findings file under
      "model": "claude-opus-5-5", // optional: its reviewer's model; auto, its source's frontmatter's, else the session's
    },
    { "name": "bugs", "use": "tranchant:bugs", "add": "../checks/money.md" }, // an add-on to a lens of Tranchant's
    { "name": "rest", "prompt": "rest.md", "otherwise": true }, // or: the files no other lens matched
  ],
}
```

A lens names one of `prompt`, `source`, or `use` with `add`. A glob is a git
`:(glob)` pathspec, matched against each changed file's path relative to the
repository, with `**` crossing folders and `*` staying within a name. A lens
runs once per review, when at least one changed file matches one of its
globs; the lens with `otherwise` (one at most, no `paths`) runs when a
changed file matches no other lens's globs, its `PATHS` those files.
The agent's prompt gives `LENS`, `REVIEW`, `SKILL`, `PROJECT`, `BASE`,
`HEAD`, `RANGE` (the git range of the change), `OWNERSHIP`, `PATHS` and,
when the lens declares them, `TOPICS`; it adds its findings with
`add.mjs --lens LENS` (its hooks refuse the call without its lens's name),
their ids `<name>-<n>`. The verifier (`agents/review/verifier.md`) gets the
finding's id on its first line, then the same but `LENS`, `PATHS` and
`TOPICS`, and runs once per finding as they land.

### Where the recipe comes from

The first given: `--recipe <path>` on the run; the local recipe, when its
file exists,
`$XDG_CONFIG_HOME/tranchant/projects/<project hash>/recipe.json` (else
`~/.config/…`), the user's alone, outside the repository, its paths read
from the working tree; the project's, when it exists at BASE,
`.tranchant/recipe.json`, **read at BASE** (`git show BASE:.tranchant/recipe.json`)
with every source it names inside the repository, so the change under review
cannot rewrite the lenses that review it, on someone else's merge request
included; the settings' `recipe`; the plugin's. A recipe given whose file is
missing refuses the review: nothing falls through to the next. Tranchant
writes neither the local nor the project's recipe: a project recipe already
committed is still read, read-only; a lens is added one by one instead
([the lenses you add](settings.md#the-lenses-you-add)), never in the
repository. Without `--recipe`, those lenses run beside the recipe's, and
under a name the first that is on wins: a local lens, a global one, the
recipe's. An add-on (`use`) with no
`paths` or `topics` keeps those of its lens of Tranchant's. The page's Settings show the recipe in force: where it comes
from, its lenses, each lens's source and whether it builds now.

### The lenses, built at every review

The Lenses step (`lenses.mjs`) builds each lens anew from its sources, so a
lens follows its source's later changes (a new version of its plugin, a
sharpened checklist) without a copy to update:

1. **It resolves the source.** `tranchant:<lens>` is one of the plugin's
   lenses; `plugin:name` (`plugin:folder:name`) a skill
   (`<plugin>/skills/<name>/SKILL.md`) or an agent
   (`<plugin>/agents/<name>.md`) of a plugin Claude Code installed for the
   project (`~/.claude/plugins/installed_plugins.json`, `CLAUDE_CONFIG_DIR`
   when set) and did not turn off (`enabledPlugins`, in the user's and the
   project's settings); anything else a path, from the recipe's folder, a
   folder meaning its `SKILL.md`.
2. **It reads it**, and each skill the lens lists, 64 KiB each at most, its
   frontmatter checked and left out.
3. **It builds the prompt.** A `prompt` is the prompt, whole: it says to
   report with `add.mjs --lens LENS`, or its findings are refused. A `source` is
   the shared contract ([`agents/review/contract.md`](../agents/review/contract.md):
   the inputs, the change as data, `PATHS` as the only file filter, how to
   anchor, word and report through `add.mjs`), then the source, fenced as
   the lens's domain, with its folder for its relative links; the contract
   wins over the source's own process and output. An add-on is the lens of
   Tranchant's, then the source fenced as its addition. The skills follow,
   fenced, as references.

No model takes part: the same sources, skills and contract give the same
prompt, byte for byte. Each is stored once under `<state>/lenses/<sha256>.md`
(a temp file, then linked into place): a prompt there already is reused and
nothing is written, so two reviews at once, or the step run twice, change
nothing.

**A source that cannot be resolved refuses the review**: a plugin not
installed or turned off, a file missing, a frontmatter that cannot be read,
a skill the lens lists that is missing, an add-on whose lens of Tranchant's
does not exist, a source over 64 KiB. Each says what fixes it: install the
plugin, or edit the recipe; for an added lens, bring its source
back or turn the lens off.

An added lens builds as a `source` does, from what its cleaning wrote: the
contract, then its cleaned domain, fenced, then its added instructions,
fenced. Its source is still resolved: one that is gone refuses the review,
as for a recipe's lens.

## `/tranchant import`

`/tranchant import [<source>] [--to local | global] [--name <name>] [--process]`
imports a team's review (a plugin's skill, agent or command, a file or a
folder): its cleaning agent reads it with what it links to and says what
it is, one review (a lens), reviewers that stand alone (lenses to pick) or
a review in stages (a group that runs it as written); `--process` asks that
last reading. The name is optional: with no `--name`, it is named after its
source, a file's name without its extension (`money-review.md` gives
`money-review`), a skill's folder's whole (`skills/api.v2/` or its
`SKILL.md` gives `api-v2`), a `plugin:name`'s name without the plugin
(`workflow:code-reviewer-abac` gives `code-reviewer-abac`); it is checked
when what it found is added, never before its agent reads. The page's
**Settings › Lenses** does the same with **Import a review**, on the Lenses
tab and the Groups tab alike: Source, Where it lives and **Import**, what
happens said in three lines, no name asked and no second choice. Its result
names it on its card, which says when the name is no lens name or is taken
in its scope (in any case: a lens is a folder), and offers the other reading
where there is one, on its agent's own reading only: **Keep its own flow
instead** on reviewers that stand alone (read again with `READ_AS`
`process`), **Make lenses of it instead** on a review in stages (`READ_AS`
`lenses`). Its source may be a glob (`.claude/agents/*-review.md`,
`~/.claude/agents/review-*.md`), or several sources checked in Browse: they
add lenses only. A glob never matches a skill (its folder or its
`SKILL.md`, counted and said), Browse gives a skill no checkbox (its name
picks it alone), and each match's agent is given `READ_AS` `lens`: one
lens, or a failure that says to import it alone. The page lists the
matches before anything runs, each with the lens name its file gives it
(to rename): a file that is
a lens already or being added, under any name, says so and cannot be
checked (the server refuses it too); a different file whose name is
another lens's in that scope, or another match's, has its name marked, to
change before anything is added; the lens of another scope it would
replace is said; one that starts other agents is flagged *not a reviewer*
and unchecked; **Add the N lenses** makes one cleaning per checked match, the
same scope for all. The page's cleanings (Import a review, Clean it again now)
wait for a free cleaning agent: `maxReviewAgents` clean at a time, the
others say so; one that fails stops none, and the server announces again
those still waiting when it starts, for a session that ended before them:

1. With no source, `clean.mjs --find` lists the project's
   `.claude/skills/*review*` and `.claude/agents/*review*`; the user names
   one. Nothing picks a source for them.
2. With no scope, the two are offered: `local` (this project) or `global`
   (every project), both under `~/.config/tranchant/`, never in the
   repository: `--to project` is refused. Nothing is written before the user
   chooses.
3. `clean.mjs --prepare` finds the source and makes the cleaning's folder,
   whatever reviewers it names (its agent decides what it is, unless `--as`
   asks one reading, given as `READ_AS`),
   `<state>/<project hash>/cleanings/<id>/` (with `extract.md` for one
   reviewer written inline in its source). The cleaning agent
   (`tranchant:cl-<cleaning>`, [`agents/clean.md`](../agents/clean.md)),
   started by the hooks in the background, reads the source as data and
   writes two files: `lens.md`, the source's review in its own words
   without its orchestration (planning, starting other agents, merging
   reports), its output format, posting, questions to the user, scripts and
   frontmatter; and `report.json`, the lens's `paths` (or `otherwise`), its
   `topics`, its **added instructions**, what it `removed` and why, what it
   `added`, and `read`, the files it read besides the source (absolute
   paths, 40 at most): `lib/follows.mjs` keeps those a reviewer's file may
   be (below), hashes them, and records them in `lens.json`'s
   `cleaned.reads`, from the source's folder when they lie under its
   plugin's or `.claude` folder, so a plugin updated to a new folder is
   read from there; one changed or gone cleans the lens again before the
   next review, as its source does. A source that is a whole review process (a skill, an agent or a
   command that routes the review to other reviewers, by name or in prose)
   writes no lens: its `report.json` is `{ process, reviewers }`, each
   reviewer it starts `{ name, file }` (its agent's or skill's file as an
   absolute path, a `plugin:name` resolved by the agent in the source's own
   plugin from its marketplace, installed or not) or `{ name, inline }` (instructions written in the
   source itself). The paths are data: `lib/reviewers.mjs` keeps a file only
   when it is a regular Markdown file or a skill's folder under the source's
   plugin or marketplace root, or the agents, skills and commands of the
   project's `.claude` and `~/.claude` (and `~/.claude/plugins`), its links
   followed, a skill's `SKILL.md` too, each segment below its root a plain
   name; any other is listed with why. The source itself, a file or an
   inline one of its name, and a file given twice are left out. The page lists them to pick, and **Add the checked ones** starts one
   cleaning each. An inline reviewer's lens records the source and the
   reviewer's name (`reviewer`), its agent given `REVIEWER` and the
   extract (`EXTRACT`); cleaned again when the source changes, its agent
   extracts it anew. A **staged process** (a plan or a change map that
   decides what its reviewers look at, agents that share what an earlier
   stage found, a stage that reads or verifies what they found), or any
   source read with `READ_AS` `process` (`--process`, `--as process`, or
   **Keep its own flow instead** on reviewers that stand alone), is read to
   run as written: `lens.md` is the process's file, its whole text in its own
   words, its steps in order, its links as written, 256 KiB at most;
   `report.json` is `{ staged, steps, reports?, read? }`, `staged` how it runs in
   one sentence, `steps` as a group's process holds them
   ([docs/settings.md](settings.md#groups-of-lenses)), the `slot` on the
   step that fills the summary or the verification, `reports` the tables it
   publishes, `{ title, columns, statuses? }` as `report.mjs` takes them
   with no rows, 12 at most, `read` as a lens's. It is checked as
   `groups.json` checks them; a source asked to keep its own flow whose
   agent wrote a lens or reviewers fails, and one read as `lenses` or `lens`
   whose agent read stages. The page shows it (its steps, its tables, its file) with its
   group's name and its two slots, a slot one of its steps fills the
   process's unless the user chooses Tranchant's too or alone; **Add the
   group** writes its file to the scope's settings folder,
   `processes/<group>-<cleaning>-<attempt>.md`, and makes the group of that
   name, no lens in it, its `base` the source's folder (its links start
   there), its `source`, its file's hash and the files it follows recorded:
   a review reads it again when one of them changed (the Lenses step,
   above), its name and the slots a step still fills kept. A stored lens cleaned again (`AGAIN`) or one inline reviewer
   (`REVIEWER`) is never read so. A source that holds no review at all is
   `{ refused }`. `hook.mjs --cleaner` lets the agent write those two files and run
   reading commands only, git none; its hook refuses on any error.
4. When it ends, `clean.mjs --check` checks what it wrote and builds the
   lens as a review would; a process to run as written is checked only
   (`CLEANED staged <scope> <name>`). The page shows it whole (what was removed and
   added, where it runs, its topics, its rules, the lens itself);
   **Add this lens** writes it to its scope, with what the user changed; the
   cleaning alone never does. A lens cleaned again (its source changed, or
   **Clean it again now**) takes its new version at once, the rules the user
   edited kept; a review already running keeps the version it started with.
