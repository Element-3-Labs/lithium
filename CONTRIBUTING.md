# Contributing to Lithium

Thanks for helping. How the project works (OpenSpec changes, checks, commits) is in
[AGENTS.md](AGENTS.md); the product is described in [docs/PRD.md](docs/PRD.md).

## Contribution terms

Lithium is open source under the [Apache License 2.0](LICENSE). As its section 5 says, any
contribution you submit is under the same license, unless you state otherwise. Submit only work
you wrote or have the right to share under it.

## Trademarks

The name and logo are covered by the [trademark policy](TRADEMARKS.md), not by the license.

## Setting up a Mac, or moving to a new one

`scripts/dev-env.sh setup` checks every tool the project needs: Xcode, Homebrew tools (`scripts/Brewfile`), Rust, Node, the Android SDK and emulators, and Claude Code. It installs what is missing, asking before each install, then prepares the repo (`pnpm install`, logins).

To move your whole environment to another Mac:

1. On the old Mac, run `scripts/dev-env.sh pack`. Commit and push your work first: the archive holds only what git doesn't.
   - It writes `~/Lithium dev env/`. That folder holds the files git doesn't hold, encrypted with a passphrase you choose: env files, signing keys and tokens, the test servers' data and media, and Claude's project memory.
   - Add `--with-offline` to also pack the desktop app's offline downloads.
2. Copy that folder to the new Mac.
3. On the new Mac, double-click `Install Lithium dev env.command` in that folder.
   - It clones the repo, runs `setup`, puts every file back where it was, then checks that the server builds and the UI typechecks.
   - If your username changed, it also updates the paths stored in the test databases.
