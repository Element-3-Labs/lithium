## Why

People who like Lithium have no easy way to tell others about it: neither the app nor the website offers to share it.

## What Changes

- A "Share Lithium" dialog: the address with "Copy link", "Share…" (the device's own share sheet, where the browser has one), and links to share on X, Facebook, LinkedIn, Reddit, Bluesky, WhatsApp, Telegram and by email. Each link opens that network's own share page, prefilled; no script or tracker of theirs is loaded.
- **App:** shares `https://lithium.stream/` with a one-line pitch. It opens from the profile menu (after Sponsor Lithium), the phone's You page and a button on the About page. Not on TVs, like Sponsor.
- **Website:** shares the page it's opened on (without query or hash), with that page's title (the pitch on the home page). It opens from a header icon button, the phone menu and the footer. The choice is counted (`share`, with consent, like other site events).
- **Website header:** Download becomes the header's primary button and Donate a heart icon; the version pill drops "-beta"; the header's icon buttons (search, feedback, share, donate) name themselves in a tooltip on hover and keyboard focus. The phone menu scrolls when taller than the screen.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `web-ui`: the share dialog and its entries.
- `website`: the share dialog, its entries, and the header's Download button and tooltips.

## Impact

- `packages/core/src/share.ts` (networks' share links, the pitch), unit test `packages/core/tests/share.test.ts`.
- App: `lib/shareLithium.ts`, `components/ShareDialog.tsx`, `AppNav.tsx`, `pages/you.tsx`, `pages/about.tsx`, `layouts/Default.tsx`.
- Site: `components/ShareDialog.astro`, `components/icons.ts`, `layouts/Base.astro`, `styles/site.css`.
- e2e: `apps/web/tests/e2e/share.mjs`, `apps/site/tests/e2e/share.mjs`; `apps/site/tests/e2e/changelog.mjs` (pill without -beta).
