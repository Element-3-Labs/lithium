## 1. Fields, voice and setup

- [x] 1.1 `Input`: the web's box over a hidden field that opens the tvOS keyboard; `SearchField` with the magnifier and an optional clear button; focus events reach the box
- [x] 1.2 The logo on the connect and sign-in screens
- [x] 1.3 `VoiceHost` and `VoicePill`: listening in place from the sidebar's mic and from holding Play/Pause; the voice page removed

## 2. Sidebar and menu

- [x] 2.1 Unclipped ring, rounded rows, the logo linking Home, Explore entered at Search, Requests for any server that allows it
- [x] 2.2 Choosing the page in front scrolls it to the top (`toTop` in Page and the library grid)
- [x] 2.3 Pinned playlists: covers, long-press menu
- [x] 2.4 The person menu in the web's order; the other apps counted on open; focus back to its button

## 3. Pages

- [x] 3.1 Titles: artist Play focus, Up to the actions, stream badges, tile sizes from the row, station radio icon, Mark watched / unwatched
- [x] 3.2 Library: one-line toolbar, scrolling letter column, the web's grid for other libraries
- [x] 3.3 Playlists: the web's rows, the playing cover behind the page, the web's fields
- [x] 3.4 Home: New episodes open the episode, shelves with their server, no skeleton rows, reload after marking watched
- [x] 3.5 Discover and NotHere: landing ends on pill or search focus, the clear button, "Checking sources…", preview marks, backdrop, the request dialog's cover and message
- [x] 3.6 Requests: server pills, primary Search
- [x] 3.7 Calendar: a week back or forward past the strip's ends
- [x] 3.8 Other apps: 2 px ring, "This app" first while controlling, the web's track
- [x] 3.9 Notices at the top right with tones; errors outside settings use them
- [x] 3.10 About: commit and build time (app.config.js), every server's version, QR links
- [x] 3.11 Focused tiles paint above their neighbours (zIndex); Play on focuses its first speaker
- [x] 3.12 Grids and the library page: Down from a short last row reaches its last tile (focus guides)
- [x] 3.13 Stations over plain HTTP play (App Transport Security allows arbitrary loads; needs a native rebuild)
- [x] 3.14 Playlists from every server in use: a section per server on Playlists, pinned ones in the sidebar, pages scoped to their server
- [x] 3.15 Floating UI on TVs: a switch in Appearance (Apple TV and web TV mode); the sidebar and the player bars float; `your-settings.mjs` checks the TV sidebar

## 4. Checks

- [x] 4.1 `apps/appletv`: `npx tsc --noEmit` and `npx vitest run`
- [ ] 4.2 tvOS simulator: Home, About, Calendar, Requests and a library checked with screenshots (app commands on a test server); focus moves, long presses, the voice pill and toasts still need a person with the remote
- [x] 4.3 README: fields, voice, holding Play/Pause
