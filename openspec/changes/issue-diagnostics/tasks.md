# Tasks

## 1. Server

- [x] 1.1 Log buffer layer (`src/logbuffer.rs`) installed in `init_logging`, and request ids on every response (tower-http `request-id`, id in the trace span, exposed by CORS). Verify: unit test of the buffer (WARN kept, INFO dropped, capped at 500, request id from the span); `cargo nextest run -E 'test(/logbuffer/)'`.
- [x] 1.2 `GET /api/v1/diagnostics` (`src/api/diagnostics.rs`), logs for admins only; regenerate `packages/api-client`. Verify: `tests/it/diagnostics.rs` (user without logs, admin with logs, a warning carries the response's `x-request-id`); full server checks pass.

## 2. Site

- [ ] 2.1 `checkFeedback` accepts `diagnostics` on app issues (256 KB cap), `buildMime` attachments, `diagnostics.json` attached and a summary in the text and HTML bodies. Verify: tests for the cap, website path ignoring it, MIME structure, summary.
- [ ] 2.2 Privacy policy: what the report contains, that it is shown and can be switched off. Verify: site build.

## 3. App

- [ ] 3.1 `lib/diagnostics.ts` (buffers, recorders, `redact`, `buildReport`), installed in `main.tsx`, fed by `router.tsx`, `pageFetch`, the Toaster and MediaPlayer (`playerDiagnostics`). Verify: `tests/diagnostics.test.ts` (limits, redaction, click recorder, report shape with no token).
- [ ] 3.2 FeedbackDialog: "Include diagnostics" switch, "See what's sent", server diagnostics fetched on open, `diagnostics` sent only when on. Verify: e2e `tests/e2e/feedback.mjs` extended (report present with timeline, server logs and a failed call's request id; absent when switched off), Chrome and WebKit; `/impeccable audit` on the dialog.

## 4. Integration

- [ ] 4.1 Before-commit checks (`cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo nextest run`, `pnpm typecheck && pnpm test`), servers stopped, scratch data deleted.
