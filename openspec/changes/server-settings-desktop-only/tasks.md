# Tasks

## 1. The rule

- [ ] 1.1 `lib/connection.ts`: add `serverSettingsHere()` (true in a browser or the desktop app, false in any other shell), with cases in `lib/connection.test.ts` (browser, desktop, ios phone and tablet, android tv and phone, tizen, webos, xbox)
- [ ] 1.2 `components/ServerLayout.tsx`: export `offered(rest, { phone, settings })` and `useServerPageOffered()`; unit tests for the phone set, the app set (Overview with any tab, Downloads, Wanted, Jobs, Requests and sub-paths) and the full set

## 2. The server's administration

- [ ] 2.1 `ServerLayout.tsx`: in a non-desktop app wider than a phone, the section row is Overview, Downloads, Wanted, Jobs and Requests (Overview tabs as today), with no Settings link, Settings groups or Advanced toggle; other pages show the notice, reworded to point at the desktop app or a browser (phones use the same wording)

## 3. Links into the settings

- [ ] 3.1 `SetupBanner.tsx`: leave out the server steps where `serverSettingsHere()` is false
- [ ] 3.2 `ServerWarnings.tsx`: keep the warning, drop its link when the page isn't offered
- [ ] 3.3 `overview/ServerHealth.tsx` and `overview/ServerAbout.tsx`: no links into pages that aren't offered (the figure or text stays)
- [ ] 3.4 `CommandPalette.tsx`: list only the server sections offered; `LibraryDialog.tsx`: no Download settings link when not offered

## 4. Checks

- [ ] 4.1 e2e `apps/web/tests/e2e/server-settings-apps.mjs` (registered in `run.mjs` with `app: true`): as an iPad shell (`{ platform: 'ios', tv: false, form: 'tablet' }`, 1180×820) and as a TV shell (`tizen`, 1920×1080), connect with a token, open the server: sections are Overview, Downloads, Wanted, Jobs, Requests; no Settings link; `/settings/indexers` shows the notice with its link back; Home's setup checklist has no server step; Discover and Requests are in the navigation. In a plain browser the Settings link and its groups are there
- [ ] 4.2 Run `phone-settings.mjs`, `appmode.mjs` and `phone-apps.mjs` (they touch the same layout) and fix what they catch
- [ ] 4.3 Before committing: `pnpm typecheck && pnpm test`
