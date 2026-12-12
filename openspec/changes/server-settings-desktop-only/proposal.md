# Proposal

## Why

Lithium now ships phone, tablet and TV apps (iOS/iPadOS, Android, Tizen, webOS, Xbox) next to the desktop app. A server's settings (libraries and their folders, indexers, release rules, users, network shares, backups, email…) are made for the machine that runs the server and a big screen with a keyboard. In the other apps they are clutter, and an iPad or Android tablet shows them all today: the phone-only limit (Status, Requests, Downloads) depends on the window's width, not on the app. The App Store builds should show what belongs on those devices, without removing any feature: Discover, Requests, Calendar and the request and stream actions stay everywhere.

PRD: W1, W2, W3, W5, W8, W9 (administration surfaces whose home becomes the desktop app and the browser); W6 (activity and downloads, which stay in every app).

## What Changes

- In every app other than the desktop app (iOS/iPadOS, Android phone/tablet/TV, Tizen, webOS, Xbox), at any screen size, a server's administration offers only what is followed from a couch or a pocket: the Overview (all its tabs), Downloads, Wanted, Jobs and Requests.
- Its settings (the Settings groups: Posters and info, Matches, AI matches, Indexers, Release rules, Download settings, Subtitles, Users, Name and access, Network shares, Connections, Notifications, Backups, AI models) and Libraries are not linked there. Opened anyway (an old link, a shared address), such a page shows the existing "made for a bigger screen" notice, reworded to send the person to the desktop app or a browser.
- Links elsewhere in those apps that lead into these pages do not show: the setup checklist's server steps, the server warnings on Home, the overview's links into settings, the command palette's settings sections.
- Phones keep their current, narrower set (Status, Requests, Downloads).
- The desktop app and a plain browser are unchanged: everything stays.
- The Apple TV app has no server settings: unchanged.

## Non-goals

- Hiding torrent features (Discover, Requests, Calendar, request and stream actions) in any app or store build.
- Moving or redesigning the settings pages themselves.
- Server-side enforcement: the API keeps answering admins from any app; this is about what each app shows.
- Personal settings (account, playback, profiles, devices, languages, notifications, agents, music apps): they stay in every app.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `web-ui`: adds a requirement on where a server's settings are offered (desktop app and browser only).

## Impact

- `apps/web/src/components/ServerLayout.tsx` (which sections and pages an app offers), `apps/web/src/lib/connection.ts` (whether the app is a desktop app or a browser), and the entry points that link into server settings: `SetupBanner.tsx`, `ServerWarnings.tsx`, `components/overview/ServerHealth.tsx`, `ServerAbout.tsx`, `CommandPalette.tsx`, `LibraryDialog.tsx`.
- e2e: `apps/web/tests/e2e/appmode.mjs` gains the checks (an app shell on a tablet-sized and a TV-sized window).
- No server, API, Android, iOS or Apple TV native code changes.
