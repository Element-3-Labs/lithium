## 1. Shared builds

- [x] 1.1 `scripts/worktree.sh` (`pnpm worktree`): clone `target/`, copy env files, install packages
- [x] 1.2 `scripts/build-cache.mjs`: one server and one web UI per distinct source, with its tests

## 2. e2e

- [x] 2.1 `lib/areas.mjs` and `lib/select.mjs`: the scripts a change needs (`pnpm e2e`), with their tests
- [x] 2.2 `lib/parallel.mjs`: slots, `--jobs`, `--shard`, `--retry`, `--report`
- [x] 2.3 Every script passes on GitHub through the new runner (lithium-e2e on this branch)
- [x] 2.4 Several scripts at once pass on a Mac

## 3. Periodic runs

- [x] 3.1 `lithium-e2e-periodic.yml` and `scripts/e2e-issue.mjs`
- [x] 3.2 `scripts/e2e-nightly.mjs`, set up by `scripts/dev-env.sh`
- [ ] 3.3 A second periodic run on the same code stops at once (once on `main`)

## 4. Checks and docs

- [x] 4.1 `scripts/check.mjs` (`pnpm check`), `scripts/clean.sh`
- [x] 4.2 `AGENTS.md`, `docs/RELEASING.md`
