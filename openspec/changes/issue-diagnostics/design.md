# Design

## Context

See proposal.md. The app keeps no errors or action history, and the player's session lives in `MediaPlayer.tsx` local state. The server logs only to stdout through `tracing_subscriber::fmt` (`init_logging` in `src/lib.rs`), with tower-http's `TraceLayer` for requests. Emails are raw MIME built by `apps/site/functions/lib/mime.ts`.

## Decisions

**Report built in the app, at send time.** One `buildReport()` reads the stores (`servers`, `reachable`, `queue`, `casting`, `incoming`, `router.state`) and the buffers kept by `lib/diagnostics.ts`. Nothing leaves the device until Send. Alternative, a report built by the server: it can't see the app's state.

**Buffers in memory, fixed sizes.** Timeline 100, errors 30, console 50, requests 30. They reset on reload; the report is about the session in which the issue happened. Recording happens at a few central points: a capture-phase `click` listener (it also sees Enter on buttons and links, which browsers turn into clicks), the existing `router.subscribe`, `pageFetch` (every API client uses it), the `Toaster`, and MediaPlayer.

**Controls by accessible name.** The click recorder walks up to the nearest button, link, menu item, option, tab or switch and records its role and `aria-label`, or its text cut to 80 characters. It never reads `value`, so typed text can't leak.

**Player diagnostics as a store.** MediaPlayer writes engine, session, quality, error and hls.js errors into `playerDiagnostics` (`createStore`); `buildReport()` adds the element's live state (readyState, buffered, dropped frames) by reading the `<video>` it registers. Cleared on unmount.

**Server log buffer as a tracing layer.** A `Layer` with a WARN filter pushes `{time, level, target, message, fields, request_id}` into a `Mutex<VecDeque>` of 500, where `request_id` comes from the nearest span field. A process-wide `OnceLock` holds it, so `init_logging` (called before `AppState` exists) and the endpoint share it without plumbing. `init_logging` becomes a registry with the fmt layer and this one.

**Request ids.** tower-http `SetRequestIdLayer::x_request_id(MakeRequestUuid)` before `TraceLayer`, whose span gets the id as a field, and `PropagateRequestIdLayer` to return it. CORS exposes `x-request-id` (the app calls the server cross-origin in app mode).

**Diagnostics endpoint.** Signed-in users only (the extractor the other endpoints use). Logs only after `require_admin()`. Reuses the system stats and job list builders. FFmpeg's version comes from `ffmpeg -version`'s first line, run once and cached.

**Email attachment.** `buildMime` gets `attachments: {filename, contentType, content}[]`: with any, the body becomes `multipart/mixed` whose first part is today's text or alternative part. Filenames go through the header sanitizer. The report is re-serialized with `JSON.stringify(value, null, 2)`; it never reaches the HTML body, only the escaped summary does.

**Limit 256 KB.** Measured on the re-serialized JSON. Enough for the buffers above with stacks; well within Cloudflare's request and email limits.

## Risks / Trade-offs

- [Titles of what's playing are sent] → shown in "See what's sent" before sending; switchable off; stated in the privacy policy.
- [Console wrapper hides call sites in devtools] → it calls the original with the same arguments; call sites still show the wrapper's frame. Accepted.
- [Log lines may contain file paths or names] → admins only, and they are the server owner's own data sent by their choice.
- [Report grows past 256 KB with long stacks] → stacks and messages cut to 2,000 characters each.
