# Lithium — Product Requirements Document

| | |
|---|---|
| Status | Draft v0.1 |
| Date | 2026-11-29 |
| Scope | Platform: `lithium-server`, server web UI, client apps |

---

## 1. Overview

### 1.1 Problem

A self-hosted media setup today usually takes five or more separate products. Plex or Jellyfin serves media. Sonarr, Radarr and Lidarr monitor and rename it. A torrent client and an indexer proxy (Prowlarr or Jackett) fetch it. Bazarr handles subtitles. Each tool has its own UI, its own configuration and its own user model, and they talk to each other through API keys and shared folders. Setting all this up and keeping it running is a hobby in itself. Remote access usually also means port forwarding or a reverse proxy.

### 1.2 Vision

**Lithium is one self-hosted platform that finds, fetches, organizes and streams your media, with one app on every screen.**

- One server binary covers library management, monitoring, downloading, transcoding and streaming.
- One client codebase runs on Apple TV, Android TV, macOS, Windows and Linux.
- Configuration has no port forwarding and no API-key plumbing. It is simple by default, with advanced settings hidden behind a toggle.

### 1.3 Non-goals

- **No hosted cloud service.** Lithium runs no accounts, central server registry or relays of its own. Remote access is peer to peer (§9).
- **No bundled content sources.** The core is content-neutral. It ships no trackers, indexers, debrid integrations or catalogs that point at copyrighted content. These are user-installed **addons** (§6).
- No live TV or DVR in v1.
- No mobile phone apps in v1. The client stack allows them later for little extra cost (§11.3).

---

## 2. Personas

| Persona | Description | Main needs |
|---|---|---|
| **Owner** | Installs the server and owns the media and the configuration. | Fast setup, automation, control, visibility into downloads. |
| **Household member** | Watches and listens on a TV or laptop. | Instant playback, resume, a personal watch history, no admin noise. |
| **Invited friend** | Remote user with access to some shared libraries. | One-click invite acceptance, reliable remote streaming. |
| **Advanced user** | Power user, often coming from the *arr stack. | Custom formats, naming templates, external clients, logs, API. |

---

## 3. Goals and success metrics

| # | Goal | Measure of success |
|---|---|---|
| G1 | Clean, modern and fast UI | 60 fps navigation on a mid-range Android TV device. Web UI LCP < 1.5 s on LAN. Passes the `/impeccable audit`. |
| G2 | Everything in one platform | Zero external services needed for the core flow: add → download → organize → stream. |
| G3 | Simple, with an "Advanced" mode | Every settings screen works with default values. Advanced fields are hidden until the per-user Advanced toggle is on. |
| G4 | Public and private trackers | Through the built-in Torznab and Cardigann connectors (§6.2), with private-tracker rules respected: no DHT/PEX, seeding ratio/time limits. |
| G5 | Torrent streaming | Playback starts < 10 s after "Play" on a healthy swarm (≥ 10 seeders, 1080p). |
| G6 | Local media libraries | A 10,000-item library is scanned and matched in < 10 min on an SSD. |
| G7 | Minimal configuration | First run to first playback in < 5 min. No manual port forwarding, ever. |
| G8 | Share libraries with friends | Invite → friend streaming in < 2 min, with no router changes on either side. |
| G9 | Easy server discovery | LAN servers show up automatically in < 3 s. Remote servers are added by invite link or QR code. |
| G10 | Local (embedded) or remote server | The desktop installer offers "Run a server on this computer" or "Connect to a server". |
| G11 | Standard streaming technologies | HLS (fMP4/TS), HTTP range requests, DASH-compatible segments, standard codecs (H.264/HEVC/AV1, AAC/Opus/FLAC). |
| G12 | Server UI inside the app | Desktop and Android TV: embedded web view. tvOS: QR code hand-off plus native essentials (§8.4). |
| G13 | Server UI usable on TV | Every web UI screen can be operated with a D-pad alone (spatial navigation, visible focus). |

---

## 4. Architecture overview

```
                        ┌─────────────────────────────────────────┐
                        │              lithium-server (Rust)      │
                        │                                         │
 ┌───────────────┐ HTTP │  ┌─────────┐ ┌──────────┐ ┌──────────┐  │
 │ Server web UI │◄────►│  │ REST/WS │ │ Library  │ │ Monitor  │  │
 │ (Nuxt, static)│      │  │  API    │ │ scanner  │ │ /search  │  │
 └───────────────┘      │  └────┬────┘ └────┬─────┘ └────┬─────┘  │
                        │       │           │            │        │
 ┌───────────────┐      │  ┌────▼───────────▼────────────▼─────┐  │
 │ Client app    │◄────►│  │        Core services + SQLite      │  │
 │ (RN / Tauri)  │ HLS  │  └────┬──────────┬──────────┬────────┘  │
 └───────────────┘      │  ┌────▼───┐ ┌────▼────┐ ┌───▼───────┐   │
        ▲               │  │Stream/ │ │ Torrent │ │ Download  │   │
        │ iroh (QUIC)   │  │FFmpeg  │ │librqbit │ │ clients   │   │
        │ p2p + relays  │  └────────┘ └─────────┘ └───────────┘   │
        ▼               │  ┌───────────────────────────────────┐  │
 ┌───────────────┐      │  │ Addon host (HTTP/JSON protocol)   │  │
 │ Friend's app  │      │  └───────────────┬───────────────────┘  │
 └───────────────┘      └──────────────────┼──────────────────────┘
                                           ▼
                           User-installed addons (out of process):
                           Torznab/Cardigann, debrid, catalogs…
```

