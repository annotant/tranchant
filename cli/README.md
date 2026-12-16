# tranchant

The `tranchant` command opens [Tranchant](https://github.com/annotant/tranchant),
the code review app, for the project of the folder you are in, in your
browser, without a Claude Code session: its open pull or merge requests,
listed with `gh` or `glab`, and for the one you pick, its review.

```sh
npm install -g tranchant
cd ~/dev/your-project
tranchant
```

Or once, with no install: `npx tranchant`.

The command runs the Tranchant plugin that Claude Code installed, its newest
version, so the app and your sessions read the same reviews. Install the
plugin first:

```sh
claude plugin marketplace add annotant/tranchant#stable
claude plugin install tranchant@tranchant
```

```
tranchant [open] [--project <dir>] [--no-open]   # open the folder's project (the default)
tranchant stop [--project <dir>]                 # stop its app
tranchant --version                              # this command's version and the plugin's, the one that runs
tranchant --help
```

Published by the [Release workflow](https://github.com/annotant/tranchant/blob/main/.github/workflows/release.yml),
with provenance, at the plugin's version. MIT licensed.
