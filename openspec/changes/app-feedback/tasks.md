# Tasks

## 1. Shared constants

- [x] 1.1 Move `PLATFORMS`, `TITLE_MAX`, `TEXT_MAX`, `VERSION_MAX` to `packages/core/src/feedback.ts`; add `@lithium/core` as a workspace dependency of `apps/site`, import the file directly in `functions/lib/feedback.ts` and re-export it. Verify: `pnpm --filter site exec vitest run tests/feedback.test.ts` passes, `pnpm --filter site build` succeeds, `pnpm typecheck` passes.

## 2. App endpoint on lithium.stream

- [x] 2.1 Give `feedbackEmail` a `source: 'website' | 'app'` (subject prefix `[App] `, a "Sent from the app" line in the text and HTML bodies) and move the "send through MAILER, 502 on failure" part of `functions/api/feedback.ts` into a shared helper used by it. Verify: new tests in `tests/feedback.test.ts` for the app subject and body; the existing website tests still pass.
- [x] 2.2 Add the hourly limit helper in `functions/lib/limit.ts` (Cache API counter keyed by a salted SHA-256 of the IP, 5 per hour, expiry = rest of the window, `shortcut:` comment from design). Verify: unit tests with a fake cache cover the 1st and 5th message accepted, the 6th refused, a new window accepted again, and that the stored key contains no IP.
- [x] 2.3 Add `functions/api/app-feedback.ts`: `onRequestOptions` (CORS preflight) and `onRequestPost` (CORS headers on every answer, `checkFeedback`, the limit → 429 "You sent several messages in a short time. Please try again later.", then the shared send with `source: 'app'`). Verify: tests for 200, 400 with the field error, 429, 502 when MAILER fails, and the preflight headers; a manual `curl` against `wrangler pages dev`.
- [x] 2.4 Privacy policy (`apps/site/src/content/legal/privacy.md`): messages can also come from the app, which contacts lithium.stream only when you press Send; the robot check applies to the website form only. Verify: `pnpm --filter site build` and the page reads correctly.

## 3. The dialog in the app

- [x] 3.1 Define `__APP_VERSION__` in `apps/web/vite.config.ts` from the root `Cargo.toml` version (with its type declaration), and add `feedbackPlatform()` in `apps/web/src/lib/feedback.ts` mapping `shell()` and the user agent to a `PLATFORMS` entry. Verify: `vitest` tests for each shell, including Fire TV (`AFT`) and the three desktop systems.
- [x] 3.2 Add `components/FeedbackDialog.tsx` (textareas styled inline, like the app's other dialogs, instead of a new `ui/textarea.tsx`) with its open store: both kinds' fields, platform and version prefilled, `data-arrival` on the first field, errors kept in the dialog with the text, a thank-you state, `VITE_FEEDBACK_URL` override. Mount it in `layouts/Default.tsx`. Verify: `vitest` tests for the prefilled values and for 400/429/500/offline answers with a mocked `fetch` (the project has no component-testing library; the dialog itself is checked in the browser in 3.3).
- [x] 3.3 Add "Request a feature" and "Declare an issue" to the profile menu in `components/AppNav.tsx` and as command-palette actions (`lib/commandPalette.ts`). Verify: both open the dialog from the menu and from the palette, by keyboard alone; focus returns to the opener on close; run `/impeccable audit` on the dialog and fix what it finds.

## 4. Integration

- [x] 4.1 Locally: the endpoint under `wrangler pages dev` (preflight, 400, the 6th message refused), the app against a throwaway server with `tests/e2e/feedback.mjs` in Chrome and WebKit (lithium.stream intercepted), `pnpm typecheck && pnpm test`. Dev servers stopped.
- [ ] 4.2 After the next deploy to `env/production`: send a feature request and an issue from an installed app and confirm both emails reach devops@lithium.stream with `[App]` subjects.
