# appletv

The Lithium app for Apple TV: Expo with `react-native-tvos`. tvOS has no web view, so this is the one app that doesn't wrap the web UI (`apps/web`). It mirrors the web UI's TV mode instead: the same screens, labels and navigation, with the shared logic of [`@lithium/core`](../../packages/core) (API access, server addresses, formatting, the AVPlayer capability table). See [PRD §8](../../docs/PRD.md#8-client-app-requirements).

## What it does

- **Connect.** Asks for the server address (`192.168.1.20` → `http://192.168.1.20:8730`), checks `/api/v1/health`, and remembers it, named by its public key.
- **Several servers.** As on the web, the TV can be signed in to several Lithium servers (the person's own and friends'), each with its own sign-in. Home's rows, Search, a title's copies (its seasons and episodes merged across them, in the player too), Continue watching and the sidebar's libraries take from every server in use; a library, a person, a title's copy and what plays are read from their own server (`ServerScope` in `lib/session.tsx`). Settings → Servers adds a server (its address, then its sign-in), signs out of one, turns one off ("Use this server"; the last one stays on) and removes one. The person's settings, playlists, requests and Discover are the primary server's (the first in use).
- **Sign in.** Each server's token is kept in the device's secure store (`token.<key>`); the list of servers is kept beside them, without tokens. Who's watching? (Switch profile) shows the account's family with their photos and the web's PIN keypad; choosing one opens their session on this TV.
- **Shell.** The web's TV layout: the sidebar (Explore row, Home, libraries and Playlists in the person's order from `/me/sidebar`, their menu), the main column, "Back". No server administration: that stays in the web UI.
- **Browse.** Home with the web's rows and Home settings (kept on the device), a library's grid with its toolbar (sort, filters, genre, search) and letter column, a person's filmography.
- **Title pages.** At the web's address (`title/<ref>`): the header (cover, facts, scores, overview), Play or Resume, Play on…, From the start, Mark watched, Favorite, Later and "⋯"; seasons, episodes, tracks or albums; Cast & crew; the Details with Advanced on. Holding select on a tile, episode or track opens its menu. A provider's title no library has shows its details from TMDB, TVmaze or MusicBrainz, to request it (movie details need `EXPO_PUBLIC_TMDB_KEY` at build time, or a TMDB key in the server's settings).
- **Settings.** The web's personal settings as its TV mode shows them, in its words and order: Account, Profiles (the holder's family and its editor), Languages, Playback (crossfade and the equalizer, unavailable on tvOS), Notifications (for the person, with the New titles filters), Appearance (navigation sound, ratings, the sidebar), Devices (signed-in devices, casting to this screen), Music apps (Subsonic sign-in, and the listening history: ListenBrainz and Last.fm) and Servers (every server on this TV). No Agents & API and nothing for admins. Request a feature and Declare an issue open the web's form, sent to lithium.stream as "Apple TV" with the app's version.
- **Menu extras.** About {version} (the app's and the server's versions; no "Check for updates": the App Store updates the app), Sponsor Lithium and Share Lithium. Links a TV can't open (GitHub Sponsors' checkout, Last.fm's approval, Lithium's website) show a QR code to scan with a phone, and the address.
- **Playlists.** Create a list or a smart playlist (the rule editor, with how many titles match and the first ones); play, shuffle, reorder and remove; Share… (members and what each may do), Edit details… and Edit rules… from the "⋯" menu.
- **Live updates.** One event connection to each server in use (also how casting reaches this TV, from any of them): Requests, a library's grid and a playlist's page reload when the server says they changed.
- **Effects.** The focused tile tints the page (OKLab surfaces from its palette, as the web's `color-mix`) and shows its backdrop; the amber glow and grain otherwise; the navigation tick.
- **Player.** Server playback sessions with AVPlayer's capabilities, so files are converted only when needed. AVPlayer draws only the picture: the controls are the web's (scrubber with the time, Ends at, ⟲ 10 / ⟳ 30, Next episode, Episodes, Settings, Stream info, Skip, Up next, the pause screen), and so are the subtitles, drawn by the app at the web's three sizes. Settings → Find subtitles… searches OpenSubtitles and adds one to the server; the tracks then reload where playback is. With the controls hidden, a click or swipe left/right on the Siri Remote moves 10 s back or 30 s ahead, applied 800 ms after the last one. It resumes and saves progress every 10 s and on leaving.
- **Music.** The web's play queue (core's steps, kept in the keychain across restarts): Play, Shuffle, Play next and Add to queue on albums, artists, libraries, tracks, playlists and Discover previews. Songs play through AVPlayer (server sessions with `APPLE_MUSIC`, FLAC converted to AAC in HLS) in the bar along the bottom of every page, on in the background and in the TV's Now Playing; the remote's Play/Pause plays or pauses them. The full-screen player has the blurred cover, the timeline, the sleep timer, "About this song" and synced lyrics (OK on a line plays from it); the queue sheet moves songs up or down and removes them. A video pauses the music. No equalizer: AVPlayer has none.
- **Radio.** A radio library shows "Made for you" first (radios the server picks), then its stations and radios as square tiles, with their count ("2 stations · 1 radio"). A station plays live in the bar, straight from its stream: the LIVE tag, its country and genres, Previous and Next station through the library's stations, "This station can’t play right now." when it fails. A radio of music (a radio tile, a Made for you tile, or "Start radio" in an artist's, album's or track's menu) fills the queue and asks the server for more as it runs low (kept across restarts); the bar says "Radio · <name>", without shuffle or repeat. Adding stations and making radios stay in the web UI.
- **Speakers.** The music bar's Play on… hands the queue to a speaker (Sonos) or a DLNA TV, at the song and where it is; the music stops here and the cast bar is its remote (Previous, Play/Pause, Next, the timeline, the speaker's queue, Stop), following the speaker's reports. The remote's Play/Pause plays or pauses it.
- **Your other apps.** Signed in, the TV reports what it shows and plays on every server's event connection (the ones casting uses), and obeys the commands of the person's other apps and agents, run on the server that sent them: play, pause, seek, next, previous, stop, play a queue (at its second), edit the queue, open a page, or words ("play Muse"). Each shows a notice ("Paused from Office Mac"). Your other apps (the person's menu) lists the others on the primary server with what they play; choosing one shows its player on that page (Previous, ⟲ 10, Play/Pause, ⟳ 30, Next, the timeline) and pauses the TV. The volume is the TV's own, so volume commands say so.
- **Voice.** tvOS gives apps no microphone: Speak a command (the Explore row's microphone, as the web's, or holding Play/Pause) opens the tvOS keyboard, where holding Siri dictates, and a pill at the top says "Listening…" without leaving the page. The words act once they stop for a moment (typed ones on Go), with the web's understanding (`interpret`); the pill then shows the words and the reply. Player commands act on the music; "play Muse", "shuffle Heat", "queue …" run the one clear match; a title named exactly opens; otherwise Search opens with the words. Closing the keyboard with nothing said cancels. No spoken replies (no speech synthesis).
- **Input.** The Siri Remote, through tvOS's native focus engine. Holding Play/Pause speaks a command, except in the video player. Text fields are drawn as the web's (a bordered box with the focus ring); selecting one opens the tvOS keyboard, where Siri dictates too.

The API is called with a bearer token. Server images are fetched with the token as image headers, so the token never ends up in a URL.

## Develop

```sh
pnpm --filter appletv prebuild     # native tvOS project (ios/)
pnpm --filter appletv tvos         # build and run on an Apple TV simulator or device
pnpm --filter appletv typecheck && pnpm --filter appletv test
```

Native builds need Xcode with the tvOS platform installed (Xcode → Settings → Components).

When a label or screen changes in the web UI's TV mode, change it here too. Sizes are the web's at TV scale (rem × 16 × 1.5 points), from [`@lithium/tokens`](../../packages/tokens) (`src/theme.ts`).

`node scripts/assets.mjs` makes the assets copied from the web: the glow and grain (drawn by Chrome from `styles.css`), the tick, the logo and the wordmark's font.

## End-to-end test

`apps/web/tests/e2e/appletv.mjs` drives the app in the tvOS simulator with remote presses, through Appium:

1. Once: `npm i -g appium && appium driver install xcuitest`.
2. Build for the simulator: `pnpm --filter appletv prebuild`, then the `xcodebuild` command of `.github/workflows/lithium-tv-apps.yml` (run in `apps/appletv/ios`).
3. Against the e2e fixture: `cd apps/web && node tests/e2e/run.mjs appletv`.
   Side by side with the web in TV mode: `node tests/e2e/run.mjs appletv-parity` (PNGs in the run's folder).
   Against a real server: `SERVER=host:port LITHIUM_URL=http://host:port USER_NAME=… USER_PASSWORD=… OUT=<folder> APPLETV_APP=<the .app> node tests/e2e/appletv.mjs`. It plays a few seconds of the first movie, then puts its progress back.
