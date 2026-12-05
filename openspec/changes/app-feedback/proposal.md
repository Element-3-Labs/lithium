# Proposal

## Why

Lithium is in beta: the team needs feature requests and issue reports, and most of them come up while someone is using the app, not browsing the website. Today only lithium.stream has "Request a feature" and "Declare an issue", so people have to leave the app, find the site and say again where they were and on which version.

## What Changes

- The app (every web-based app: browser, desktop, Android/Fire TV, Samsung, LG, Xbox) gets "Request a feature" and "Declare an issue" in the profile menu and the command palette. Each opens a dialog with the same fields as the website's.
- An issue's platform and version are filled in for the person: the platform from the app around the page, the version from the build. Both can still be changed.
- lithium.stream gets a second endpoint, `POST /api/app-feedback`, for the app. It runs the same checks and sends the same email to the team as the website's endpoint, with the subject marked as coming from the app. It has no robot check (Turnstile can't run in the apps, see design), so it accepts at most 5 messages an hour from one IP address, and allows cross-origin requests.
- The platform list and the field limits move to `@lithium/core`, shared by the site and the app.

## Non-goals

- The Apple TV app (it doesn't run the web UI; typing on a TV remote is a poor fit for long text anyway).
- Storing feedback, a public board, or replies inside the app: messages stay email-only, as on the website.
- Attaching logs, screenshots or diagnostics.
- Sending through the person's Lithium server, or any account or key per server.
- Changing the website's dialog or its Turnstile-protected endpoint.

## PRD references

The PRD has no requirement for feedback. This supports the beta stage (the Beta badge) and the website's "Feedback by email" requirement (`marketing-website` change), which it extends to the app.

## Capabilities

### New Capabilities
- `feedback`: sending a feature request or an issue report from the app to the team, and the website endpoint that receives it.

### Modified Capabilities

## Impact

- `apps/site/functions/api/app-feedback.ts` (new endpoint), `apps/site/functions/lib/feedback.ts` (constants moved, app source in the email), a per-IP hourly limit using the Cache API.
- `packages/core/src/feedback.ts` (new): platforms and limits, used by `apps/site` (new workspace dependency) and `apps/web`.
- `apps/web`: a feedback dialog, a textarea UI component, entries in `AppNav`'s profile menu and the command palette, `__APP_VERSION__` defined by Vite from the root `Cargo.toml`.
- Network: the app makes a request to lithium.stream only when the person sends a message. The desktop CSP already allows `https:`.
- Privacy policy: mention that messages can also come from the app.
