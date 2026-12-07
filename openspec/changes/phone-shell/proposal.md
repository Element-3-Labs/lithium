## Why

The web UI is the base of every app but Apple TV, and phone apps will be thin shells around it. On a phone today the only navigation is a hamburger drawer, Search is two taps away, and the notch and home indicator are ignored.

## What Changes

- Below 768 px (never in TV mode), a bottom tab bar replaces the drawer: Home, Search, Music, Video and You. Tablets keep the top bar and drawer; desktops the sidebar.
- New pages: `/music` (music libraries and playlists), `/video` (movie, show and other video libraries, Discover, Calendar), `/you` (profile, settings, requests, offline, other apps, feedback, servers you manage).
- A page outside the tabs (a title, a person) stays under the tab it was opened from; tab pages show no Back.
- The player bars sit above the tab bar; the page leaves room for both, and for the status bar and home indicator (safe areas, `viewport-fit=cover`).
- Toasts show at the top centre on phones.
- A web app manifest and home-screen meta tags, so the web UI can be added to a phone's home screen and open full screen.

## Capabilities

### New Capabilities

### Modified Capabilities
- `web-ui`: phone navigation.

## Impact

`apps/web`: `layouts/Default.tsx`, `components/TabBar.tsx`, `components/hub/HubLibraries.tsx`, `pages/{music,video,you}.tsx`, `components/BackButton.tsx`, `components/AppNav.tsx` (shared profile check), `lib/phone.ts`, `lib/floatingUi.ts`, `components/CastBar.tsx`, `components/JobsPill.tsx`, `styles.css`, `index.html`, `public/manifest.json` and icons.
