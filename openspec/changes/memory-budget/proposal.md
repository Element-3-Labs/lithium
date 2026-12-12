# Proposal

## Why

An iPhone XR running the TestFlight app was killed by iOS (JetsamEvent): its web view's page process had reached 1.5 GB. Measured in WebKit at iPhone size, the app holds no JavaScript or DOM leak: its memory follows the artwork it has shown. Every poster scrolled past stays on the page, decoded (about 1.4 MB each on a phone), and pages kept in the phone's page stack keep theirs. Scrolling 60 screens of a 2,000-film library held 393 to 515 pictures (about 200 MB decoded), and the page process reached 300 to 470 MB; a whole large library goes past what a 3 GB phone or a TV allows. This affects every version of the web UI: browsers, desktop, Android and Android TV, TVs, and iPhone and iPad.

## What Changes

- Server artwork (`ServerImg`) lets go of its picture when it is far from the screen, about two screens away, keeping its box so nothing moves. It shows it again as it comes near, from the browser's cache. This covers grids, rows, pages kept in the phone's stack (hidden, so far from the screen), and every other image.
- A memory e2e script walks a library of about 80 films with their own posters in Chrome, scrolls to its end and checks that the pictures on the page stay bounded, then checks that the first posters come back when scrolled back up.
- The measurements, and what was ruled out (JavaScript leaks, blur filters, view transitions, image blobs), are recorded in `design.md`.

## Capabilities

### New Capabilities

### Modified Capabilities
- `web-ui`: artwork far from the screen holds no picture, so a long session in a large library stays within a phone's or a TV's memory.

## Impact

- `apps/web/src/lib/image.tsx` (`ServerImg`), and its unit test.
- New e2e script `apps/web/tests/e2e/memory.mjs`, with its server setup in `tests/e2e/run.mjs`.
- No server or API change.
