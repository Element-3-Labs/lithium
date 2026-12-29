## Why

Each worktree compiled every dependency again and built its own copy of the same server and web UI. The e2e scripts a change needs were picked by hand, one ran at a time, and all of them together only ran at a release, where several recent ones stopped on a script that had broken earlier.

## What Changes

- `pnpm worktree <branch>`: a worktree with the main checkout's Rust builds (APFS clones), env files and packages.
- The e2e runner builds the server and the web UI once for each distinct source, for all worktrees, and runs up to 3 scripts at once in slots all worktrees share.
- `pnpm test:related`: only the scripts the change needs. A file shared by the whole app runs a few guard scripts that walk every page, a change of only corners or colors those that measure them, and a file the picker can't place runs them all. What passed isn't run again until something it's about changes, in any worktree.
- What waits for its turn goes shortest first, and a job that waited 10 minutes before any other. A run ends with the time it waited, compiled and tested.
- `pnpm test:related` first says when the full run on `main` fails or is more than two days old.
- `pnpm test:full`: starts the full run on GitHub, or says how the last one went (`--status`).
- `pnpm check`: the pre-commit checks, for what changed, not repeated on code that passed.
- Every e2e script runs on `main` every 6 hours on GitHub, and the iPhone and Apple TV ones at night on the owner's Mac, each only when the code changed since its last run.
- A release still runs every test and every e2e script, now over 8 runners instead of 4.

## Capabilities

### New Capabilities
- `dev-workflow`: how builds are shared and which tests run when.

### Modified Capabilities

## Impact

`scripts/`, `apps/web/tests/e2e/`, `.github/workflows/lithium-e2e*.yml`, `AGENTS.md`, `docs/RELEASING.md`. Nothing in the product changes.
