## Why

People want to send someone a film, show, artist, album, person, playlist or collection. There is no link to give: no page has "Copy link", and no app opens a link from elsewhere.

## What Changes

- A link to a page: `https://lithium.stream/open#<the page's address on its server>`. Everything after `#` stays in the browser, so lithium.stream never sees the server or the page.
- "Copy link" in the menus of titles (every kind), people, playlists and collections. It shows only when the server's address can be reached from outside the home (not a local name or a private IP). On TVs (web UI in TV mode, Apple TV), "Share link…" shows the link as a QR code.
- `lithium.stream/open`: opens the Lithium app where it's installed, else sends the browser on to the server. It loads no analytics and redirects only to Lithium page paths.
- The apps open these links:
  - the iOS app through universal links (`applinks:lithium.stream`);
  - Android through `lithium://open?to=…`, handed over by an `intent:` link with the page as the browser fallback;
  - the desktop app through its `lithium://` scheme.
  - In each, a server this device is signed in to opens the page; another server opens Connect, then sign-in, then the page.

## Capabilities

### New Capabilities

### Modified Capabilities
- `client-app`: share links to pages, and opening them.

## Impact

- `packages/core/src/mediaLinks.ts` (shared by web and Apple TV).
- Web: `components/ShareLinkDialog.tsx`, `components/QrCode.tsx`, `lib/openLink.ts`, menus, `pages/connect.tsx` (`next`).
- Apple TV: `components/ShareLink.tsx` and menus.
- Desktop: `tauri-plugin-deep-link` and `tauri-plugin-single-instance`.
- iOS: the associated-domains entitlement and `@capacitor/app`.
- Android: an intent filter for `lithium://open` and `@capacitor/app`.
- Site: `src/pages/open.astro`, `.well-known/apple-app-site-association`, `_headers`, and `Base.astro`'s `private` option.
- Android App Links (verified https links) are left out: release APKs are signed with CI's debug key, which changes, so `assetlinks.json` couldn't name it.
