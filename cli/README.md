# tranchant

[Tranchant](https://github.com/annotant/tranchant), the code review app:
`tranchant` opens it in your browser for the project of the folder you are
in, with no Claude Code session. It lists the project's open pull or merge
requests with `gh` or `glab`, and for the one you pick, runs its review and
shows it: you settle each finding from the page, and a background Claude
Code session makes the fixes.

```sh
npm install -g tranchant
cd ~/dev/your-project
tranchant
```

Or once, with no install: `npx tranchant`.

The package is the whole app: its server, its page, and in `plugin/` the
Claude Code plugin its background sessions load. Nothing else is installed.
A review needs [Claude Code](https://claude.com/claude-code) signed in with
claude.ai, and `gh` or `glab` logged in; the app's version is this
package's, whatever plugin Claude Code itself has.

```
tranchant [open] [--project <dir>] [--no-open]   # open the folder's project (the default)
tranchant stop [--project <dir>]                 # stop its app
tranchant update                                 # install the latest, and restart the running apps on it
tranchant --version                              # the app's version, and apart, the plugin Claude Code has
tranchant --help
```

Published by the [Release workflow](https://github.com/annotant/tranchant/blob/main/.github/workflows/release.yml)
with every release, with provenance. MIT licensed.
