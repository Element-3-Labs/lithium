# Lithium — agent and contributor guide

Lithium is a self-hosted media platform: media server + *arr-style monitoring + embedded torrent engine, with one client app for TVs and desktops. The product source of truth is [docs/PRD.md](docs/PRD.md).

## Layout
- `crates/lithium-server` — Rust server (axum, tokio, sqlx/SQLite, librqbit, iroh, FFmpeg).
- `apps/web` — the web UI: React + Vite + shadcn/ui + Tailwind v4. Served by the server as static files, and the base of every platform app.
- `apps/desktop` (Tauri 2), `apps/android` (Capacitor: Android TV, Google TV, Fire TV), `apps/tizen`, `apps/webos`, `apps/xbox` — thin shells around the web UI.
- `apps/appletv` — Expo + react-native-tvos: the Apple TV app (no web view on tvOS), mirroring the web UI's TV mode.
- `packages/*` — shared TS: `core` (logic shared by web and Apple TV), `api-client` (generated), `tokens`.
- `openspec/` — specs and change proposals.

## Workflow
Follow [WORKFLOW.md](WORKFLOW.md) for worktrees, when each check runs, choosing tests, sharing builds and the machine. Read it before starting work. Below is only what is specific to Lithium.

1. **Every feature or behavior change starts as an OpenSpec change**: `/opsx:propose "<idea>"`, then `/opsx:apply`, then `/opsx:archive` once it is merged. `openspec list` shows the project status.
   **Every feature is on the website** in the same change (`apps/site`): an entry in the `/features/` catalog (`src/data/catalog.ts`), and a point or section on its feature page (`src/content/features/*.yaml`) or media page (`src/content/media/*.yaml`). A changed feature updates its text, and "coming soon" goes once it ships.
   **Every feature ships with an e2e test**: a script in `apps/web/tests/e2e/` that walks the feature as a person would, in Chrome, and passes before the change merges. A change to an existing feature updates the script that covers it (add one if none does). The OpenSpec `tasks.md` lists that script. **No exceptions**: a unit or server test doesn't replace it, and a feature that needs an outside service (Plex, Jellyfin, an AI model…) is walked against a stub of it. If the script couldn't be run, say so: the change isn't done.