### 4.1 Deployment modes

| Mode | Description |
|---|---|
| **Standalone server** | One binary or Docker image (Linux, macOS, Windows, NAS). Runs headless and serves the web UI. |
| **Embedded server** | The desktop client (Tauri) bundles `lithium-server` as a sidecar and manages its lifecycle. This is the "local server on this device" option. |
| **Client only** | Apps connect to a server on the LAN (mDNS) or remotely (iroh). |

The server serves the web UI as static assets. It is a Nuxt build with SSR disabled, so the UI needs no Node runtime.

---

## 5. Server requirements (`lithium-server`)

Each requirement has a phase tag: **[v1]** for milestones M1–M6 (§14) and **[later]** for after v1.

### FR-1 Media library and API [v1]
- Libraries have a type (Movies, TV Shows, Music, Other videos) and contain one or more **sources** (FR-3).
- The server scans the filesystem, then rescans on change (filesystem watcher with a periodic fallback for network shares).
- It parses file names (title, year, season/episode, quality, release group) and matches items against metadata providers (FR-10).
- API: REST + JSON, versioned under `/api/v1`, with an OpenAPI 3.1 spec generated from code (`utoipa`). Events (scan progress, download progress, playback sessions) go out over a WebSocket.
- *Acceptance:* the OpenAPI spec is published at `/api/v1/openapi.json`. A TypeScript client is generated from it and used by both UIs.

### FR-2 Unified search [v1]
- One search box queries, in parallel: the local library, configured indexers (FR-6/addons), and the metadata providers ("not in your library yet").
- Results are grouped as **In library**, **Available to add** and **Releases**. Releases show quality, size, seeders, indexer and profile score.
- *Acceptance:* local results appear in < 200 ms. Remote results stream in as each source answers, with a 10 s timeout per indexer.

### FR-3 Sources [v1]
A **source** is a place media is read from or written to:

| Kind | Read (stream) | Write (download target) | Phase |
|---|---|---|---|
| Local folder | ✓ | ✓ | v1 |
| SMB / NFS share (mounted or native SMB client) | ✓ | ✓ | v1 |
| Torrent (embedded engine) | ✓ (streaming) | ✓ | v1 |
| Usenet (via external client) | — | ✓ | v1 |
| Addon stream source (e.g. debrid) | ✓ | optional | v1 (protocol), addons by third parties |
| WebDAV / S3 / rclone remotes | ✓ | ✓ | later |

- A library can combine several sources. An item can exist in several sources, and the best one is chosen at playback time (local before remote, higher quality first).

### FR-4 Streaming [v1]
- Delivery decision for each playback, in order of preference:
  1. **Direct play**: original file over HTTP range requests.
  2. **Direct stream**: remux the container only (e.g. MKV → fMP4/HLS) and copy the codecs.
  3. **Transcode**: FFmpeg to HLS (fMP4 segments), with hardware acceleration when available (VideoToolbox, VAAPI, NVENC, QSV, AMF).
- Clients send a **capability profile** (containers, codecs, max resolution and bitrate, HDR, subtitle formats). The server decides.
- **Torrent streaming:** the same pipeline, reading from the torrent engine's sequential/priority piece reader. Download is prioritized around the playhead. Seeking is supported.
- **Bandwidth-adaptive:** for remote connections the server offers bitrate ladders (FR-12). The client may force a quality.
- Music: direct play of FLAC/MP3/AAC/Opus. Transcoding to Opus/AAC on request. Gapless playback metadata.
- *Acceptance:* LAN direct play time-to-first-frame < 2 s. Transcode start < 4 s on hardware with HW acceleration.

### FR-5 Monitoring and automatic acquisition [v1]
- A user adds a **movie, series (all, future or chosen seasons), artist or album** as *monitored*.
- Monitored items with missing media are **wanted**. The server checks indexer RSS feeds periodically and runs targeted searches on add and on schedule.
- When a release matches the item's **profile** (FR-6), it is grabbed with the chosen download client (FR-7/FR-8). On completion it is imported: renamed (FR-11), moved or hardlinked into the library's target source, and the library is updated.
- Per-item choice: **Monitor only** (track and calendar) or **Monitor + download**.
- Release failures (stalled, bad archive, wrong content) are blocklisted and the next candidate is tried.

