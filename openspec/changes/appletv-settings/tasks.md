## 1. Main merged in

- [x] 1.1 `git merge main` (account-profiles, server channels, Subsonic, Discover through the server's TMDB key). The five conflicts were the Discover files this stack moved to core: core's `tmdb()` takes the server path through `configureProviders` (`serverReady`, `hasServer`, `viaServer`), the web's `lib/discover/configure.ts` gives its signed-in servers and `useTmdb`, the Apple TV's `lib/discover.ts` its server; the "needs a TMDB key" notices take the web's new words. A core test covers the server path.
- [x] 1.2 The Apple TV's profile picker and sidebar menu came from main on the new model (`GET /me/profiles`, `POST /me/profiles/{uid}/session`).

## 2. Shared code

- [x] 2.1 `settingsSections` (the settings pages and their order), the notifications' words and groups, `RATING_SOURCES`/`parseRatingSource` and `sendFeedback`/`FEEDBACK_URL` move to `@lithium/core`; the web re-exports them and their tests move to core.

## 3. Apple TV

- [x] 3.1 Who's watching?: `UserAvatar xl` and names, focus on the first, the web's keypad (avatar, title, dots, 1–9, Delete, 0, OK) with focus on "1"; Menu on the keypad returns to the list; "Choose someone else", "Back to …". `PinPad` goes.
- [x] 3.2 Settings frame: "Settings", "Advanced settings", the section pills (core's order, minus Agents & API), the page's title and description; the web's cards (icon, name, scope, status, opening across both columns).
- [x] 3.3 Account, Profiles (list and editor), Languages, Playback, Notifications, Appearance (Navigation sound, Ratings, Sidebar), Devices, Music apps, Servers.
- [x] 3.4 The sidebar follows Appearance → Sidebar at once (`lib/sidebar.ts`); score chips and the library's Rating sort follow Ratings (`lib/ratings.ts`); casting follows Devices → Casting to this screen (`lib/cast.ts`).
- [x] 3.5 The feedback dialog (the `feedback` placeholder route goes): the web's fields, "Apple TV" and the app's version, Include diagnostics and See what's sent; Send posts to lithium.stream's app-feedback endpoint.

## 4. Checks

- [x] 4.1 `pnpm typecheck && pnpm test`
- [x] 4.2 tvOS simulator build (Release, `appletvsimulator`)
- [ ] 4.3 `apps/web/tests/e2e/appletv.mjs` passes with: Settings and its sections (no Agents & API), Navigation sound off and on again, Who's watching? focused on the first profile, the keypad focused on "1" when the fixture has a PIN profile, Declare an issue opened and cancelled (never sent), Sign out from its card. Not run in this change: the simulator was reserved for another agent's checks; the script parses (`node --check`).
- [ ] 4.4 `apps/web/tests/e2e/appletv-parity.mjs` adds settings, appearance, profiles and feedback side by side. Not run, for the same reason. The script parses.
- [ ] 4.5 `/impeccable audit` and `/impeccable polish` on these screens: they need the simulator's screenshots.

## Web settings left out on the TV

- **Agents & API**: it makes API tokens to paste into an agent's setup; a TV has no clipboard, and a long secret shown on the living-room screen is not where it belongs.
- **Account → Photo picker**: tvOS has no photo library; the photo is shown, and changes in Lithium on another device.
- **Languages → Spoken replies**: the TV has no voice commands to answer.
- **Playback → Media keys** (the Siri Remote always controls Lithium), **Remember** (the queue and its place are always kept), **Offline** (no downloads on a TV) and **Tray player** (the desktop's). Crossfade and the Equalizer show as unavailable: AVPlayer has neither.
- **Notifications → Where they go**: a channel needs a bot token or an address typed and tested; channels added elsewhere still get what is turned on here. "For admins" stays out (no admin entries on a TV). "Pop-ups on this device" is hidden in the web's TV mode too.
- **Appearance → Floating UI and Colors from the artwork**: hidden in the web's TV mode too.
- **Devices → Agents** (this app has no agent control) and **Voice key** (the desktop's).
- **Servers → Add a server, Link a device and the servers nearby**: the TV holds one server (Remove from this device, then connect to another; the connect page finds servers nearby).

## Remaining differences

- Ratings are kept on this TV ("This device"); the web syncs them as the person's through `/me/sync`, which this app doesn't run yet.
- The diagnostic report holds the app and device, what plays and the server's diagnostics; the web also records recent pages, buttons and errors.
- Music apps shows the password to read off the screen ("Note it now"), with no Copy buttons; the documentation is named, not linked.
- The web's confirmation buttons in red (Remove) are the accent here; the feedback dialog's title is the dialog's usual size.
- Switching profile keeps this TV's play queue; the web swaps the queue and last page per person.
- "Your other apps" is still a placeholder (no phase covers it).