2. **Branches and deploying**: work lands on `main`. `env/production` is what's released: a push to it runs every test, builds every app, publishes the release and deploys the website, each step only if the ones before passed (`docs/RELEASING.md`). **To deploy, force-push `main` into it: `git push --force origin main:env/production`.** Website only (no apps, no e2e): `gh workflow run lithium-site.yml --ref main`. Nothing is committed on `env/production` itself; deploy only when asked to.
3. **Commits**: Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:`, `perf:`). One commit per coherent fix or feature. Keep `main` releasable.
4. **Commands** for the checks (WORKFLOW.md says when each runs):
   - Before a commit: `pnpm check` (lint, types and tests of what changed: Rust's when Rust changed, each package's when it or one it uses did, nothing for docs; `--all` runs everything), then `pnpm test:related` (the e2e scripts the change needs, in Chrome). Neither runs again what passed on the same code, in any worktree.
   - `pnpm test:related`: `--list` says which scripts and why, `--force` also runs what passed already, `--all` picks every script, and names or words pick by hand (`pnpm test:related playback calendar`). When it says every script, run them on GitHub instead: push the branch, then `gh workflow run lithium-e2e.yml --ref <branch>`.
   - `apps/web/tests/e2e/lib/areas.mjs` says which scripts walk which files. A new page, feature component, server module or script gets its line there in the same change: a file it can't place runs every script. A file of `packages/core` or the server with no line takes those of the files that use it; plain `mod x;` lines and the generated API client ask for nothing. When the full run finds what the related scripts missed, add the missing line with the fix.
   - The full run is on GitHub, not on this Mac: every e2e script every 6 hours on `main` when the code changed (lithium-e2e-periodic), and the other tests at each push (lithium-ci). Nothing to start after a merge; `pnpm test:full --status` shows the last ones, `pnpm test:full` starts the e2e one now. Failures are in the issue "e2e failing on main": fix those before the next feature (`pnpm test:related` says so first, and when the last run is over two days old). The iPhone and Apple TV scripts run at night on the owner's Mac (`pnpm e2e:nightly`).
   - A release runs everything, always (lithium-production). Never cut anything from it.
   - While coding: `cargo nextest run -E 'test(/^search::/)'` (a test module of `tests/it/`, or a `src/` module; `cargo install cargo-nextest --locked`) and `pnpm --filter web exec vitest run <file>`. Server integration tests are modules of one binary, `crates/lithium-server/tests/it/`: a new area is a new module in `main.rs`, not a new file in `tests/`.

## Housekeeping (servers, apps, builds)
Several sessions share one Mac: what one leaves running slows everyone's servers and tests.

- **Test servers**: start each on its own port, from a copy of its data folder, and stop it as soon as its check is done. Started as a background task, stop the task; never leave one running between tasks. Before starting another, list what runs: `pgrep -fl "lithium-server|lithium-desktop|vite"`.
- **Shared servers** (a server someone uses, e.g. on 8730): one session owns it at a time, and says so to the others. Run a **release build** (`cargo build --release -p lithium-server`); a debug build is several times slower. Back up the database (`sqlite3 lithium.db ".backup …"`) before replacing the binary.
- **Desktop app** (`pnpm dev:desktop`): one instance. It keeps a Vite dev server running; close the app when done, and check that `vite` is gone too.
- **Worktrees**: make them with `pnpm worktree <branch>` (in `.claude/worktrees/`): the main checkout's Rust builds come along as clones (nothing to compile again, no disk used), with its `.env.local` files and the packages. Each keeps its own `target/`: never set a shared `CARGO_TARGET_DIR`, where one branch's server would replace another's.
- **Builds**: the e2e runner builds the release server and the web UI once for each distinct source, for all worktrees (`scripts/build-cache.mjs`, in `~/.cache/lithium/builds`; `node scripts/build-cache.mjs server` prints the path of this checkout's). It and `pnpm check` take turns on the Mac by themselves, the shortest first (after 10 minutes of waiting, a job goes before any other), and at most 3 e2e scripts run at once, all worktrees together (one when the Mac is short of memory). Each run ends with where its time went: `waited 2 min, compiled 5 min, tested 3 min`. A build or a test run started by hand doesn't wait: check `pgrep -fl "rustc|cargo-nextest"` first.
- **Disk space**: a full disk stops every session (no command runs, no build, no test). Keep it from filling:
  - **When**: at the start of a session, check `df -h .`. Run `pnpm clean` when less than 50 GB is free, when `target/` passes about 40 GB (`du -sh target`), or when a week has passed since the last run. `pnpm clean --dry-run` only measures.
  - **What it deletes** (all made again by a build or an install): Rust artifacts unused for 7 days or from removed toolchains, then the oldest down to 15 GB, and incremental caches untouched for 3 days, in `target/`, each Tauri app's `src-tauri/target/` and each worktree's `target/` (needs `cargo install cargo-sweep`; skipped while a build runs); Xcode's `DerivedData` for the iPhone app (`App-*`) untouched for 14 days; packages no project uses in the pnpm store; Homebrew's old versions; stale worktree records; shared builds (`~/.cache/lithium/builds`) unused for 7 days.
  - **What it only lists**, for the owner to decide: simulators, Android emulators, Xcode archives, the Apple TV's `DerivedData`, worktrees. Agents never delete those, nor anything about the Apple TV, nor another session's files, nor the owner's data (databases, media, `~/Library` outside the caches above).
  - **What each task deletes itself, once done**: copies of data folders, test media and screenshots (they go in the session's scratchpad, never in the repo); e2e homes (`E2E_HOME`); release worktrees and archives (`.xcarchive`, exports); downloaded artifacts and logs; a merged branch's worktree.
  - **Never commit** build output, caches or media: if a new tool writes a folder in the repo, add it to `.gitignore` in the same change.
- **Dev environment migration** (`scripts/dev-env.sh`, `scripts/Brewfile`, CONTRIBUTING.md): keep it complete, so a new Mac gets a working setup in one step. When a change adds a tool, SDK, app or global CLI the project needs, add it to `setup_tools` or the Brewfile. When it adds a file outside git that the dev setup needs (an env file, a key, a token, a data folder, a setting), add it to the lists at the top of the script. Remove what stops being needed. Never print or commit what the archive holds.
- **At the end of a task**: stop what you started, and say what still runs and why.

## Dependencies (kept current by agents)
Agents keep every dependency up to date, without being asked.

- **When**: at the start of a session, when the last check (below) is more than 7 days old; and at once when a security advisory names something we use. Then write today's date here. **Last check: 2026-12-24.**
- **What to check**, in every lockfile:
  - Rust: `Cargo.lock`, `apps/desktop/src-tauri/Cargo.lock`, `apps/server-app/src-tauri/Cargo.lock`. Run `cargo update --dry-run --verbose` (compatible updates, and newer incompatible versions marked "available") and `cargo audit` (advisories).
  - JS: `pnpm outdated -r` and `pnpm audit`; `apps/raycast` on its own (`npm outdated`, `npm audit`).
  - Platforms: `npx expo install --check` in `apps/appletv` (Expo pins versions to its SDK: an SDK upgrade is one change on its own); Capacitor and Gradle in `apps/android`; Tauri's crates and `@tauri-apps/*` packages move together.
  - Toolchains and CI: `rust-toolchain.toml`, `packageManager` in `package.json`, the actions in `.github/workflows/`.
- **How to update**:
  - Security fixes: right away, whatever version jump they need.
  - Patches and minors: batched, one `chore(deps):` commit per ecosystem (Rust, JS, each platform). Take a release once it is 3 days old (a bad or hijacked release is usually pulled by then), except for a security fix.
  - Majors: one at a time, each in its own commit, after reading its changelog or migration guide. A major that changes what people see or do starts as an OpenSpec change, like any behavior change.
  - Versions pinned with `=` (e.g. `objc2-app-kit`, `tract-onnx`) stay pinned until their reason is gone: find it (`git log -S`) before moving them.
  - A dependency that can't be updated yet (breaks a build, needs work) stays where it is: say why in the report, and add a `shortcut:` comment next to it if it stays behind for a while.
- **Verify** before committing: the pre-commit checks, plus the e2e scripts of what the update touches (all of them for what every page uses: React, Vite, Tailwind, Radix, Sonner, the router). A platform dependency also needs its app built: Tauri → the desktop app, Capacitor → Android, Expo → the Apple TV simulator.
- **Report** what moved, what stayed behind and why. Deploy only when asked.

## Code principles (ponytail)
- Write the least code the task needs. No speculative abstractions, no unused options.
- Never cut validation, error handling, security or accessibility to save lines.
- Test any logic that branches, loops, parses input, or touches auth/security.
- Mark deliberate shortcuts with a `shortcut:` comment that says what a full solution would need.

## Product principles
- **One change, every app.** A change made to one app version (web, desktop, iPhone, Android and Android TV, Apple TV, Tizen, webOS, Xbox) is made to all the others too. When a platform's limits stop it or force it to differ, ask the person what to do there: don't skip it or decide alone.
- **Content-neutral core.** Never add tracker/indexer definitions, debrid integrations or content catalogs to this repo. Those are addons (PRD §6).
- **Simple by default, nothing hidden.** Every setting needs a working default. Every option shows: there is no "Advanced" toggle (removed on purpose; don't bring one back).
- **TV-usable.** Every UI must work with a D-pad alone (visible focus, no hover-only actions).
- **Names link to their page.** Wherever the app names a title, artist, album, track, show, season, episode, playlist or person, the name links to its page (their ids come with the data).
- **Every action answers at once.** Whatever a person presses, clicks or selects shows a reaction immediately, in the place they acted: the button turns to its loading state (spinner, disabled) until the work is done, then the result or the error shows. Never a control that looks like nothing happened, or a note that closes while its work goes on. The feature's e2e script checks it.
- **Keys land on content.** A page opened with the keyboard or a remote focuses its first item: mark media tiles `data-media`, or the place to start (a list, a form, the Play button) `data-arrival` (`lib/focusFirstMedia.ts`).

## Reminders for the owner
At the start of a session, check these and remind the owner of any whose time has come (then update this list):
- **From 2027-04-06** (Lithium's first release is 4 months old): submit Lithium to [awesome-selfhosted](https://github.com/awesome-selfhosted/awesome-selfhosted-data). The owner submits it: the list asks a person, not an agent, to confirm the submission. `docs/launch/directories.md` has the entry.
- **When releases have the Windows installer again:** send the winget manifests (`packaging/winget/`) to microsoft/winget-pkgs.
- **When the repository has about 75 stars, or people ask for it:** send the cask to Homebrew's own list (homebrew-cask). Until then it's in [Element-3-Labs/homebrew-tap](https://github.com/Element-3-Labs/homebrew-tap).
- **After a few months of releases, and once it builds from source offline:** Flathub (`packaging/flathub/`; Flathub refuses repackaged `.deb`s and very new apps).
- **Pull requests waiting for a store's review:** CasaOS [#1240](https://github.com/IceWhaleTech/CasaOS-AppStore/pull/1240), TrueNAS [#7002](https://github.com/truenas/apps/pull/7002) (a draft: mark it ready once its checks run and pass). Answer reviews; once merged, the install guide's "On a NAS" names the store.
- **Ask the owner first:** Unraid Community Apps (a forum support thread and the CA form, on the owner's forum account) and an Umbrel community app store (a new public repository).
- **The owner does these by hand:** upload `assets/social-preview.jpg` in the repository's Settings → Social preview, and post the drafts in `docs/launch/`.

## Feedback issues
Issues labelled `from app` come from the apps' "Declare an issue". To check one, download its diagnostic report first (when the issue says **Diagnostic report: kept privately for the team, ref …**):
`scripts/issue-report.sh <issue number> <scratchpad>/report-<number>.json`
- The key it needs is in `~/.config/lithium/reports-token` (or `$LITHIUM_REPORTS_TOKEN`). The script reads it: never print, copy or commit the key.
- Reports are kept 90 days; older issues and those sent without diagnostics have none.
- The report holds private data (server addresses, titles, names): use it to find the cause, never quote it in an issue, commit or PR, and delete your copy when done.

## Design (impeccable)
UI work follows [PRODUCT.md](PRODUCT.md) and [DESIGN.md](DESIGN.md). Run `/impeccable audit` and `/impeccable polish` on UI changes.

## Agent plugins
Installed at project level (`.claude/`):
- **impeccable** design skills. Hooks are per developer: run `npx impeccable install --project --providers=claude -y` once (it writes `.claude/settings.local.json`).
- **ponytail**, enabled in `.claude/settings.json`. The first time, add the marketplace: `claude plugin marketplace add DietrichGebert/ponytail`.
