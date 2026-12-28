<div align="center">

<img src="assets/lithium-logo.png" alt="Lithium logo" width="120">

<h1>Lithium</h1>

<p><strong>Your movies, shows and music. One app to rule them all.</strong></p>

<p>A self-hosted platform that organizes your media, gets what's missing,<br>and plays it on every screen.</p>

<p>
  <a href="https://github.com/Element-3-Labs/lithium/releases/latest"><img src="https://img.shields.io/github/v/release/Element-3-Labs/lithium?label=release&color=e5a00d" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/Element-3-Labs/lithium?color=e5a00d" alt="License: Apache 2.0"></a>
  <a href="https://github.com/Element-3-Labs/lithium/pkgs/container/lithium"><img src="https://img.shields.io/badge/docker-ghcr.io-e5a00d?logo=docker&logoColor=white" alt="Docker image on ghcr.io"></a>
  <img src="https://img.shields.io/badge/server-Rust-e5a00d?logo=rust&logoColor=white" alt="Server written in Rust">
</p>

<p>
  <a href="https://lithium.stream"><strong>Website</strong></a> ·
  <a href="https://lithium.stream/download/"><strong>Download</strong></a> ·
  <a href="https://lithium.stream/features/"><strong>Features</strong></a> ·
  <a href="https://lithium.stream/docs/install/"><strong>Install guide</strong></a> ·
  <a href="https://github.com/Element-3-Labs/lithium/releases"><strong>Releases</strong></a>
</p>

<img src="assets/lithium.gif" alt="Lithium: the Movies library, the film Sintel's page, then Sintel playing" width="800">

</div>

<br>

Lithium replaces a media server, the *arr monitoring apps, an indexer proxy and a torrent client. **It is one system with one set of users**, one binary with FFmpeg inside, and an app for every screen you own.

<table>
  <tr>
    <td width="33%" valign="top">
      <h3>🎬 Press play. It plays.</h3>
      The original file when the screen can play it, a conversion only when it must, with hardware acceleration.
    </td>
    <td width="33%" valign="top">
      <h3>🎧 Music, done right</h3>
      Lyrics, radios, an equalizer by genre, Sonos, and your favorite Subsonic and Jellyfin music apps.
    </td>
    <td width="33%" valign="top">
      <h3>📡 Reach it from anywhere</h3>
      Peer-to-peer remote access. No router setup, no Lithium account, no central service.
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <h3>👨‍👩‍👧 The whole family</h3>
      Profiles with their own history, settings, age limit and PIN, behind a <em>Who's watching?</em> screen.
    </td>
    <td width="33%" valign="top">
      <h3>✨ Ask Lithium</h3>
      An assistant in every app, on the AI models you choose. Nothing happens until you press a button.
    </td>
    <td width="33%" valign="top">
      <h3>🛠️ Yours to control</h3>
      Every setting is in the app. Open source, self-hosted, and content-neutral.
    </td>
  </tr>
</table>

## Get started

