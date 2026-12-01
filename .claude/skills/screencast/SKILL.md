---
name: screencast
description: >-
  Records a screencast of Tranchant's page for a pull request: the page
  served on the playground's review (or a fixture), driven by a short
  Playwright scenario with a drawn cursor and captions, saved as an MP4 in the
  git-ignored screencasts/ folder, then named in the pull request's
  "## Screencast" section. Use it when the user asks for a video, a demo or a
  screencast of a change to Tranchant, or when a pull request changes what
  the page shows.
---

# Screencast

A pull request that changes what the page shows carries a `## Screencast`
section: one line saying what the video shows, in the order it shows it,
then the video. See #149 or #146 for the tone.

## 1. Decide what to show

Read the diff. Only what a reviewer sees on the page counts:
`skills/tranchant/page/src/`, or a script whose output the page renders
(the server's routes, a review's files). Hooks, docs and tests alone have
no screencast: say so and stop.

Plan 20 to 60 seconds: the state before, the action, the state after.
One idea per caption, ten words or so.

## 2. The data: fixtures only

The video is published on GitHub. Record only the playground's reviews
(`test/fixtures/playground.mjs`: `ours` by default, `--theirs`,
`--front-end`) or another fixture of `test/fixtures/`. Never a review from
`~/.cache/tranchant/`, whose code, findings and paths belong to real
projects.

A state the fixture lacks (agents at work, a process's stages, a finding
fixed) is written by the scenario into `review.dir`, as the hooks would
write it: the server watches the folder and the page follows. The formats
are in `docs/review-file.md`.

## 3. Write the scenario

`screencasts/<name>.scenario.mjs` (git-ignored), its default export an async
function of `{ page, sc, review, root }`:

```js
export default async function ({ page, sc, review }) {
  await sc.caption('Fix now hands the finding to its agent.')
  await sc.click(page.getByRole('button', { name: 'Fix now' }).first())
  await sc.pause(1200)
  await sc.caption()
}
```

- Every on-camera action goes through `sc`: `click`, `hover`, `type`,
  `caption(text?)`, `pause(ms)`. Each moves the drawn cursor there, as
  Playwright's recorder shows no cursor and its clicks teleport.
- Find elements by role and accessible name, as the page's tests do
  (`skills/tranchant/page/test/`).
- Leave a beat (`sc.pause(800)` or more) after each change, so it can be read.

## 4. Record

```sh
npm run build
node .claude/skills/screencast/scripts/record.mjs screencasts/<name>.scenario.mjs
```

Options: `--playground --theirs` (or `--front-end`), `--review <file>`
for another fixture, `--verify` for a `/tranchant review`'s envelope,
`--size 1440x900` (the default), `--out <file.mp4>`. It prints
`RECORDED <file>`; it needs `ffmpeg`.

## 5. Check it frame by frame

```sh
ffmpeg -loglevel error -y -i screencasts/<name>.mp4 -vf "fps=1/2,scale=720:-1,tile=4x2" -frames:v 1 <scratchpad>/frames.png
```

Read the sheet: the change on screen, the captions over nothing that
matters, no blank or loading frame, no error. Fix the scenario and record
again until it is right; two failed recordings: stop and say why.

## 6. Attach it

Add the section to the pull request's description, above
`## How it was tested`, the body read first with
`gh pr view <n> --json body -q .body`:

```markdown
## Screencast

<what it shows, in order, one line>

![<name>](screencasts/<name>.mp4)
```

Then, from the repository's root, where that path resolves:

```sh
gh pr edit <n> --body-file <file> --attach screencasts/<name>.mp4
```

`gh` (2.99.0 or later) uploads the video and puts its URL in place of the
reference. Read the body again: the URL is there, nothing else changed. An
older `gh`: write `<!-- drop screencasts/<name>.mp4 here -->` instead and
tell the user to drag the file onto it in the pull request's editor. Never
commit the video.
