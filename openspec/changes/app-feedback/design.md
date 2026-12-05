# Design

## Context

The website's feedback (`marketing-website` change) is a native `<dialog>` in `apps/site/src/components/FeedbackDialog.astro` posting to `apps/site/functions/api/feedback.ts`, a Cloudflare Pages Function. It validates with `checkFeedback` (`functions/lib/feedback.ts`), checks Cloudflare Turnstile, then sends the email through the `lithium-mailer` Worker (service binding `MAILER`). Nothing is stored.

The app is the web UI (`apps/web`) in several shells, each with a different origin: `tauri://localhost` (desktop), `http://localhost` (Capacitor), `file://` (Tizen, webOS), `https://lithium.app` (Xbox), and the server's own address in a browser. The web UI has no notion of its own version today.

## Goals / Non-Goals

**Goals:** reuse the website's validation and email unchanged; no new Cloudflare product or binding; one dialog for every web-based shell.

**Non-Goals:** a stronger anti-abuse system than a per-IP hourly cap (see Risks).

## Decisions

**1. A second endpoint without Turnstile (owner's decision).** A Turnstile widget only works on hostnames registered for its site key, and the app's origins (`file://`, LAN IPs, custom schemes) can't be registered. Alternatives: opening the website's dialog in the system browser (poor on TVs, which often have no usable browser), or relaying through the person's Lithium server with a per-server key (key issuance, a new server endpoint, and still a limit). `/api/app-feedback` shares a helper with `/api/feedback` for the part after the robot check (build the email, call `MAILER`, map failures to the same 502), so the two endpoints differ only in the check that guards them.

**2. Hourly limit with the Cache API, in the Pages Function.** Cloudflare's rate-limiting binding only counts over 10 or 60 seconds, so it can't express "5 an hour", and Pages Functions can't bind it anyway. A WAF rule on the free plan has the same short periods. The function instead keeps a counter in `caches.default` (the supporters board already uses it): key `/_limit/app-feedback/<SHA-256 of IP and a fixed salt>`, value the count and the window's start, `cache-control: max-age` set to the seconds left in the hour. The IP itself is never stored or logged.
`shortcut: the cache is per data centre and read-then-write, so a burst can slip a few extra messages through; move the counter to a Durable Object if the endpoint is abused.`

**3. CORS: any origin.** `Access-Control-Allow-Origin: *`, with `OPTIONS` answering `Allow-Methods: POST` and `Allow-Headers: content-type`. The endpoint uses no cookie or credential, so `*` exposes nothing, and listing the shells' origins (including `null` for `file://`) would break with every new shell.

**4. Email marked as coming from the app.** `feedbackEmail` takes a `source: 'website' | 'app'`. For `app`, the subject gets an `[App] ` prefix and the body a "Sent from the app" line, so the team can filter. The HTML email gets the same line.

**5. Shared constants in `@lithium/core`.** `PLATFORMS`, `TITLE_MAX`, `TEXT_MAX` and `VERSION_MAX` move to `packages/core/src/feedback.ts`. `apps/site` adds the `@lithium/core` workspace dependency and imports that file directly (not the package index, which pulls in the API client), and `functions/lib/feedback.ts` re-exports them so the dialog and tests keep their imports. A copy in each app would drift: the server rejects any platform not in its list.

**6. Platform from the shell.** A small function in `apps/web` maps `shell()` to a `PLATFORMS` entry: no shell → "Web browser"; `desktop` → "macOS", "Windows" or "Linux" from `navigator.userAgent`; `android` → "Fire TV" when the user agent has Amazon's `AFT` model prefix, else "Android TV / Google TV"; `tizen` → "Samsung TV"; `webos` → "LG TV"; `xbox` → "Xbox". It is unit-tested.

**7. Version at build time.** `vite.config.ts` reads `version` from the root `Cargo.toml` (one of the three files a release bumps, `docs/RELEASING.md`) and defines `__APP_VERSION__`. A bundled app reports its own build; a browser reports the build its server serves, which is the server's version.

**8. Dialog with the app's own parts.** `components/FeedbackDialog.tsx` uses the shadcn `Dialog`, `Input`, `Label`, `Select`, `Button`, and a new `ui/textarea.tsx` (the shadcn textarea, matching `Input`). One instance is mounted in the default layout and opened through a small store (`kind: 'feature' | 'issue' | null`), so the menu and the command palette open the same dialog. Radix gives focus trapping, Escape and focus return; the first field gets `data-arrival`. The endpoint's URL is `https://lithium.stream/api/app-feedback`, overridable with `VITE_FEEDBACK_URL` for local testing against `wrangler pages dev`.

**9. Where the entries go.** The profile menu in `AppNav` (next to Settings) and two command-palette actions. These reach every page, on TVs too, without a new sidebar entry.

## Risks / Trade-offs

- [Spam without a robot check] → 5 an hour per IP, server-side validation, and the recipient is fixed (no relay to third parties). Reply-To is the sender's address, as on the website.
- [Shared IP (a household, an office, carrier NAT) hits the limit sooner] → acceptable for feedback; the error says to try later.
- [Requests to lithium.stream from a self-hosted app] → only when the person presses Send; the privacy policy says so.
- [Old apps after a platform list change] → the endpoint rejects an unknown platform with "Choose where it happened."; the person can pick another entry.

## Migration Plan

Deploy the site first (the endpoint must exist before apps that call it ship). Both go out together with a push to `env/production`: the site is deployed after the apps are built and the release published, and installed apps only get the dialog with the next release. Rollback: remove the menu entries; the endpoint can stay.
