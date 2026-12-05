# Proposal

## Why

Issue reports from the app (`app-feedback`) carry only what the person typed, plus platform and version. Whoever fixes the issue (a person or an agent) then has to ask what was playing, on which page, with which server version, and what failed. Lithium is in beta: reports should arrive with everything needed to reproduce and fix them.

## What Changes

- "Declare an issue" in the app attaches a diagnostic report, on by default, with "See what's sent" showing it before sending, and a switch to leave it out.
- The report holds the app's state (version, device, platform, page, settings that matter), what's playing and how (engine, direct play or conversion and why, tracks, player errors), casting, the device's decoding capabilities, a timeline of the last actions (pages, activated controls, player events, toasts), recent errors (uncaught, console, failed or slow API calls), and each server's diagnostics.
- The server gets `GET /api/v1/diagnostics` (version, OS, FFmpeg, storage, remote access, stats, jobs; for owners and admins, its last warning and error log lines), an in-memory buffer of recent warnings and errors, and an `x-request-id` on every response, recorded in its logs, so a failed call in the report points to the server's log lines.
- lithium.stream accepts the report on `/api/app-feedback` (up to 256 KB) and attaches it to the email as `diagnostics.json`, with a short summary in the body.
- The privacy policy says what the report contains and that it can be switched off.

## Non-goals

- Screenshots or screen recordings.
- Diagnostics on feature requests, on the website form, or on the Apple TV app.
- Sending anything without the person pressing Send; storing reports anywhere but the team's mailbox.
- Server logs below warning level, or log files on disk.

## PRD references

No PRD requirement covers feedback or diagnostics; this extends `app-feedback`.

## Capabilities

### New Capabilities
- `issue-diagnostics`: the diagnostic report attached to issue reports from the app, its consent and redaction, the server's diagnostics endpoint, log buffer and request ids.

### Modified Capabilities

## Impact

- Server: `src/logbuffer.rs`, `src/api/diagnostics.rs`, `init_logging` and `build_router` in `src/lib.rs`, tower-http `request-id` feature, `tests/it/diagnostics.rs`, regenerated `packages/api-client`.
- App: `src/lib/diagnostics.ts`, hooks in `main.tsx`, `router.tsx`, `lib/servers.ts` (`pageFetch`), `MediaPlayer.tsx`, `components/ui/sonner.tsx`, `FeedbackDialog.tsx`.
- Site: `functions/lib/feedback.ts`, `functions/lib/mime.ts`, `functions/lib/emailHtml.ts`, privacy policy.
