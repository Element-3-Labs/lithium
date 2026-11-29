# Design: add-web-ui-shell

## Context

The API is complete for M1 (auth, libraries, items, metadata, playback, events). This is the first frontend. Visual direction: the media-server category standard, dark and artwork-forward, at the craft level of the Plex web app, and of the Plex Apple TV app for browsing and TV mode (see PRODUCT.md brand commitments and the `apps/server-ui` surface brief). DESIGN.md is written after the build from what shipped.

## Goals / Non-Goals

**Goals:** small, boring frontend architecture; types generated from the API so drift breaks the build; every screen usable by keyboard/D-pad.

**Non-Goals:** SSR, a component library of our own beyond what screens need, state management libraries.

## Decisions

### D1. Nuxt 4 SPA, static build
`ssr: false`, `nuxi generate` → `.output/public`, served by `lithium-server --ui-dir`. Dev: `nuxt dev` with a Vite proxy of `/api` (HTTP and WebSocket) to `http://localhost:8730`, so the session cookie is same-origin in dev and prod.
*Alternative:* plain Vue + Vite. Nuxt was the user's stack choice; file routing and auto-imports pay for themselves.

### D2. API client: openapi-typescript + openapi-fetch
`packages/api-client` holds `schema.d.ts` generated from `/api/v1/openapi.json` (a script dumps it from a running server or the test binary) and exports a `createClient`. The UI wraps it in `useApi()` that sets `credentials: 'include'`, maps `401` to a redirect to `/login?next=…`, and turns problem+json into an `ApiError` with `detail`. The generated file is committed; CI checks it is up to date by regenerating it from the built server.

### D3. Components: shadcn-vue on reka-ui, Tailwind v4 tokens
Only the components screens use (button, input, label, dialog, dropdown-menu, select, switch, tabs, sonner toasts, skeleton, badge, progress, table). Theme tokens are CSS variables in `assets/css/main.css` (`@theme`): charcoal ground, panel, hairline, text strengths, amber accent, state colours. Dark only for M1 (the category standard; light mode later).

### D4. State without a store library
`useSession()` (current user, needs_setup) and `useServer()` (libraries, settings) as `useState` composables. `useEvents()` opens one WebSocket to `/api/v1/events` (cookie-authenticated), reconnects with backoff, and exposes an event hook; library cards refetch their library on `library.scan` / `metadata.updated` (debounced 500 ms).

### D5. Routing and guards
Global middleware: fetch `/setup` once; `needs_setup` → `/setup`; no session (`/me` 401) → `/login?next=`. Admin-only pages check the role.
Routes: `/setup`, `/login`, `/` (home: continue watching + libraries), `/libraries`, `/libraries/[id]`, `/items/[id]`, `/users`, `/settings/{account,devices,metadata}`.

### D6. TV usability
A small spatial-navigation composable (~80 lines): on arrow keys, pick the nearest focusable element in that direction by geometry (center distance with direction weighting), `Escape` = back. Enabled globally (harmless with a mouse). `?tv=1` sets a `tv` class on `<html>` (stored in sessionStorage) that raises the root font size and spacing scale; focus ring 3 px amber with 3 px offset everywhere. TV browse view follows the Plex Apple TV pattern: the focused item's backdrop fills the background behind poster rows.

### D7. Server: library stats
`Library` gains `stats { item_count, file_count, total_size, metadata_pending, artwork[] }` computed in one grouped query per library (counts over `items`/`media_files`, up to six `poster_url`s of matched top-level items, newest first).

### D8. Artwork palette (signature move)
Server: when `images::download` stores a poster, decode it, downscale to 48 px wide, bucket pixels into a 4-bit-per-channel histogram ignoring near-black/near-white, pick the most populous bucket as the base hue and the most saturated frequent bucket as the accent. Background = base hue at HSL lightness 12–16% (lowered until white text has ≥ 4.5:1); accent = accent hue with saturation ≥ 55% and lightness raised until ≥ 3:1 against the background; `text` = black or white, whichever contrasts more with the accent. Stored as JSON in `items.colors` (migration `0006_item_colors.sql`), exposed on `Item`. Backfill: existing posters get a palette on the next metadata refresh (none exist in released data).
UI: `useArtworkTheme(colors)` sets `--bg-tint`, `--accent`, `--accent-fg` on a wrapping element; Tailwind tokens read those variables; `transition: background-color 200ms` (disabled under `prefers-reduced-motion`). Item pages set it from the item; grids set it from the focused tile (Plex Apple TV / Plexamp behaviour), resetting on blur to the default theme.

### D9. Player
Native `<video>`/`<audio>` with `src=/api/v1/files/{id}/stream`. Resume: set `currentTime` to `position` on `loadedmetadata`. Report progress every 10 s, on pause and on `pagehide` (`fetch(..., {keepalive:true})`). `canPlayType` with the media info (container/codec) decides whether to try; on `error` show "This browser can't play this file (MKV/HEVC…). The Lithium apps will."

### D10. Testing and CI
Vitest for composables (spatial nav, setup checklist logic, API error mapping). `nuxi typecheck`. A CI job: pnpm install, typecheck, test, generate. Visual checks with impeccable's capture tooling against a running server with sample data; finish review per the surface brief.

## Risks / Trade-offs

- [Browser codec support is narrow (MKV/HEVC/DTS)] → Clear message; the apps and transcoding (M4) cover it.
- [Generated client drifts from the server] → Regenerated in CI from the built binary; diff fails the job.
- [Spatial navigation heuristics can trap focus in odd layouts] → Layouts are grid-based; tests cover grids and the sidebar; Tab still works.