| You want… | Do this |
|---|---|
| **The app on your computer** (macOS, Windows, Linux) | [Download it](https://lithium.stream/download/), or on a Mac: `brew install --cask element-3-labs/tap/lithium`. It can run the server for you. |
| **A server in Docker** | `docker run -d -p 8730:8730 -v lithium-data:/data -v /path/to/media:/media ghcr.io/element-3-labs/lithium:latest` |
| **A server on a NAS** | Ready-made setups for Unraid, TrueNAS SCALE and CasaOS in [packaging/](packaging/). |

Then open `http://<that machine>:8730`. A short setup creates your account and your first library. Full details are [below](#install).

## What it does

### Watch

- **Your library, organized.** Point it at your folders. It recognizes every movie, show and album, and fetches posters, summaries, cast and track lists. You can fix a wrong match in two clicks, or let AI matching suggest one.
- **Press play. It plays.** Lithium sends the original file when the screen can play it, and converts only what it must, with hardware acceleration when available. Play takes your best copy. Move along the timeline and a picture of that moment shows, made on demand with nothing stored. Subtitles synced to the voices, trailers, resume, Up next.
- **Scores you can trust.** TMDB, IMDb, Rotten Tomatoes and Metacritic on every movie and show, filled in with a free OMDb key. Sort a library by the source you trust.
- **Finds what's missing.** Follow a movie, a show or an artist, and Lithium fetches new releases from the sources you set up, in the quality you want. The torrent engine is built in.
- **Offline.** Keep a film or an album on your device and play it without the server.

<table>
  <tr>
    <td><img src="apps/site/src/assets/screenshots/title.jpg" alt="A film's page, with its poster, summary and cast"></td>
    <td><img src="apps/site/src/assets/screenshots/player.jpg" alt="The video player"></td>
  </tr>
</table>

### Listen

- **Music too.** Albums, a queue, volume leveling, an equalizer by genre (on the iPhone, iPad and Apple TV too, applied by the server), smart playlists, synced lyrics (from your files, or found on LRCLIB and kept), and endless radios picked by rules, or started from any artist, album or song. Send the queue to Sonos and other DLNA speakers. On the desktop, a mini player in the menu bar keeps playing when the window closes, and Discord can show what you're listening to.
- **Your music apps and history.** Prefer Symfonium, Finamp, Feishin, Amperfy or Music Assistant? Lithium speaks the Subsonic API and the music part of the Jellyfin API, so they play your music too. Plays go to ListenBrainz or Last.fm, and your past plays, or your favorites, plays and playlists from Jellyfin and Navidrome, come in once.

<table>
  <tr>
    <td><img src="apps/site/src/assets/screenshots/music.jpg" alt="The music library"></td>
    <td><img src="apps/site/src/assets/screenshots/wanted.jpg" alt="The wanted list, waiting for new releases"></td>
  </tr>
</table>

### Share

- **One account, the whole family.** Profiles for the people who share a screen, each with its own history, settings, age limit and optional PIN, behind a *Who's watching?* screen. Your history, favorites, playlists and settings are kept on every server you use.
- **Remote access with no router setup.** Your apps reach your server from anywhere over peer-to-peer connections ([iroh](https://www.iroh.computer/), by [n0](https://n0.computer/)), with no Lithium account and no central service.
- **Link your server with a friend's.** Their films, shows and music appear in your libraries, for the people you choose, and play from their server, within the streams and quality they allow.
- **Notifications where you are.** Requests, new episodes and downloads on ntfy, Telegram, Discord, Slack, WhatsApp, email or a webhook, with posters. Each person chooses what, from which libraries and genres, and where, and the server can post to channels of its own, like a public Telegram channel of what's new.

### Every screen

- **One app for each screen.** Desktop today, iPhone, iPad and Android to build yourself, TVs next. Every screen works with a remote alone, and with your voice: tap the mic, say what you want, and it acts when you stop talking.
- **Every screen is a remote.** Each app you have open shows what it plays, and any other can take the controls: pause the TV from your computer, or rearrange its queue.

### Smart, and yours

- **Ask Lithium.** A floating assistant button in every app (⌘I on a computer, or any voice command it doesn't understand): ask "a horror movie for tonight" or "calm jazz for dinner" and the answer comes as Lithium's own tiles, with buttons to play, queue, save a playlist or request; nothing happens until you press one. It also recaps a show before you go back to it and translates subtitles. Admins connect the models (Claude, OpenAI, Gemini, Mistral, OpenRouter, Ollama, LM Studio…); each person can pick one or add their own.
- **AI agents and your own tools.** Connect Claude or another agent over MCP, with a token that sets what it may do (Read, Control, Manage or Full), and a documented REST API for scripts. A Home Assistant integration shows your open apps and speakers as media players. A Raycast extension is coming soon.
- **A server you fully control.** An overview with live CPU, memory and disks, plays, most watched and most listened. A Jobs page shows what runs, what waits and why. Owners and admins see on Home what needs fixing (a public name not verified, a failing backup or indexer), each with a link to its setting. Every setting is in the app. One archive per platform, FFmpeg included.

> [!TIP]
> Lithium's core is **content-neutral**: it ships no indexers, trackers, debrid integrations or content catalogs. Those are addons that you install yourself.

See all of it on [lithium.stream/features](https://lithium.stream/features/).

## Install

### Desktop app (macOS, Windows, Linux)
Download it from [lithium.stream/download](https://lithium.stream/download/) or the [latest release](https://github.com/Element-3-Labs/lithium/releases/latest). On a Mac, Homebrew works too: `brew install --cask element-3-labs/tap/lithium` (newer Homebrew asks for `brew trust element-3-labs/tap` once). On first launch, choose to run a server on this computer, or connect to one on your network. The app updates itself.

> [!NOTE]
> The macOS app is signed and notarized. The Windows builds aren't code-signed yet: choose **More info → Run anyway** when SmartScreen warns you.

### Server only (a NAS, a home server, a headless machine)
Each release has a server archive for macOS, Windows and Linux (x64 and arm64). It holds the server, its web UI and FFmpeg, so there is nothing else to install.

```sh
tar -xzf lithium-server-<version>-<platform>.tar.gz
cd lithium-server-<version>-<platform>
./lithium-server
```

Then open `http://<that machine>:8730` in a browser. A short setup creates your account and your first library.

| Setting | Flag | Variable | Default |
|---|---|---|---|
| Port | `--port` | `LITHIUM_PORT` | `8730` |
| Data folder | `--data-dir` | `LITHIUM_DATA_DIR` | `~/Library/Application Support/Lithium`, `$XDG_DATA_HOME/lithium`, `%APPDATA%\Lithium` |
| Config file | `--config` | `LITHIUM_CONFIG` | none |

`./lithium-server --help` lists every option.

### Docker
`ghcr.io/element-3-labs/lithium` (x64, arm64, 32-bit Arm). Its data folder is `/data`; mount your libraries wherever you like and add them from the web app.

```sh
docker run -d --name lithium --restart unless-stopped \
  -p 8730:8730 \
  -v lithium-data:/data \
  -v /path/to/media:/media \
  ghcr.io/element-3-labs/lithium:latest
```

### On a NAS
Ready-made setups for Unraid, TrueNAS SCALE and CasaOS are in [packaging/](packaging/), with how to use each in the [install guide](https://lithium.stream/docs/install/#on-a-nas).

The server's **Overview** page (bottom, *About this server*) shows the data folder in use, what fills it, the config file read, FFmpeg and the address apps reach.

## Develop

**Requirements:** Rust (stable), Node ≥ 22, pnpm 10, and FFmpeg on the `PATH` (any build).

```sh
pnpm install
cargo run -p lithium-server      # the server, on :8730
pnpm dev:ui                      # the web UI, on :5180, proxying /api to the server
pnpm dev:desktop                 # or: the desktop app
```

Checks: `pnpm check` (lint, types and tests of what changed), then `pnpm test:related` (the e2e scripts it needs). [WORKFLOW.md](WORKFLOW.md) explains the workflow and when to run each check; [AGENTS.md](AGENTS.md) has the project's own rules and the code principles.

<details>
<summary><strong>Repository layout</strong></summary>

| Path | What it is |
|---|---|
| [`crates/lithium-server`](crates/lithium-server) | The server, in Rust: libraries, monitoring, torrent engine, transcoding and streaming, peer-to-peer access. One binary with SQLite. |
| [`apps/web`](apps/web) | The web UI (React). The server serves it to browsers, and every app below wraps it. |
| [`apps/desktop`](apps/desktop) | Desktop app (Tauri 2): macOS, Windows, Linux. Runs a server for you if you want one. |
| [`apps/android`](apps/android), [`apps/tizen`](apps/tizen), [`apps/webos`](apps/webos), [`apps/xbox`](apps/xbox) | TV apps around the web UI: Android TV, Google TV and Fire TV; Samsung; LG; Xbox. |
| [`apps/ios`](apps/ios) | iPhone and iPad app around the web UI (Capacitor). Android phones and tablets use the Android app. |
| [`apps/appletv`](apps/appletv) | Apple TV app (React Native). tvOS has no web view, so this app rebuilds the web UI's TV mode natively. |
| [`apps/site`](apps/site) | The website, [lithium.stream](https://lithium.stream). |
| [`packages`](packages) | Shared TypeScript: `core`, the generated `api-client`, design `tokens`. |
| [`openspec`](openspec) | Specs and change proposals (`openspec list`). |

</details>

<details>
<summary><strong>FFmpeg</strong></summary>

Nobody who uses Lithium installs FFmpeg. The desktop app and the server archives ship Lithium's own LGPL build of `ffmpeg` and `ffprobe`. A server that finds none downloads it once and checks its SHA-256. `scripts/ffmpeg/build.sh` builds it for your machine, and `scripts/desktop-sidecar.sh` runs that script when needed.

</details>

### Docs
- [Product requirements](docs/PRD.md)
- [Contributor and agent guide](AGENTS.md)
- [Releasing](docs/RELEASING.md): the GitHub Actions workflows that test, build and publish every release
- [Architecture notes](docs/architecture)

## Contributing
Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first.

## License
Lithium is open source under the [Apache License 2.0](LICENSE): use it, change it and share it, for any purpose, commercial ones included. Earlier releases keep the license they were published under.

The name and logo aren't covered by the license: see the [trademark policy](TRADEMARKS.md).