### FR-6 Profiles [v1]
- **Quality profiles**: ordered allowed qualities (e.g. WEB-1080p, Bluray-2160p, FLAC), a *cutoff*, minimum/maximum size.
- **Language profiles**: preferred audio and subtitle languages.
- **Custom formats** (advanced): regex and attribute rules that score releases (e.g. HDR10+, Atmos, preferred groups). The score is used for ranking and for upgrades.
- Sensible presets ship by default ("Good 1080p", "Best 4K", "Lossless music", "Space saver").

### FR-7 Embedded torrent engine [v1]
- Engine: **[librqbit](https://github.com/ikatson/rqbit)**, a Rust BitTorrent library with built-in sequential/streaming reads, DHT, magnet links, session persistence. It is embedded in process with no external daemon.
- The web UI shows a **Downloads** view: active, queued, seeding, completed and failed tasks; speed, peers, ratio, ETA; pause/resume/remove; priority.
- Settings: speed limits and schedule, seeding rules (ratio/time, per indexer), listening port (UPnP/NAT-PMP mapped automatically), **network interface/proxy binding** (VPN kill-switch behavior: no traffic if the bound interface is down), encryption.
- Private torrents: DHT/PEX/LSD are disabled when the private flag is set.

### FR-8 External download clients [v1]
- Torrent: **qBittorrent**, **Transmission**, **Deluge**.
- Usenet: **SABnzbd**, **NZBGet** (indexers via Newznab, through an addon or direct configuration).
- External tasks are listed in the same Downloads view as embedded ones, with the same import flow (remote path mapping supported).
- A built-in NNTP downloader is **[later]**.

### FR-9 Calendar [v1]
- **My calendar**: upcoming episodes, movie releases (cinema, digital, physical) and album releases for monitored items, with status (aired / downloaded / missing).
- **Discover calendar**: upcoming releases from metadata providers (TMDB upcoming, airing today, MusicBrainz new releases), filterable by genre, network and type. Users add or monitor items straight from the calendar.
- Month, week and agenda views. iCal feed export per user (tokenized URL).

### FR-10 Metadata [v1]
| Provider | Use | Notes |
|---|---|---|
| **TMDB** | Movies, TV, people, images, release dates | Free API key. Default for video. |
| **TVDB** | TV episode ordering (absolute, DVD) | Optional. Requires the user's own subscription/key. |
| **MusicBrainz** + **Cover Art Archive** | Artists, albums, tracks, covers | Free, rate-limited (1 req/s). |
| **fanart.tv** | Logos, clearart, backgrounds | Optional key. |
| Local NFO / embedded tags | Overrides | Read and write (NFO export). |

- Manual fix-up: re-match, edit fields, lock fields, choose poster or background.
- Images are cached locally and resized on demand (WebP/AVIF).
- Cast and crew (TMDB, TVmaze, optional TheTVDB), with people pages listing what each person appears in on the server.
- Scores: TMDB and TVmaze by default; IMDb, Rotten Tomatoes and Metacritic with an optional OMDb key.
- Refresh per item, per library or everything, either filling in missing info or replacing all of it; matches are always kept.

### FR-11 Renaming and organization [v1]
- Token-based naming templates, *arr compatible (e.g. `{Series Title} ({Year})/Season {season:00}/{Series Title} - S{season:00}E{episode:00} - {Episode Title} [{Quality Full}]`).
- Folder structures per type: Movies `Title (Year)/`, TV `Show/Season NN/`, Music `Artist/Album (Year)/NN - Track`.
- Applies to new imports automatically. For existing libraries: **dry-run preview** (old → new diff), then apply, with an undo log.
- Import mode: hardlink (default when on the same filesystem, so torrents keep seeding), move, or copy. Extra files (subtitles, NFO) move with the media.

### FR-12 Compression on request [v1]
- Clients may request a maximum bitrate or a preset (Original / 20 / 8 / 4 / 2 / 0.7 Mbps). The server transcodes (FR-4), or picks a smaller existing version when one exists.
- Default for remote connections: automatic, based on measured throughput.

### FR-13 Client API [v1]
- Covered by FR-1. Auth: device tokens (FR-15). The same API is reachable over LAN HTTP(S) and over iroh (§9).
- **Subsonic compatibility layer** for third-party music apps (Symfonium, Feishin, Tempo, DSub, Amperfy…): the Subsonic API 1.16.1 with OpenSubsonic at `/rest`, everyday music only (browse, search, stream or convert, covers, lyrics, stars, ratings, plays, playlists, play queue). Apps sign in with a per-person app password made in Settings, never the account password. LAN HTTP(S) only (or the person's own reverse proxy), not over iroh.

### FR-14 Subtitles [v1]
- Search and download from **OpenSubtitles** (REST API; user-provided account for higher quotas), matched by file hash and then by title/episode.
- Automatic search for wanted languages (language profile) after import.
- Embedded tracks are extracted to WebVTT for web and TV players. They are burned in when the client cannot render them (PGS/ASS on limited clients).
- Additional providers can be added through the addon `subtitles` resource.
- Song lyrics: read from an `.lrc`/`.txt` beside the song or its tags; when it has none, opening Lyrics in the full player downloads them from **LRCLIB** (no key), kept where the library keeps artwork (beside the song, or the server's data folder).

### FR-15 Users and multi-user state [v1]
- Local accounts (owner, admin, user) and friend accounts (remote, via invite). Every account has a global `uid`; a person is identified across servers by (home server key, uid). See [architecture/federation.md](architecture/federation.md).
- Invite links: single use, expiring, carrying a role and library grants. People at home create a local account from the link; friends on another Lithium server redeem it from their own server (M5).
- Per user: profile photo, optional email, watched state, resume position, ratings, watchlist, continue watching, Advanced toggle, audio and subtitle language preferences.
- Permissions: library access (per library or per person), can download/request, can manage, max content rating (kids profiles: titles above the age, or unrated, are hidden on every path), max remote bitrate.
- Content ratings come from TMDB (movies, and shows by TVDB/IMDb id) or are set by hand by an admin.
- Profile switching on shared devices: see FR-18.

### FR-16 Enhance existing media [v1]
- For items in the library with a quality below the profile cutoff, or a better custom-format score available, the server can search for upgrades.
- Modes: off / notify only / automatic. An upgrade replaces the file through the normal import flow and keeps watch state.
- Also works for media imported from existing libraries with no download history.

### FR-17 Notifications [v1]
- The server tells people what happens (a request decided or available, a new episode of a show they follow, new titles, something shared with them; for admins: new requests, downloads done or failed, server problems, updates), with no app open.
- Each person picks what they get and where: Telegram, Discord, Slack, WhatsApp, email (through the server's SMTP), ntfy, a webhook, or their device; per-channel overrides and a test.
- WhatsApp sends from a spare number an admin links to the server, the way WhatsApp Web is linked (a QR code or a pairing code; the session kept in the data folder): a person's WhatsApp channel is their phone number, a server channel one of the linked number's groups. Built in, no extra service; text only. It's an unofficial client, so the number may be blocked by WhatsApp: a spare one, never someone's own.
- The server has channels of its own, managed by admins (e.g. a public Telegram channel, an admins' Discord): each carries the notifications and libraries chosen for it, never personal notices (requests are announced without who asked).
- Channel secrets are sealed on the server and never sent back.

### FR-18 Profiles of an account [v1]
- Only accounts sign in to servers. An account holds profiles for the people it shares a screen with (family, kids): each has its own play state, settings, optional PIN, age limit, request right and libraries, but no password and no device of its own.
- A profile never gets more than its holder: its age limit, request right, downloads and libraries are capped by the holder's.
- Profiles follow their holder to every server the holder uses (synced with the rest of the person's data, same uid everywhere). Their libraries are chosen per server.
- A "Who's watching?" screen lists the holder and their profiles; opening one checks its PIN and replaces the device session on each server.
- Server admins see profiles under their holder ("Profile of …"); removing an account removes its profiles.

### FR-19 Web radio [v1]
- A **Radio** library holds web radio stations: no folders, never scanned. Everyone with the library listens; owners and admins add, edit and remove stations.
- Stations come from a station directory (Radio Browser by default, its address a setting) or are entered by hand (name and stream address; a `.pls`/`.m3u` playlist is resolved to its stream). A station's stream must answer before it's kept.
- A station plays straight from its stream in the music player, live: no time, no seeking, no progress, no crossfade; next and previous move between the library's stations.

---

## 6. Addon system

The core stays **content-neutral**. Everything that points at specific content sources is an addon installed by the user, following Stremio's model.

### 6.1 Protocol
- Addons are **HTTP services** that expose `GET /manifest.json` and resource endpoints. They run out of process and can be written in any language. They can run locally (e.g. a Docker container or a sidecar) or remotely.
- The manifest declares: `id`, `version`, `name`, `description`, `resources`, `types`, `idPrefixes`, `config` schema (rendered as a form in the web UI), `behaviorHints`.
- Resources:

| Resource | Purpose |
|---|---|
| `catalog` | Browsable lists (e.g. "Trending") |
| `meta` | Extra metadata for items |
| `stream` | Playable sources for an item (HTTP URL, magnet/infohash, external) |
| `subtitles` | Subtitle tracks for an item |
| `indexer` | Release search + RSS (Torznab/Newznab-like semantics) for monitoring |
| `downloader` | Remote download/caching services (e.g. debrid) |

- Installation by URL or `lithium://addon?url=` link. Addons are listed and configured in the web UI (Settings → Addons).
- Where possible the protocol stays compatible with Stremio addons for the `catalog`/`meta`/`stream`/`subtitles` resources, so the existing ecosystem works.

### 6.2 Built-in generic connectors (protocols only, content-neutral)
- **Torznab / Newznab** clients: the user enters their own indexer URL and key (e.g. their own Prowlarr/Jackett, or a private tracker's API).
- **Cardigann** engine: runs the YAML site definitions Jackett and Prowlarr use, so sites are added from a list in Settings → Indexers with no indexer proxy to install. The admin adds, changes and removes the definitions sources (each a link to a folder of definitions); there is no default, and none is suggested.
- These are protocols, like the *arr apps support them. No indexer definitions, definitions sources or URLs ship with the core.

### 6.3 Expected first-party-optional and community addons
- Debrid addons (Real-Debrid, AllDebrid, …), maintained **outside** the core repository.

### 6.4 Later
- Sandboxed **WASM addons** (extism) running in process, for lighter installs. **[later]**

---

## 7. Web UI requirements (server UI)

Stack: Nuxt 4 (SPA/static), shadcn-vue, Tailwind CSS v4. Served by `lithium-server`.

| # | Area | Requirements |
|---|---|---|
| W1 | **Libraries** | Create, edit and delete libraries; choose type, sources, naming template, profile, scan schedule. |
| W2 | **Sources** | Create, edit and delete local, SMB/NFS, torrent and external sources; connection test; free-space display. |
| W3 | **Users** | Create, edit and delete users; roles, per-library access, parental limits, remote bitrate cap, invite friends (link/QR). |
| W4 | **Sharing** | Manage shared libraries per friend; revoke access; view active remote sessions. Linked servers: two servers linked with one code, each admin picking the libraries the other sees (streams and bitrate limits, whether files may be downloaded, activity) and where the other's show inside their own. Admins download what they lack, named as an import. |
| W5 | **Library management** | Metadata fix-up (FR-10), rename preview/apply (FR-11), monitoring status, missing/wanted lists, upgrade candidates (FR-16). |
| W6 | **Activity & downloads** | Downloads/tasks view (FR-7/FR-8), queue, history, blocklist, import issues. Live playback sessions with transcode reasons. |
| W7 | **Calendar** | FR-9. |
| W8 | **Settings** | Profiles, indexers, download clients, addons, metadata keys, subtitles, networking/remote access, transcoding, backups. |
| W9 | **System** | Health checks, logs, tasks/scheduler, updates, storage. |

Cross-cutting UI requirements:
- **Simple by default.** First run is a wizard: name the server → add a library folder → (optional) enable downloads → done. Advanced fields are hidden behind a per-user **Advanced** toggle.
- **TV-usable (G13).** Spatial navigation (D-pad / arrow keys), large visible focus states, a 10-foot layout under a `tv` breakpoint or `?tv=1`, no hover-only affordances, on-screen-keyboard-friendly inputs.
- Accessibility: WCAG 2.2 AA, keyboard complete, `prefers-reduced-motion`.
- Real-time: WebSocket-driven progress (scans, downloads, imports).
- Design: follows `PRODUCT.md` / `DESIGN.md` (impeccable, §13).

---

## 8. Client app requirements

### 8.1 Targets

| Target | Runtime | Video player | Phase |
|---|---|---|---|
| Apple TV (tvOS) | React Native (`react-native-tvos`, Expo) | AVPlayer (`react-native-video`) | v1 |
| Android TV / Google TV | React Native (`react-native-tvos`, Expo) | ExoPlayer/Media3 (`react-native-video`) | v1 |
| macOS / Windows / Linux | react-native-web inside **Tauri 2** | libmpv (Tauri plugin), with an HTML5/hls.js fallback | v1 |
| iOS / Android phones and tablets | The web UI's phone layout (bottom tabs, full-screen music player) in a Capacitor shell | the web player (Android: ExoPlayer for video); iPhone: Live Activities (Dynamic Island) via a native widget extension **[later]** | in progress: `apps/ios`, and the Android TV APK on phones (`openspec/changes/phone-apps`) |
| Web (browser) | react-native-web | hls.js | later |
| Fire TV, LG webOS, Samsung Tizen | Fire TV via the Android TV build; webOS/Tizen via the web build | — | later |

**Why this stack:** tvOS has no web view, so a pure web or Tauri app cannot reach Apple TV. React Native with `react-native-tvos` is the only mature single-codebase option that covers tvOS and Android TV natively with focus/D-pad support. React Native for Web inside Tauri covers the desktops with the same components and gives a native shell that can bundle the embedded server (G10). Flutter has no official tvOS support.

### 8.2 Features
- **Home:** Continue watching, Next up, Recently added, library shelves, addon catalogs.
- **Browse/search:** per library, filters, unified search (FR-2), "add/monitor" for users with permission.
- **Detail pages:** artwork, cast, seasons/episodes, versions/sources, trailers, watch state.
- **Player:** direct play / HLS, audio and subtitle track selection, subtitle search (FR-14), quality selector (FR-12), skip intro/credits **[later]**, next-episode autoplay, resume.
- **Music:** artists/albums/playlists, background playback (desktop), queue, gapless.
- **Users:** profile picker, PIN.
- **Server picker:** LAN discovery (mDNS), invites (link/QR), manual address.

### 8.3 First-run flow (G10)
1. **"Where is your Lithium server?"**
   - *On this computer* (desktop only): start the embedded server, open the setup wizard.
   - *On another device*: discovered servers list / scan QR / paste invite link.
2. Sign in or pick a profile → home.

### 8.4 Server UI inside the app (G12)
- **Desktop / Android TV:** the Nuxt web UI opens in an embedded web view (Tauri webview / Android `WebView`). Auth is handed over with a short-lived token, so no second login.
- **tvOS (no web view):** a native "Server settings" screen with the essentials (libraries rescan, user switch, downloads status), plus a **"Manage on another device"** QR code that opens the web UI on a phone or computer, already authenticated.

### 8.5 Non-functional
- 60 fps focus navigation on mid-range TV hardware. Lists are virtualized. Images are loaded progressively.
- Offline-tolerant: cached home and metadata; clear errors when the server is unreachable.
- Shared code: one TS package for the API client, state and theming (`packages/*`).

---

## 9. Networking, discovery and remote access

| Concern | Solution |
|---|---|
| LAN discovery (G9) | **mDNS/DNS-SD** (`_lithium._tcp`), with a UDP broadcast fallback. |
| Remote access (G7, G8) | **[iroh](https://iroh.computer)**: QUIC peer-to-peer connections dialed by server **NodeID** (public key), with NAT hole punching and a fallback to public relay servers (n0 public relays by default; self-hostable relay configurable). No port forwarding needed. |
| Port mapping (optimization) | UPnP-IGD / NAT-PMP / PCP for direct inbound connections when the router allows it. |
| Sharing with friends (G8) | The owner invites a **person**. The link (or QR) carries the server key (or public name) and a one-time code. The friend's **home server** redeems it over iroh and receives a token for a remote account with the granted libraries. The friend's apps list such connections from their home server and connect directly. See [architecture/federation.md](architecture/federation.md). |
| Linked servers | The owner links **their server** with a friend's. The friend's libraries, music included, join their own libraries (merged by TMDB id, albums by their songs); their people play them with no invite, and their watch history stays at home. Streams come from the friend's server directly, or through their own. See [architecture/federation.md](architecture/federation.md#linked-servers). |
| Public name (G8) | Optional: the owner's own domain, proven by the DNS TXT record `_lithium.<domain>` = `lithium=1 key=<server key>`. No central directory. |
| Transport security | iroh connections are end-to-end encrypted (QUIC/TLS 1.3 with keys pinned to the NodeID). LAN HTTP can upgrade to HTTPS with a self-signed certificate pinned via mDNS TXT record or pairing. |
| Web UI remote access | Through the app (iroh tunnel). Optional user-provided reverse proxy / domain for browsers. |

No central Lithium service exists. Relays only forward encrypted traffic they cannot read.

---

## 10. Security and legal

- **Auth:** local accounts, Argon2id password hashing. Remote (friend) accounts have no password and are always role `user`. The server's Ed25519 key (`identity.key`, mode 0600) is its identity and must be backed up. Per-device revocable tokens. Optional PIN profiles. Rate limiting on auth endpoints.
- **Authorization:** role + per-library ACLs, enforced server side on every endpoint and every stream URL (signed, short-lived stream tokens).
- **Secrets:** indexer/client credentials are encrypted at rest (key derived from a server secret). They are never returned to the UI in clear text.
- **Torrent safety:** interface/proxy binding with kill-switch behavior (FR-7). Private-tracker compliance.
- **Legal posture:** the core is content-neutral: it ships no indexers, tracker definitions, debrid integrations or content catalogs. Addons are installed by the user. The UI shows a disclaimer when an addon is installed. Documentation recommends legal use (own media, public-domain and Creative Commons content, legitimately licensed sources).
- **Licenses:** FFmpeg is used as a separate process: Lithium ships and downloads only its own LGPL build (no x264/x265; OpenH264 for software H.264), with the LGPL text, the build flags and the source address. Anyone can point the server at their own FFmpeg (`--ffmpeg`, `--ffprobe`). Lithium is licensed Apache-2.0.

---

## 11. Technology stack

### 11.1 Server — Rust ✅
Rust is a **good choice** for this server:
- Performance and low memory use for always-on, NAS-class hardware.
- Memory safety for a network-exposed service that parses untrusted input (files, torrents, HTTP).
- A strong ecosystem for exactly these needs: **librqbit** (torrent with streaming), **iroh** (p2p), axum/tokio (async HTTP), sqlx, mdns-sd, symphonia/lofty (audio tags).
- A single static binary, easy to embed as a Tauri sidecar.

Trade-off: slower iteration than Go/TS. This is mitigated with a modular crate layout and compile-time-checked SQL.

| Concern | Choice |
|---|---|
| HTTP / WS | axum + tokio, tower middleware |
| OpenAPI | utoipa |
| DB | SQLite via sqlx (WAL mode); Postgres optional **[later]** |
| Torrent | librqbit |
| P2P | iroh |
| Media probe / transcode | FFmpeg / ffprobe 9.1: Lithium's LGPL build (VideoToolbox, VAAPI, NVENC; OpenH264 and libwebp), bundled next to the server, downloaded (SHA-256 pinned) when missing; driven as a child process (`scripts/ffmpeg/build.sh`) |
| Discovery | mdns-sd; igd-next / NAT-PMP for port mapping |
| Jobs | in-process scheduler (tokio) with persisted job table |
| Logging | tracing + tracing-subscriber (JSON + pretty) |

### 11.2 Server web UI
Nuxt 4 (SPA/static generation), Vue 3, **shadcn-vue**, Tailwind CSS v4, VueUse, Pinia (if needed), a generated typed API client. Spatial-navigation library for TV mode.

### 11.3 Client apps
Expo (React Native) with `react-native-tvos`; `react-native-web` for desktop inside **Tauri 2** (Rust shell, sidecar for the embedded server, libmpv plugin). `react-native-video` (AVPlayer/ExoPlayer). Shared TS packages with the web UI where it makes sense (API client, design tokens).

### 11.4 Tooling
pnpm workspaces + Turborepo; Cargo workspace; Biome or ESLint + Prettier for TS; rustfmt + clippy; Vitest, Playwright (web UI), cargo-nextest; GitHub Actions CI; Docker image for the server.

---

## 12. Monorepo structure

```
lithium/
├── apps/
│   ├── web/                # React web UI (served by the server; base of every app)
│   ├── desktop/            # Tauri shell (macOS, Windows, Linux) + bundled server
│   ├── android/            # Capacitor shell (Android TV, Google TV, Fire TV) + ExoPlayer
│   ├── tizen/ webos/ xbox/ # TV and console shells around the web UI
│   └── appletv/            # Expo RN tvOS app mirroring the web UI's TV mode
├── crates/
│   └── lithium-server/     # Rust server binary (split into more crates as it grows)
├── packages/
│   ├── core/               # Logic shared by web and Apple TV
│   ├── api-client/         # Generated TS client from OpenAPI
│   └── tokens/             # Shared design tokens
├── docs/                   # PRD, architecture notes
├── openspec/               # Specs and change proposals (project status)
├── PRODUCT.md / DESIGN.md  # impeccable design context
└── AGENTS.md               # Contributor + AI agent conventions
```

---

## 13. Quality and workflow

- **Design:** [impeccable](https://impeccable.style/). `PRODUCT.md` (users, purpose, accessibility) and `DESIGN.md` (visual system) are the design source of truth. Every UI change is checked with `/impeccable audit` and `/impeccable polish`.
- **Clean code:** [ponytail](https://github.com/DietrichGebert/ponytail). Write the least code the task needs. Never cut validation, error handling, security or accessibility. Test logic that branches, loops, parses or touches security. Mark deliberate shortcuts with `shortcut:` comments.
- **Project status:** [OpenSpec](https://github.com/Fission-AI/OpenSpec). One change proposal per feature (`/opsx:propose`), implemented with `/opsx:apply`, archived into `openspec/specs/` when done. Specs are the living description of the system.
- **Git:** Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:`). One commit per coherent fix or feature. `main` is always releasable.
- **CI:** `cargo fmt --check`, `cargo clippy -D warnings`, `cargo nextest`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, Playwright smoke tests for the web UI.

---

## 14. Roadmap

| Milestone | Content |
|---|---|
| **M0 — Bootstrap** | Monorepo, openspec, CI, PRD. |
| **M1 — Foundation** | Server skeleton (axum, SQLite, auth, users), local sources, library scan + TMDB/MusicBrainz metadata, direct-play streaming, web UI shell with first-run wizard and libraries/sources/users CRUD, mDNS. |
| **M2 — Apps** | Expo + react-native-tvos app (Android TV, tvOS), Tauri desktop shell with embedded server; browse, detail, player, resume/watched state. |
| **M3 — Acquisition** | Monitoring, profiles, Torznab/Newznab connectors, embedded librqbit engine + Downloads view, import + renaming (incl. existing libraries). |
| **M4 — Streaming+** | FFmpeg direct stream/transcode with HW accel, compression presets, torrent streaming, OpenSubtitles, calendar. |
| **M5 — Remote & sharing** | iroh remote access, invites, friend accounts, shared libraries, UPnP/NAT-PMP. |
| **M6 — Ecosystem** | Addon protocol + addon manager, external download clients (qBittorrent, Transmission, Deluge, SABnzbd, NZBGet), enhance/upgrades, SMB native client. |
| **Later** | Phone apps (on iPhone, a proper Dynamic Island and lock screen integration through Live Activities: what plays with its poster, progress and controls; downloads and offline copies in progress; a cast session to a TV), browser client, WASM addons, built-in NNTP, intro/credit detection, Postgres, webOS/Tizen. |

---

## 15. Open questions and risks

| # | Topic | Notes |
|---|---|---|
| Q1 | ~~Project license~~ | **Decided (2026-12-06): Apache-2.0**, replacing FSL-1.1-ALv2 (and AGPL-3.0-or-later before it; earlier releases keep their license): forks are welcome, and an OSI license lets a fiscal host such as Open Source Collective take donations. Name and logo protected by the trademark policy; contributions come under the license itself (its section 5). Compatible with librqbit (Apache-2.0), iroh (MIT/Apache-2.0) and FFmpeg run as a separate LGPL build. |
| Q2 | **TVDB** | The v4 API requires a paid key for commercial use. TMDB stays the default; TVDB is user-key optional. |
| R1 | **tvOS codec limits** | AVPlayer lacks MKV, DTS, ASS/PGS. Direct stream/transcode (FR-4) and subtitle burn-in must handle this from M2. |
| R2 | **react-native-web on desktop** | Performance and desktop UX (mouse, window sizes) need validation in an early M2 spike. Fallback: a dedicated desktop UI layer within the same repo. |
| R3 | **libmpv in Tauri** | Plugin maturity on Windows/Linux. Fallback: an HTML5 player with server-side direct stream to HLS. |
| R4 | **Legal exposure** | Torrent streaming and indexers are lawful technologies, but misuse is common. Keep the core content-neutral (§6, §10). Ship no definitions. |
| R5 | **iroh public relays** | They depend on n0's free relays. A self-hosted relay option and direct connections (UPnP) reduce this dependency. |
| R6 | **Scope** | This replaces 5+ mature products. The milestones are strictly ordered, and each must ship usable value. |

---

## 16. Glossary

| Term | Meaning |
|---|---|
| *arr | Sonarr (TV), Radarr (movies), Lidarr (music): monitoring/acquisition tools Lithium replaces. |
| Source | A place media is read from or written to (folder, share, torrent, addon). |
| Profile | Rules for which releases are acceptable and preferred. |
| Custom format | Scoring rule applied to release attributes. |
| Direct play / stream / transcode | Original file / remuxed container / re-encoded media. |
| Addon | Out-of-process HTTP service extending catalogs, streams, subtitles, indexers or downloaders. |
| iroh | Rust p2p QUIC library providing dial-by-key, hole punching and relays. |
| NodeID | Public key identifying a Lithium server on the iroh network. |

---

## Appendix A — Traceability

| Original request | Covered in |
|---|---|
| Server 1 Serve media library | FR-1 |
| Server 2 Search local + trackers | FR-2, §6 |
| Server 3 Multiple sources | FR-3 |
| Server 4 Stream incl. torrent | FR-4 |
| Server 5 Monitor + download | FR-5 |
| Server 6 Profiles | FR-6 |
| Server 7 Integrated torrent backend | FR-7 (librqbit) |
| Server 8 Alternative download clients | FR-8 |
| Server 9 Calendar | FR-9 |
| Server 10 Metadata | FR-10 |
| Server 11 Renaming | FR-11 |
| Server 12 Compression | FR-12, FR-4 |
| Server 13 Client API | FR-13, FR-1 |
| Server 14 Subtitles | FR-14 |
| Server 15 Multi-user | FR-15 |
| Server 16 Enhance | FR-16 |
| Web UI 1–5 | §7 W1–W5 |
| Apps, one codebase | §8, §11.3 |
| Goals 1–13 | §3, with references to §5–§9 |
| Stack (Rust, Nuxt/shadcn/Tailwind, one client codebase, targets) | §11 |
| impeccable, ponytail | §13 |
| Monorepo, git, openspec | §12, §13 |
| Legal base app, debrid as plugin | §1.3, §6, §10 |
