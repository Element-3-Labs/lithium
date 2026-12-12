# Design

## Context

- `ServerLayout.tsx` already narrows a server's administration on phones: `usePhone()` (window narrower than 48rem, not TV) switches to the `PHONE` set, and `onPhone(rest)` decides whether a page shows or the "made for a bigger screen" notice replaces it. The rule follows the window width only, so an iPad, an Android tablet and every TV app get the full administration.
- `shell()` in `lib/connection.ts` says which app runs the page: `desktop` (Tauri), `ios`, `android`, `tizen`, `webos`, `xbox`, or `null` in a plain browser.
- Links into server settings also come from `SetupBanner.tsx` (server steps), `ServerWarnings.tsx` (Home warnings), `overview/ServerHealth.tsx` and `ServerAbout.tsx` (Overview), `CommandPalette.tsx` (via `SECTIONS`) and `LibraryDialog.tsx` (a link to Download settings).

## Goals / Non-Goals

**Goals:**
- One rule, in one place, deciding which server pages an app offers; every entry point asks it.
- Phones keep their current set; the desktop app and browsers keep everything.

**Non-Goals:**
- Server-side checks (the API still serves admins from any app).
- Hiding Discover, Requests, Calendar or the request and stream actions.

## Decisions

1. **What decides: the app, not the width.** `lib/connection.ts` gains `serverSettingsHere()`: true without a shell (a browser) or in the desktop app, false in every other shell. Width keeps deciding only the phone layout, as today. Alternative considered: a build flag for store builds only. Rejected: the user wants the same rule in every non-desktop app, store or not, and Android/Tizen/webOS/Xbox share the same web build.
2. **One allow-list function.** `ServerLayout.tsx` exports `offered(rest, { phone, settings })`: on a phone, `onPhone(rest)` as today; with `settings` false, the Overview (any tab), `/downloads`, `/wanted`, `/jobs` and `/requests` (and their sub-paths); otherwise everything. The layout uses it for the notice, and builds its section row from the same list (`MAIN` minus Libraries, plus Requests, no Settings link). Entry points call `offered(path, …)` through a small hook (`useServerPageOffered()`) and drop the link (or the step) when it returns false.
3. **The notice.** Same component as the phone's, reworded for both cases: "Open Lithium's desktop app or a web browser to change the server's settings, libraries and users." The link back goes to the Overview.
4. **Setup checklist.** Server steps (library, posters and info, outside access, downloads, Plex) are left out in those apps rather than shown without a link: a step the app can't take is noise. Personal steps stay.
5. **Server warnings on Home.** The warning text stays; only its link is dropped, since the warning itself (e.g. backups on the same disk) is still worth knowing.

## Risks / Trade-offs

- An owner who only has a tablet or a TV can no longer set up or change the server from it. Accepted: the server runs on a computer, whose desktop app or browser opens these pages, and a browser on the tablet still works.
- The Android shell from before `window.lithiumShell` reported phones and tablets as TVs (`tv: true`); either way it is a non-desktop shell, so the rule holds.
- `shell()` trusts `window.lithiumShell`, set by the shells. A browser user could set it by hand and hide settings from themselves: harmless.
