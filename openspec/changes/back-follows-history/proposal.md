## Why
Back climbed the content structure (an album to its artist, then its library, then Home), whatever page the person came from. In use it is hard to predict: from an album opened from Search, Back showed an artist the person never visited. Back should retrace the pages the person actually visited, as a browser does.

## What Changes
- Back (the Back button, Escape, Backspace outside fields, ⌘[ / Alt+←, the mouse's back button, a trackpad swipe, a remote's Back) goes to the page visited before. With no page before it in this session (the app opened straight onto a page), it goes to Home. On Home it does nothing; on a TV it brings Home back to its top.
- A TV app's Back never leaves the app from Home. Holding Back (0.8 s) quits the app at once: Android TV, Samsung (Tizen), LG (webOS) and Xbox; Apple TV already leaves on a held Menu (tvOS).
- An Android phone's Back on Home puts the app in the background, as Android apps do.
- Removed: `pageParent` and `titleParent` (`@lithium/core`), each page saying where it goes up to, and the page stack's "up" step. The media menu's "Go to artist / show / library" stays.
- Supersedes the "Back goes to the page above" requirements of `back-goes-up`.

## Impact
- Web: `lib/back.ts` (was `lib/parentPage.ts`), `main.tsx` (`window.lithiumBack` for the native apps), `BackButton`, `useTrackpadBack`, `PageStack`, `lib/pageStack.ts`, `layouts/Default.tsx`, the title and collection pages.
- Apple TV: `lib/back.ts`, `_layout.tsx` (Menu), `components/Page.tsx`, the title and collection screens.
- Shells: `apps/tizen/shell.js`, `apps/webos/shell.js`, `apps/xbox/Lithium/shell.js` and `MainPage.xaml.cs`, Android `MainActivity.java`.
- e2e: `back-goes-up.mjs` becomes `back-history.mjs`.
