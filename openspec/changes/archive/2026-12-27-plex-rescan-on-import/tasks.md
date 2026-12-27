## 1. Server: rescan Plex after an import

- [x] 1.1 In `crates/lithium-server/src/connections/plex.rs`, add `Options.rescan` (default on) and `pub async fn rescan(state, kind, folders)`. It loads the server's Plex connection (`kind = 'plex'`, no owner) with `rescan` on, reads `/library/sections`, sends one partial refresh per folder inside a library location (whole path components), and otherwise one full refresh per library of the matching type. Unit-test the folder matching (`/media/Movies2` isn't in `/media/Movies`; trailing slashes) and the kind to type mapping with `cargo nextest run -E 'test(/plex::/)'`.
- [x] 1.2 In `crates/lithium-server/src/acquire/import.rs` `finish`, spawn `plex::rescan` with the touched folders after `scan_dirs`, logging a failure with `warn!`. Add a test to `tests/it/monitoring.rs` (where the download import fixture is) against a stub Plex that records refresh requests: same paths → one partial scan in the right library; other paths → a full refresh of the show libraries only; option off → nothing; a person's own Plex → nothing; stub down → the download is imported with no `import_error`. Run `cargo nextest run -E 'test(/an_import_asks_the_servers_plex/)'`.

## 2. Web: the option on the Plex card

- [x] 2.1 In `apps/web/src/pages/server/[key]/settings/connections.tsx` `PlexSettings`, add a heading "After each download" with the switch "Rescan Plex after each download" (`options.rescan !== false`, saved through `setOption('rescan', …)`), usable with the keyboard and the D-pad. Check with `pnpm typecheck`, then run `/impeccable audit` on the card.
- [x] 2.2 Write `apps/web/tests/e2e/plex-rescan.mjs`. It starts a stub Plex (sections with a Movies location in the films folder) and a seeder (`lib/torrents.mjs`, as in `release-to-library.mjs`), connects Plex through the API, then grabs and imports a movie. It checks that the stub received a partial scan of the movie's folder, turns the switch off on the Plex card in Chrome, checks that it stays off after a reload, imports a second release, and checks that the stub received nothing more. Run `cd apps/web && node tests/e2e/run.mjs plex-rescan`. Also run `plex-sync` and `release-to-library`, which touch the same card and import.

## 3. Website

- [x] 3.1 In `apps/site/src/content/features/automation.yaml`, add to the Plex section that Lithium asks Plex to rescan each download's folder (on by default, partial when Plex sees the same folders). In `apps/site/src/data/catalog.ts`, add an entry "Plex stays up to date" linking to `/features/automation/`. Check with the site's build (`pnpm --filter site build`).

## 4. Before merging

- [x] 4.1 Run the pre-commit checks (`cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo nextest run`, then `pnpm typecheck && pnpm test`) and the e2e scripts from 2.2. Check that all pass.
