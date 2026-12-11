# Tasks

## 1. lithium.stream opens the issue

- [x] 1.1 `checkFeedback` reads `github` (only `true` counts) into `Feedback`. Add `feedbackIssue(f, source)` in `functions/lib/feedback.ts` (title, body, labels, `@` defused with a zero-width space, no email, diagnostics or ref). Verify: tests in `apps/site/tests/feedback.test.ts` for both kinds and both sources, the title cut to `TITLE_MAX`, `@octocat` defused and `#12` kept, and that neither the email nor any diagnostics text appears.
- [x] 1.2 `sendFeedback` posts the issue first when `f.github` and `GITHUB_ISSUES_TOKEN` are set (10 s timeout, `User-Agent` and `X-GitHub-Api-Version` headers), adds the issue line to the email's text and HTML, and answers `{ ok: true, issue? }`, or 502 when nothing went out. Add `GITHUB_ISSUES_TOKEN` to `Env`. Verify: tests with a mocked `fetch` and `MAILER` for: posted and emailed; private (no GitHub call); no token; GitHub 503 or timeout → emailed with the "could not be opened" line, no issue; mailer down with the issue opened → 200 with the issue; both down → 502. Both endpoints pass the result through (`tests/app-feedback.test.ts` keeps CORS on the new answer).
- [x] 1.3 Privacy policy (`src/content/legal/privacy.md`): a ticked message is published as a GitHub issue (title, text and, for an issue report, platform and version; never the email or the diagnostic report), under GitHub's privacy statement; unticked, it's emailed as before. Mention it in `src/content/features/apps.yaml`. Verify: `pnpm --filter site build`, and the page reads correctly.

## 2. The forms

- [x] 2.1 `@lithium/core` `sendFeedback` resolves to `{ error }` or `{ issue? }`. Update the web and Apple TV callers (Apple TV shows what it shows today and sends no `github`). Verify: `packages/core/tests/feedback.test.ts` covers ok with and without an issue and the error cases; `pnpm typecheck` passes.
- [x] 2.2 Web app dialog: the ticked "Post it on GitHub" checkbox with its line, reset on each open, sent as `github`; the thank-you state shows "Follow it on GitHub: #N" (an outside link, opened through the desktop app's opener there) and the address below it. Verify: extend `apps/web/tests/e2e/feedback.mjs` (`cd apps/web && node tests/e2e/run.mjs feedback`): the box is ticked and toggles with Space; a ticked send carries `github: true` and, with a mocked answer holding issue 42, the thank-you state links to it; an unticked send carries `github: false` and shows no link.
- [x] 2.3 Website dialog (`FeedbackDialog.astro`): the same box and line, sent as `github`, and the link in `#feedback-done` when the answer has an issue (hidden otherwise, reset on each open). Verify: extend `apps/site/tests/e2e/feedback.mjs` with a routed `/api/feedback` answer holding an issue (link shown) and one without (no link); `pnpm --filter site build`.
- [x] 2.4 `/impeccable audit` on both dialogs (focus order, D-pad, contrast of the note), and fix what it finds. Verify: the e2e scripts above still pass.

## 3. Going live (owner)

- [ ] 3.1 Create the fine-grained token (Element-3-Labs, repository `lithium` only, Issues: read and write) and the labels `feature request`, `bug`, `from website`, `from app`; set `GITHUB_ISSUES_TOKEN` on the Pages project (production). Verify: after deploying, one feature request sent from lithium.stream opens an issue with the right labels and no email in it; close it.
- [x] 3.2 Before merging: `pnpm typecheck && pnpm test`, and the two e2e scripts pass.
