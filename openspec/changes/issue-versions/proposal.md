## Why
Issue reports posted on GitHub are worked on by an AI agent, which needs to know which app and server versions the problem happened on. The diagnostic report holds them, but none of it reached the public issue. The Apple TV couldn't post issues at all.

## What Changes
- A posted issue report with a diagnostic report gets a **Versions** line: the app version and platform, and the server version. Nothing else from the report (page, what played, errors, addresses) goes public.
- The web dialog's note and the privacy policy say so.
- The Apple TV's feedback dialog gets "Post it on GitHub", on by default, with the same note.

## Impact
- `apps/site/functions/lib/feedback.ts` (`diagnosticsVersions`, `feedbackIssue`), its tests, `src/content/legal/privacy.md`.
- `apps/web/src/components/FeedbackDialog.tsx` (note), `apps/appletv/src/components/FeedbackDialog.tsx` (switch).
- Live once lithium.stream is deployed.
