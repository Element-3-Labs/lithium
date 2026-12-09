## Why

Sponsoring Lithium is only possible from the website's Donate page. People who use the app every day never see it.

## What Changes

- A "Sponsor Lithium" dialog in the app, with the website's choices: how often (one time or monthly), an amount (5, 10, 25, 50 or another whole number of US dollars, from 1), then "Continue on GitHub Sponsors". That opens GitHub Sponsors' checkout in the browser (the desktop app hands it to the default browser).
- It opens from the profile menu, from the phone's You page, and from a button on the About page.
- TVs don't offer it (TV mode, TV app shells, TV browsers): paying there means a phone or a computer anyway.
- The profile menu's order becomes: About; Request a feature, Declare an issue, Sponsor Lithium; the servers you manage; Settings, Customize the sidebar, Offline, Your other apps; Switch profile last.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `web-ui`: the sponsor dialog and the profile menu's order.

## Impact

- `apps/web/src/lib/sponsor.ts` (checkout address, TV check), `components/SponsorDialog.tsx`, `AppNav.tsx`, `pages/you.tsx`, `pages/about.tsx`, `layouts/Default.tsx`.
- Tests: `apps/web/tests/sponsor.test.ts`, e2e `apps/web/tests/e2e/sponsor.mjs`.
