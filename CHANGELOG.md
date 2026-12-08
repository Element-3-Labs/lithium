# Changelog

What changed in each release of Lithium, for the people who use it. A release's notes on GitHub, and in the apps' update prompt, are its section here.

## 0.4.0 — 2026-12-08

### New
- **Lithium Server app** for macOS, Windows and Linux: runs your server from the menu bar or tray, with a first-launch setup, the server's name and backups.
- **Server backups** that restore a whole server, or move it to another machine.
- **Server archives that run everywhere**, for more platforms (Linux on Arm, 32-bit Arm, Windows on Arm), and a Docker image.
- **Phones:** a phone layout with a bottom tab bar, Music, Video and You pages, settings as a list of pages, and safe areas.
- **Full-screen music player** with gestures, a sleep timer, details and the album's colours. Picking a song opens it on phones only.
- **Synced lyrics** from `.lrc` files beside the songs, or from their tags, in the full-screen player.
- **Now playing** shows a song's square album cover, its artist and album, each linked to its page. Music tints the page like video does.
- **A drawn cover** for music that has no picture at all.
- **A server that isn't answering** shows as such, with a message its owner can leave.
- **The setup wizard** adds network shares, several libraries at once, warnings about folders, every service, and your other apps.
- **Play a playlist** straight from its Home row.
- **Back and Forward** return keyboard focus where it was.
- **The header slides away** while you scroll down on a tablet, and comes back when you scroll up.
- **A new default backdrop:** a faint amber glow, like the website's.
- **Desktop app:**
  - the welcome screen lists what's nearby and offers to run Lithium Server on this computer;
  - "Open in Lithium" from elsewhere brings the window forward, across Spaces and desktops;
  - the window can shrink to phone width;
  - typing in the tray player opens its search.

### Fixed
- The page keeps its colours when the next song starts.
- Arrow keys stay in a row of tiles, and Left and Right go beside a wide control, not to the row below.
- Keys land on Home's first row, even when a lower row loads first.
- Space plays or pauses anywhere but in a text field, including a song restored at start.
- Escape on the PIN screen goes back to the profiles.
- The sidebar fits 8 libraries and the playlists on a 1280×800 screen.
- The music bar's timeline and the server overview fit their space on tablets.
- The jump bar marks the letter jumped to.
- Settings cards open by themselves once their settings load.
- A device that already knows a server can still take a link code, and joining a home server keeps its form open.
- Signing in on a TV app stays in the app.
- A refused household token no longer signs the person out.
- Songs show their album's cover, and Now playing lists each person's item once.
- The Monitored switch only shows on matched movies and shows.
- The desktop app never reopens on the tray player's page; the tray player searches every signed-in server.
- Smoother scrolling on Home.

## 0.3.0 — 2026-12-06

### New
- **Your apps work together:** each reports what it plays, and one app's player can control another. The Remote panel controls your other apps.
- **Notifications**, sent to each person's own channels, with their settings. Settings are now grouped by subject in cards.
- **Desktop tray player:** a mini player in the menu bar or tray that takes on the song's artwork colours, and keeps Lithium running when the window closes. It can be turned off in Settings → Devices.
- **A progress bar** while a desktop update downloads and installs.
- **Raycast extension** with the command palette's commands; one command catalog shared by both. Browse artists, then albums, then tracks.
- **Rotten Tomatoes scores** across the library, Discover and Settings, with rating icons.
- **Top listened** on Home; About this server and Most listened on the server overview, now in tabs (Status, Activity, Collection, System).
- **Languages** for indexers and streaming libraries, each person picking theirs. Indexers say whether their torrents may be streamed.
- **A "manage" token level** for agents, and adding songs to an app's queue.
- Adding or editing an indexer opens in a dialog.

## 0.2.0 — 2026-12-05

### New
- **A complete torrent client:** details, queue, limits, port forwarding, a weekly speed schedule, a watch folder, a low-disk guard, removal when done, search, .torrent files dropped anywhere, and Music as a destination.
- **Agents:** API tokens with scopes, an MCP endpoint, and AI agents that drive your open apps.
- **Voice:** choose the language you speak; voice commands answer aloud; hold the mic in a text field to dictate (also on Android).
- **Connections:** Sonarr, Radarr and Lidarr titles are imported once, with each title's library suggested from its genres and studio, or by an AI model. Plex sync reads every library.
- **Monitoring:** a Monitored switch on movies, shows, albums and artists; followed artists get their new albums. Choose how often indexers are checked.
- **Wanted:** a wanted title's releases are listed on arrival, and Grab takes the best match.
- **Feedback:** request a feature or report an issue from the app, with diagnostics you see before sending.
- **Cmd+P** finds anything; **Cmd+Shift+P** lists actions.
- Connect to a home server or start one on this computer, and join a household later.
- Episodes go in "Season 01" folders by default; downloads are always named with the naming templates.

## 0.1.0 — 2026-12-05

The first release: the media server, automatic downloads with the built-in torrent engine, and one app for desktops and TVs.
