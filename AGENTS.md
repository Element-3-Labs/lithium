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
1. **Every feature or behavior change starts as an OpenSpec change**: `/opsx:propose "<idea>"`, then `/opsx:apply`, then `/opsx:archive` once it is merged. `openspec list` shows the project status.
2. **Commits**: Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:`, `perf:`). One commit per coherent fix or feature. Keep `main` releasable.
3. **Checks**, by when (server tests run with `cargo nextest`: `cargo install cargo-nextest --locked`):

   | When | Run |
   |---|---|
   | While coding | Only what the change touches: `cargo nextest run -E 'test(/^search::/)'` (a test module of `tests/it/`, or a `src/` module) and `pnpm --filter web exec vitest run <file>` |
   | Before each commit, once | `cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo nextest run`, then `pnpm typecheck && pnpm test` |
   | The UI changed | The matching e2e scripts in `apps/web/tests/e2e/`, Chrome only (`BROWSERS=chrome`) |
   | CI, before a release | Everything, e2e in Chrome and WebKit, plus `cargo test --doc` (nextest skips doctests) |

   Server integration tests are modules of one binary, `crates/lithium-server/tests/it/`: a new area is a new module in `main.rs`, not a new file in `tests/`.
4. **Disk space**: Cargo never deletes stale builds. Run `pnpm clean:rust` (needs `cargo install cargo-sweep`) now and then to drop artifacts unused for 7 days.

## Code principles (ponytail)
- Write the least code the task needs. No speculative abstractions, no unused options.
- Never cut validation, error handling, security or accessibility to save lines.
- Test any logic that branches, loops, parses input, or touches auth/security.
- Mark deliberate shortcuts with a `shortcut:` comment that says what a full solution would need.

## Product principles
- **Content-neutral core.** Never add tracker/indexer definitions, debrid integrations or content catalogs to this repo. Those are addons (PRD §6).
- **Simple by default.** Every setting needs a working default. Expert options go behind the "Advanced" toggle.
- **TV-usable.** Every UI must work with a D-pad alone (visible focus, no hover-only actions).

## Design (impeccable)
UI work follows [PRODUCT.md](PRODUCT.md) and [DESIGN.md](DESIGN.md). Run `/impeccable audit` and `/impeccable polish` on UI changes.

## Agent plugins
Installed at project level (`.claude/`):
- **impeccable** design skills. Hooks are per developer: run `npx impeccable install --project --providers=claude -y` once (it writes `.claude/settings.local.json`).
- **ponytail**, enabled in `.claude/settings.json`. The first time, add the marketplace: `claude plugin marketplace add DietrichGebert/ponytail`.
