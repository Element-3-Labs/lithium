## 1. Shared builds

- [x] 1.1 `scripts/worktree.sh` (`pnpm worktree`): clone `target/`, copy env files, install packages
- [x] 1.2 `scripts/build-cache.mjs`: one server and one web UI per distinct source, with its tests

## 2. e2e

- [x] 2.1 `lib/areas.mjs` and `lib/select.mjs`: the scripts a change needs (`pnpm test:related`), with their tests
- [x] 2.2 `lib/parallel.mjs`: slots, `--jobs`, `--shard`, `--retry`, `--report`
- [x] 2.3 Every script passes on GitHub through the new runner (lithium-e2e on this branch)
- [x] 2.4 Several scripts at once pass on a Mac

- [x] 2.5 Guard scripts for what every page uses, and changes of looks alone (`lib/areas.mjs`)
- [x] 2.6 `lib/passed.mjs`: what passed isn't run again until something it's about changes, with its tests
- [x] 2.7 The guard scripts pass on a Mac through `pnpm test:related`, and a second run skips them

## 3. Periodic runs

- [x] 3.1 `lithium-e2e-periodic.yml` and `scripts/e2e-issue.mjs`
- [x] 3.2 `scripts/e2e-nightly.mjs`, set up by `scripts/dev-env.sh`
- [x] 3.4 `scripts/test-full.mjs` (`pnpm test:full`)
- [ ] 3.3 A second periodic run on the same code stops at once (once on `main`)

## 4. Checks and docs

- [x] 4.1 `scripts/check.mjs` (`pnpm check`), `scripts/clean.sh`
- [x] 4.2 `WORKFLOW.md`, `AGENTS.md`, `README.md`, `docs/RELEASING.md`
