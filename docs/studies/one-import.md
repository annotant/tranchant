# Study: one import, its cleaning agent decides

How a team's review source becomes a lens, several lenses, or a group that
runs it as written: one way in, one button, the cleaning agent's reading
deciding what it is, its result saying what it read and what that runs.
It records decisions; [the review file](../review-file.md#tranchant-import)
and [the settings](../settings.md) stay the reference for what the code
does.

## Where the code stands

Read against the code at 0.11.0:

- **The cleaning agent already tells the four apart.** `agents/clean.md`,
  step 2, reads the source and what it links to (`references/`, `../…`),
  then answers one of: **one reviewer** (a lens to check), **a whole review
  process** (`{ process, reviewers }`, each reviewer to pick, each cleaned
  alone), **a staged process** (`{ staged, steps }`, a group of its own that
  runs it as written) or **no review** (`refused`). `AS_PROCESS` forces the
  third.
- **A read with no agent decides first.** Before any agent,
  `createCleaning` asks `insideOf` (`lib/inside.mjs`) which reviewers the
  source names; one that names any is refused, *add the reviewers it starts
  instead*. Add a lens asks the same read as the source is typed
  (`GET /api/lens/inside`): one that names reviewers swaps Name for a list
  of them to check, and only then offers **Run it as written**.
- **That read only sees the source's own text.** `startedBy` matches the
  names of the agents and skills beside it, the project's and the user's,
  and the `plugin:name`s it writes. A skill that hands its loop to a
  reference reads as a single reviewer. `qohash-sdlc:d5-build-review`, the
  skill [the group stages study](group-stages.md) starts from, is 36 lines
  that point to `references/review/loop.md`: `inside` is `null`, Add a lens
  offers Name and **Import and clean**, never **Run it as written**, though
  its cleaning agent, reading the loop, would answer a staged process.
- **Two buttons ask the person what the source is before anyone read it.**
  **Import and clean** and **Run it as written** differ only by
  `AS_PROCESS`. On a source that holds one review, **Run it as written**
  makes a group of one stage: a runner agent for a lens, without its
  `paths` or its contract.
- **The way in is the lenses'.** Settings › Lenses › Groups has **New
  group**, made of lenses already there; a process becomes a group only
  through Lenses' **Add a lens**, whose result shows in Lenses' *being
  added* list.
- **A lens follows its entry file alone.** At `/tranchant review`,
  `lenses.mjs --check` hashes each added lens's source again
  (`hashesOf`: the entry file's text) and cleans a changed one before the
  review. A file it links to, which its agent read to write the lens,
  changes nothing.
- **A group's process follows nothing.** Add the group copies the
  process's file to `processes/` and records `base`, the source's folder
  as resolved then: for a plugin, its versioned `installPath`
  (`…/qohash-sdlc/0.20.0/`). No source and no hash are kept. The entry file
  changed, the group runs its old copy, unsaid; a linked file changed, the
  runner reads the new one, since it follows the links from `base` at each
  review, while the steps, tables and slots its import read may no longer
  match; the plugin updated and its old folder gone, the links break.
- **Groups look alike.** A group of lenses and a group that runs a
  process show the same icon wherever a group is named.

## Decisions

### 1. One form, one button; its cleaning agent decides

**Import a review** opens the same form on both tabs: Source, Where it
lives, and **Import**. No Name and no second button: before the source is
read, nobody knows whether the name is a lens's or a group's, nor whether
it runs as written. The form says what happens next, in three lines: an
agent reads it with what it links to (about a minute, nothing runs); it
says what it found (one review, a lens; reviewers that stand alone, to
pick; a review in stages, a group that runs it as written); you check it,
then add it.

- The read with no agent decides nothing. `createCleaning` stops refusing a
  source that names reviewers, and stops refusing a name taken: the name
  is chosen on the result, and checked when it is added.
- `GET /api/lens/inside` stays, for one line under Source when it found
  agents (*names 5 agents: …*), saying its agent decides.
- `/tranchant import` follows: a command that names reviewers is cleaned,
  and the page lists them.

### 2. The result says what it read, what that runs, and its one alternative

Each card names what the agent read in one sentence, what it will run in a
review, and offers the other reading only where one exists:

| The agent read | The card says | Alternative |
| --- | --- | --- |
| one review | a lens, one agent on each review | none |
| reviewers that stand alone | each a lens you can turn on or off; its merge left out, Tranchant verifies and summarizes | **Keep its own flow instead**: read again with `AS_PROCESS`, a group |
| a review in stages | one agent runs it as written and starts the others, each stage shown | **Make lenses of it instead**: read again with `AS_LENSES`, reviewers to pick or one lens, never a group |

The lens's name, or the group's, is set on the card. A reading the person
turns down costs one more cleaning, said on the button.

### 3. Several at once: lenses only, never a skill

A glob, or the sources checked in Browse, add **lenses only**:

- **No skill.** A glob never matches a skill's folder, and Browse gives a
  skill no checkbox: picked, it fills Source alone. A skill is where a
  team writes a whole review, a process or stages; read alone, its agent
  says which.
- **No mix.** Each match's agent is given `AS_LENS`: it makes one lens, or
  refuses (*not one review: import it alone*), never reviewers to pick nor
  a group. The batch's results are all lenses to check.
- A command among the matches keeps the reviewers its read finds, listed
  under it, each one a lens; the command itself is none.

### 4. The agent's three readings, one field

`AS_PROCESS` becomes one of three, `READ_AS`: `process` (a group, as
today's `AS_PROCESS`), `lenses` (reviewers to pick or one lens, never a
group) and `lens` (one lens or refused). Absent, the agent decides. A
reading forced and not met fails, said why, as `AS_PROCESS` does today.

### 5. A source followed with what it relies on, a lens's and a group's

- **The agent says what it read.** Its report lists the files it read
  besides the entry (`read`, absolute paths, 40 at most), checked as
  `lib/reviewers.mjs` checks a reviewer's file: under the source's plugin
  or marketplace, or the project's and the user's `.claude`. Tranchant
  hashes the entry and each of them, and records the hashes with the lens,
  or with the group's process.
- **A review checks them first.** `lenses.mjs --check` hashes them again:
  one changed, gone or new in the entry's links, and the source is cleaned
  again before the review starts. A lens takes its new version as it does
  today. A group's process is read again as a process (`READ_AS:
  process`): its name and the slots the person chose stay, its file is
  rewritten, and the page says which steps changed. A cleaning that fails
  keeps the last version and says so, as a lens's does.
- **A group records its source, not a folder.** Its process keeps
  `source` (`qohash-sdlc:d5-build-review`, or the path given), resolved
  again at each review; `base` is its folder as resolved then. A plugin
  updated is a change of its files, cleaned again, never a broken link.
- **What it follows is shown.** A lens's editor, and a group's, list the
  files it follows beside its source.

### 6. A group says which kind it is

A group of lenses keeps its two circles; a group that runs a review in
stages shows a small brain, in the accent colour, and *a review in stages ·
N stages* beside its name. Both wherever a group is named: Groups, the
Group select before Start, the group chips of the Lenses tab, a battle's
setup, and the *being added* card of a review in stages.

## The pieces

1. **One form** (decision 1, decision 2's cards and their texts).
   `createCleaning` stops refusing on the read and on the name;
   `GET /api/lens/inside` gives `name` with any answer; **Import a review**
   on both tabs, Source, Where it lives, What happens, **Import**; the name
   on each card; the *being added* list on both tabs. The docs:
   `/tranchant import`, `GET /api/lens/inside`.
2. **`READ_AS`** (decision 4). `agents/clean.md`, `hooks/register.ts`,
   `clean.mjs --as <process|lenses|lens>` (`--process` kept as
   `--as process`), `POST /api/lens/import`'s `as`; **Make lenses of it
   instead** on a staged card.
3. **Lenses only, in a batch** (decision 3). `lib/glob.mjs` and
   `lib/picker.mjs` leave skills out of a glob and unchecked in Browse;
   `createCleanings` gives each `as: "lens"`.
4. **A source followed with what it relies on** (decision 5). `read` in
   the cleaning's report and `agents/clean.md`; the hashes in `lens.json`
   and in a group's `process` (`source`, `hashes`), `docs/settings.md` and
   `lib/groups.mjs`; `lenses.mjs --check` for both; a group's process
   cleaned again, its slots and name kept, what changed said on the page.
   Follows piece 2.
5. **The two kinds of group** (decision 6). The icon and its line in
   Groups, the Group select, the Lenses tab's chips, a battle's setup and
   the staged card.

## Open questions

- **A read that follows links.** `startedBy` could read the Markdown files
  a skill links to, one level down, as the cleaning agent does. Decision 1
  takes the read out of the decision; it would only make the line under
  Source right more often.
- **A skill that is one checklist.** Decision 3 leaves it out of a batch
  though it would make a lens; it is imported alone, one more step for a
  team with many. A glob could take skills once each match is read with
  `AS_LENS`, which already refuses the others: left for when a team asks.
