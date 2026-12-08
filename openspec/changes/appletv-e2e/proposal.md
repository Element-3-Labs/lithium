## Why

The Apple TV app had no end-to-end test, and using it with a remote showed it "not working properly". Driving it in the tvOS simulator found:
- the app opened straight into a full-screen keyboard;
- Up from most posters went nowhere;
- the movie page showed Play instead of Resume right after watching;
- home never refreshed Continue watching;
- text fields had a double frame.

## What Changes

- **Test:** a new e2e script, `apps/web/tests/e2e/appletv.mjs`, drives the simulator build through Appium (XCUITest driver) with remote presses. It covers:
  - connect and sign in;
  - home shelves;
  - play a movie, then Resume;
  - a show's seasons and episodes;
  - profiles;
  - a relaunch, and sign out;
  - a wrong password and an unreachable server.
  
  It runs on the fixture through `run.mjs`, which skips it without the build or Appium, or directly against a real server: it picks its titles from the server and puts the movie's progress back afterwards.
- **Fixes in the app:**
  - Connect and sign-in no longer open the keyboard by themselves; select does.
  - Every shelf, and home's header, takes the focus from any column (`TVFocusGuideView`).
  - The player saves its place as it is removed, and title pages and home wait for that save before reloading.
  - Home reloads each time it shows.
  - Text fields use tvOS's own field look.

## Capabilities

### Modified Capabilities
- `tv-apps`: the Apple TV app works with the remote alone and keeps its pages up to date after playback; an e2e script covers it.

## Impact

`apps/appletv/src/{app/connect.tsx,app/sign-in.tsx,app/index.tsx,app/item/[id].tsx,app/play/[file].tsx,components/Shelf.tsx,components/ui.tsx,lib/saving.ts}`, `apps/web/tests/e2e/{appletv.mjs,run.mjs}`, `apps/appletv/README.md`.
