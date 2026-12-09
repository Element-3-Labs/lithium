# Proposal

## Why

Feature requests and issue reports end up in the team's mailbox, where only the team sees them. People who send one can't follow it, and people with the same idea or problem can't find it and add to it. The repository (Element-3-Labs/lithium) is public, has issues turned on and none filed yet. Posting feedback there gives every message a link, a status and a place to discuss it, and lets a fix close it (`fixes #12`).

No PRD requirement covers feedback; this extends the `app-feedback` and `marketing-website` changes.

## What Changes

- Both feedback forms, the website's and the app's, get a "Post it on GitHub" box, ticked by default, with a line saying the title and text will be public on GitHub. Unticked, the message is only emailed, as today.
- When it's ticked, lithium.stream opens an issue on Element-3-Labs/lithium. The issue holds only what the person wrote and, for an issue report, the platform and version. It is labelled as a feature request or a bug, and as coming from the website or the app. It never holds the email address, the diagnostic report or anything else.
- The team still gets the email, now with a link to the issue, or a note that the person kept the message private.
- After sending, the form shows the issue's number and link ("Follow it on GitHub"), when there is one.
- If GitHub is unreachable or refuses, the message is still emailed and the person is told it reached the team; nothing is lost.
- The privacy policy says that a ticked message is published on GitHub, and what is and isn't in it.

## Capabilities

### New Capabilities
- `feedback`: the capability the in-flight `app-feedback` change introduces (it isn't archived yet, so `openspec/specs/` has no `feedback` spec). This change adds the GitHub issue to it, for both forms.

### Modified Capabilities
None in `openspec/specs/`.

## Non-goals

- Reading issues in the app, voting or commenting from Lithium: people follow the link to GitHub.
- Finding duplicates before posting.
- The team publishing a message by hand later (a "Publish as issue" link in the email).
- The Apple TV app's dialog: it keeps sending email only, as do app versions already installed (a message without the new field is not posted).
- Moving TODO.md to issues: a one-off task outside this change.

## Impact

- `apps/site/functions/lib/feedback.ts`: the issue's title, body and labels; posting it before the email.
- `apps/site/functions/api/feedback.ts`, `api/app-feedback.ts`: pass the person's choice and return the issue link.
- `apps/site/functions/lib/env.ts`: a new secret, `GITHUB_ISSUES_TOKEN` (a fine-grained token with Issues: read and write on Element-3-Labs/lithium only), set on the Cloudflare Pages project. Without it, nothing is posted and the forms behave as today.
- `apps/site/src/components/FeedbackDialog.astro`, `apps/web/src/components/FeedbackDialog.tsx`: the box and the issue link after sending.
- `packages/core/src/feedback.ts`: `sendFeedback` also returns the issue link; the Apple TV dialog adapts to the new return value without changing what it shows.
- `apps/site/src/content/legal/privacy.md`, `apps/site/src/content/features/apps.yaml`.
- Tests: `apps/site/tests/feedback.test.ts`, `app-feedback.test.ts`, `packages/core/tests/feedback.test.ts`, e2e `apps/web/tests/e2e/feedback.mjs` and `apps/site/tests/e2e/feedback.mjs`.
