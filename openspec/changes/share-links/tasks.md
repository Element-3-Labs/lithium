# Tasks

## 1. Shared logic
- [x] 1.1 `packages/core/src/mediaLinks.ts`: `publicAddress`, `shareLink`, `appLink`, `parseShareLink`, `pathServer`; tests in `packages/core/tests/mediaLinks.test.ts`.

## 2. Apps
- [x] 2.1 Web: `components/ShareLinkDialog.tsx` (Copy link, or Share link… and a QR code on TVs), in `itemActions`, the title page's menu, people, playlists and collections. `components/QrCode.tsx` is shared with the notifications settings.
- [x] 2.2 Web: `lib/openLink.ts` (with a test), in `main.tsx`; `pages/connect.tsx` passes `next` to sign-in.
- [x] 2.3 Apple TV: `components/ShareLink.tsx` (QR code), in `ItemMenu`, the title, person, playlist and collection screens.
- [x] 2.4 Desktop: `src/links.rs` with `tauri-plugin-deep-link` and `tauri-plugin-single-instance`; the `lithium` scheme in `tauri.conf.json`.
- [x] 2.5 iOS: `applinks:lithium.stream`, `@capacitor/app`. Android: the `lithium://open` intent filter, `@capacitor/app`.

## 3. Website
- [x] 3.1 `src/pages/open.astro`, `public/.well-known/apple-app-site-association`, `public/_headers`, `Base.astro`'s `private` option, kept out of the sitemap.
- [x] 3.2 `src/data/catalog.ts` ("Links to any page"), `content/features/sharing.yaml`, `content/docs/away-from-home.md`.

## 4. e2e
- [x] 4.1 `apps/web/tests/e2e/share-links.mjs`: Copy link on a film, an album, an artist, a person and the clipboard contents; none at a home address; Share link… and its QR code in TV mode; the site's `/open` page lands on the film's page; a non-Lithium link doesn't redirect.

## 5. By hand, after a release
- [ ] 5.1 A link opens the iPhone app and the Android app, and the desktop app on a Mac.
