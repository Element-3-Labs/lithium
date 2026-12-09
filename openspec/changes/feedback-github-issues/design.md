# Design

## Context

Both forms post to Cloudflare Pages Functions on lithium.stream. `/api/feedback` (the website, Turnstile-checked) and `/api/app-feedback` (the apps, 5 an hour per IP, any origin) both run `checkFeedback` and then `sendFeedback` in `apps/site/functions/lib/feedback.ts`. `sendFeedback` emails through the `MAILER` service binding and answers `{ ok: true }` or 502. The apps send through `sendFeedback` in `@lithium/core`, which resolves to an error message or `null`. The site already calls GitHub's API once, for the supporters board (`GITHUB_SPONSORS_TOKEN`).

## Goals / Non-Goals

**Goals:** one place, after the checks, decides whether to post. GitHub failing never loses a message. Nothing private reaches GitHub.

**Non-Goals:** a GitHub App, webhooks, or syncing issue state back into Lithium.

## Decisions

**1. A fine-grained personal access token, not a GitHub App.** `GITHUB_ISSUES_TOKEN` is a Pages secret: a fine-grained token on the Element-3-Labs organization, for the `lithium` repository only, with Issues: read and write. Issues are then opened under the token owner's account, and the body says who sent them ("Sent through the app"). A GitHub App would open them as a bot and avoid tying them to a person, but it needs an app registration, a private key and a JWT exchange on every call, which is too much for one endpoint. Without the secret, nothing is posted (local `wrangler pages dev` and previews behave as today).
`shortcut: issues are opened by the token owner's account; switch to a GitHub App if that account changes or the bot identity matters.`

**2. Post first, then email.** `sendFeedback(env, f, source, headers)` becomes: if `f.github` and the token is set, `POST https://api.github.com/repos/Element-3-Labs/lithium/issues` with a 10-second `AbortSignal.timeout`. Then the email, whose text and HTML gain a line: the issue link, "kept private by the sender", or "the GitHub issue could not be opened" (with the status, logged). The answer is `{ ok: true, issue?: { number, url } }` when either the issue or the email succeeded, and 502 only when both failed (or the email failed for a private message). Emailing first would need the issue number before it exists; posting first only costs GitHub's latency, at most 10 s.

**3. The `github` field is opt-in at the API.** `checkFeedback` reads `github: true` (anything else is false) into the checked `Feedback`. The forms send `true` when the box is ticked. Installed apps don't send it, so they keep emailing only, with no version check.

**4. What the issue holds.** It is built by a pure, tested `feedbackIssue(f, source)`:
- Feature request: title = title. Body = description, then `---` and "Sent through the website/app".
- Issue report: title = first line of what happened, cut to `TITLE_MAX`. Body = "What happened", "Steps to reproduce" (when given), "Where: <platform> · version <version>", then the same footer.
- Labels: `feature request` or `bug`, plus `from website` or `from app`. GitHub creates a missing label on first use; the four are also created by hand once, with colours, when the token is set up.
- `@` followed by a name character gets a zero-width space after the `@`, so GitHub links no account and notifies nobody. `#123` is left alone: linking to other issues is useful and pings no one.
- No email address, no diagnostics, no request ID. The email keeps all of them.

**5. Return value in `@lithium/core`.** `sendFeedback` resolves to `{ error: string }` or `{ issue?: { number: number; url: string } }` instead of `string | null`. The two callers (web, Apple TV) are updated. Apple TV keeps its current thank-you text and sends no `github` field (non-goal). A new function alongside the old one would keep two senders in step for one field.

**6. The box in both forms.** The website: a native checkbox in `FeedbackDialog.astro`, ticked, above the Send row. The app: a `Switch` with a `Label`, like the "Include diagnostics" switch next to it (the app has no checkbox component). The text under it says what becomes public (what you wrote; for an app issue, the device and version too) and that the email (and the diagnostics) never do; unticked, "Only the team will see it." The thank-you state, when there is an issue: "Follow it on GitHub: #42", a link with `target="_blank" rel="noopener"` (as the app's other outside links), and the address in small text below it for TVs. The box's state is reset each time the dialog opens.

## Risks / Trade-offs

- [Spam on a public repo, especially through the app endpoint, which has no robot check] → the existing limits (Turnstile, 5 an hour per IP). Issues are easy to close, lock or delete, and repository settings can limit interactions. If it becomes a problem, post only website messages, or only after a click in the email (the third option the owner turned down for now).
- [Personal details typed into the text itself] → the form says the text is public, and the box can be unticked. The team can edit or delete an issue.
- [The token leaks] → it can only write issues on one repository; revoke and replace it.
- [GitHub slow] → the 10-second limit, then the email alone.

## Migration Plan

1. Create the fine-grained token and the four labels; add `GITHUB_ISSUES_TOKEN` to the Pages project (production only).
2. Deploy the site functions, then the forms (the site and the web UI ship together on the next release; until an app updates, it keeps emailing only).
3. Rollback: delete the secret; every message is then emailed only, and the forms show no link.
