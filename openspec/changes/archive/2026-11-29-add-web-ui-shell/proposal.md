# Proposal: add-web-ui-shell

## Why

Everything in M1 so far is API only. The owner needs a place to set up the server and run it: create the owner account, add a library by picking a folder, add a TMDB key, invite the household, and see what Lithium is doing. This is the server web UI from PRD §7, served by `lithium-server` itself.

Implements PRD **W1** (libraries), **W3** (users), the metadata part of **W8** (settings), the first-run wizard and simple-by-default rule of §7, the TV-usable requirement (**G13**), and supports **G7** (setup in under 5 minutes) and **G12** (the UI the apps will embed).

Visual direction (impeccable): the media-server category standard at Plex web-app craft, dark and artwork-forward, chosen by the user and recorded as a standing preference in PRODUCT.md. The surface brief holds the direction contract.

## What Changes

- **New app** `apps/server-ui`: Nuxt 4 single-page app (no SSR), Tailwind CSS v4, shadcn-vue components, built to static files that `lithium-server` serves (`ui_dir`).
- **Typed API client** `packages/api-client`, generated from the server's OpenAPI document.
- **First run:** a setup wizard while the server has no account: owner account → first library (folder browser) → TMDB key (optional, explained) → done.
- **Sign-in** page, session via the HttpOnly cookie, sign-out.
- **Shell:** sidebar navigation (Home, Libraries, Users, Settings), setup checklist banner until setup is complete, per-user **Advanced** toggle (stored in SQLite with the account) that reveals paths, ids and expert fields.
- **Libraries:** cards with poster strip, counts and live status (scan progress, metadata waiting, unavailable folder) updated from the event stream; add, edit (name, folders), rescan, delete, and access for users.
- **Browse and play (simple):** a library's items as a poster grid with search; item page with overview, children, play in the browser for formats the browser supports, resume and watched state.
- **Users:** list, create, edit role and password, delete; **Settings:** metadata (TMDB key, language), my account (name, password), my devices.
- **TV-usable:** arrow keys move focus spatially, visible focus everywhere, a 10-foot scale when `?tv=1` is set (the TV apps' web view will set it).
- **Artwork-adaptive UI (signature move, user-requested, like Plexamp):** the server extracts a palette (deep background, vivid accent) from each downloaded poster; the UI tints its background, accents and focus ring to the selected or focused item's palette, falling back to the default charcoal and amber.
- **Server:** library responses gain statistics (item and file counts, total size, items waiting for metadata, sample artwork) so cards need one request.

## Non-goals

- Dashboard home with activity charts, calendar, downloads, monitoring (later milestones).
- Transcoding or subtitles in the browser player; formats the browser cannot play show a clear message.
- Internationalization (English only in M1; copy is kept in components for later extraction).

## Capabilities

### New Capabilities
- `web-ui`: the server web UI's flows: first-run setup, sign-in, navigation shell, libraries, users, settings, browse and play, live updates, Advanced toggle, TV usability.

### Modified Capabilities
- `libraries`: the library response gains statistics.
- `metadata`: posters yield an artwork palette exposed on items.
- `user-management`: users store UI preferences (Advanced, setup checklist hidden).
- `playback-state`: the duration reported with progress is stored and returned.

## Impact

- **Code:** `apps/server-ui/**` (new), `packages/api-client/**` (new), `crates/lithium-server/src/library/mod.rs` (stats), `src/metadata/images.rs` (palette), migration `0006_item_colors.sql`, root `package.json` scripts, CI job for the web UI.
- **Tooling:** pnpm workspace with Nuxt 4, Tailwind v4, shadcn-vue (reka-ui), openapi-typescript/openapi-fetch, Vitest.
