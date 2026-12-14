## Why
Issues posted on GitHub are worked on by an AI agent, which needs the full diagnostic report. The repository is public, so the report can't go in the issue. People declaring an issue should also see, plainly, that nothing private is published.

## What Changes
- A posted issue report's diagnostic report is stored privately on lithium.stream (Cloudflare KV, 90 days); the issue gives only its reference.
- `GET /api/reports/{ref}` returns it to the holder of the team's secret (`Authorization: Bearer`), and says nothing to anyone else.
- "Declare an issue" (web app, Apple TV, website) shows a notice: no private data is published online; the email and the diagnostics are stored securely and only the team can read them.
- The privacy policy and AGENTS.md (how the agent reads a report) say so.

## Impact
- `apps/site/functions/lib/feedback.ts` (`keepReport`), `functions/api/reports/[id].ts`, `lib/env.ts`, tests, the website dialog, privacy policy.
- `apps/web/src/components/FeedbackDialog.tsx`, `apps/appletv/src/components/FeedbackDialog.tsx`.
- Owner: a KV namespace bound as `REPORTS` and the `REPORTS_TOKEN` secret on the Pages project; the agent's environment gets `LITHIUM_REPORTS_TOKEN`.
