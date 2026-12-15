# lithium-server

The Lithium server: library, monitoring, torrent engine, streaming and API. Requirements: [PRD §5](../../docs/PRD.md#5-server-requirements-lithium-server).

## Run

```sh
cargo run -p lithium-server
```

No configuration is needed. The server listens on `0.0.0.0:8730` and stores its data in the per-OS data directory:

| OS | Data directory |
|---|---|
| macOS | `~/Library/Application Support/Lithium` |
| Linux | `$XDG_DATA_HOME/lithium` (default `~/.local/share/lithium`) |
| Windows | `%APPDATA%\Lithium` |

Check that it runs:

```sh
curl http://localhost:8730/api/v1/health
```

## Configuration

Every setting is optional. Sources, from lowest to highest precedence:

1. built-in defaults;
2. the config file: `lithium.toml` in the data directory, or the file given by `--config` / `LITHIUM_CONFIG`;
3. environment variables;
4. command-line flags.

| File key | Env variable | Flag | Default |
|---|---|---|---|
| `data_dir` | `LITHIUM_DATA_DIR` | `--data-dir` | per-OS directory (above) |
| `host` | `LITHIUM_HOST` | `--host` | `0.0.0.0` |
| `port` | `LITHIUM_PORT` | `--port` | `8730` |
| `ui_dir` | `LITHIUM_UI_DIR` | `--ui-dir` | none (web UI disabled) |
| `log` | `LITHIUM_LOG` | `--log` | `info` (an [env-filter](https://docs.rs/tracing-subscriber/latest/tracing_subscriber/filter/struct.EnvFilter.html) string) |
| `log_format` | `LITHIUM_LOG_FORMAT` | `--log-format` | `pretty` (or `json`) |
| `ffprobe` | `LITHIUM_FFPROBE` | `--ffprobe` | `ffprobe` (found on `PATH`) |
| `discovery` | `LITHIUM_DISCOVERY` | `--discovery` | `true` (advertise on the local network) |
| `ffmpeg` | `LITHIUM_FFMPEG` | `--ffmpeg` | `ffmpeg` (found on `PATH`) |
| `hardware_acceleration` | `LITHIUM_HARDWARE_ACCELERATION` | `--hardware-acceleration` | `auto` (or `none`) |
| `max_transcodes` | `LITHIUM_MAX_TRANSCODES` | `--max-transcodes` | `4` |
| — | `LITHIUM_CONFIG` | `--config` | `<data dir>/lithium.toml` |
| — | `LITHIUM_DLNA_RENDERERS` | — | none: DLNA renderer description URLs (comma-separated) added at start without SSDP, for tests; naming any lets the server talk to loopback renderers |

Example `lithium.toml`:

```toml
port = 8731
log_format = "json"
```

Unknown keys and wrong value types are rejected at startup, with the file name and line.

## Authentication

Every endpoint requires a signed-in session except `GET /api/v1/health`, `GET /api/v1/openapi.json`, `/api/v1/setup`, `POST /api/v1/auth/login`, `/api/v1/join/{code}` (invites) and `GET /api/v1/resolve`.

On first start, create the owner account. This works only while no account exists:

```sh
curl -X POST http://localhost:8730/api/v1/setup \
  -H 'Content-Type: application/json' \
  -d '{"username": "me", "display_name": "Me", "password": "a long password"}'
```

The response contains a device `token`. Send it on every request:

```sh
curl http://localhost:8730/api/v1/me -H "Authorization: Bearer $TOKEN"
```

Later sign-ins use `POST /api/v1/auth/login` with `username`, `password` and an optional `device_name`. Browsers also receive an HttpOnly session cookie, so the web UI and its WebSocket need no token handling.

- **Tokens** are revocable per device (`GET /api/v1/me/devices`, `DELETE /api/v1/me/devices/{id}`), or all at once except the current one (`DELETE /api/v1/me/devices`).
  - Changing a password signs out the account's other devices.
  - Without a `device_name`, a session is named from the User-Agent ("Chrome on macOS").
  - Signing in again from a browser that still holds a session for the same account replaces that session.
  - Sessions unused for 90 days expire.
- **Roles:** `owner` (exactly one, created by setup, cannot be deleted or demoted), `admin` (manages accounts at `/api/v1/users`), `user`.
- **Throttling:** after 10 failed sign-ins for a username within 15 minutes, sign-in for that username returns `429` until the window ends.
- **Account kinds:** every account has a global `uid`. `local` accounts sign in with a password. `remote` accounts belong to people whose home is another Lithium server (created by friend invites in M5); they have no password and are always role `user`. See [docs/architecture/federation.md](../../docs/architecture/federation.md).
- **Profiles:** `PATCH /api/v1/me` (or `/api/v1/users/{id}` for admins) sets `email` (optional, unique, stored only), `audio_language` (ISO 639-2; the server plays that track when the client names none), `subtitle_mode` (`off`, `forced`, `always`) and `subtitle_language`. An empty string clears a field. A photo is sent as the raw body of `PUT /api/v1/me/avatar` (JPEG, PNG or WebP, up to 10 MB); the server stores a 512 px square JPEG in the database and returns its versioned `avatar_url` with the user.
- **Roles and library access:** admins see every library and manage the server; `user` accounts see the libraries granted to them, set per library (`/api/v1/libraries/{id}/access`) or per person (`GET, PUT /api/v1/users/{id}/libraries`).
- **Shared screens:** with a PIN (`PUT /api/v1/me/pin` with the password, or set by an admin), a person appears in `GET /api/v1/profiles`, and a signed-in device can switch to them with `POST /api/v1/auth/switch` and the PIN. The device's previous session ends. Wrong PINs are throttled like sign-ins. People without a PIN can only be reached by signing in.
- **Kids profiles:** admins give a `user` account a `max_age` (0 to 21) with `PATCH /api/v1/users/{id}`. In movies and shows libraries, that account then sees only titles rated at or below it, everywhere (lists, details, images, files, playback, continue watching, library cards); unrated titles are hidden. Seasons and episodes follow their show; music and other libraries follow library access only. Kids profiles appear on the profile switcher without a PIN.
- **Invites:** `POST /api/v1/invites` (admins) with a role, `library_ids` and `expires_in_days` (1–30, default 7) returns a single-use `code` once. The person opens `/join/<code>` in the web UI, or calls `POST /api/v1/join/{code}` with a username, display name and password, and is signed in with those grants. `GET /api/v1/invites` lists pending invites; `DELETE /api/v1/invites/{id}` revokes one.

## Your own artwork and .nfo files

Artwork and info kept next to the media are read at every scan and always win over providers. They are only ever read; nothing is written into library folders.

- **Artwork** uses Kodi/Jellyfin names (case-insensitive, `jpg`, `jpeg`, `png` or `webp`):
  - Movies: `<name>-poster`, `<name>-fanart`. In a folder holding only that movie, also `poster`, `folder`, `cover`, `fanart` and `backdrop`.
  - Shows: `poster`, `folder`, `fanart`.
  - Seasons: `seasonNN-poster` in the show folder, or `poster` in the season folder.
  - Episodes: `<name>-thumb`.
  - Albums: `cover`, `folder`, `front`, or the picture embedded in the first track.
  - Artists: `artist`, `folder`, `fanart`.
- No provider image is downloaded where a local one exists. Resized copies go to the server cache.
- **`.nfo` files:** `<name>.nfo` or `movie.nfo`, `tvshow.nfo`, and episode `<name>.nfo`, in Kodi format, including tinyMediaManager's.
  - Their TMDB, IMDb or TVDB ids match items exactly, without a title search.
  - Their title, plot, genres, certification, cast and scores win over providers.
  - Items no provider knows keep the NFO's info (`metadata_status` `local`), even without a TMDB key.
  - Editing a file is picked up at the next scan.

## Where artwork is kept

Each library chooses, with `PATCH /api/v1/libraries/{id}` or the library's Edit dialog in the web UI:

- **`artwork_storage`:**
  - `cache` (default): the server's data folder.
  - `media`: next to the media, as `poster.jpg`, `fanart.jpg`, `seasonNN-poster.jpg`, `<name>-thumb.jpg` and `cover.jpg`. Only written where no file exists.
  - `none`: fetched from the provider when shown, kept in a 200 MB memory cache.
- **`artwork_quality`:** 40–100, default 85. Stored artwork is re-encoded as JPEG and capped at 1000 px wide for posters and covers, 1920 px for backdrops and 960 px for thumbs. A TMDB poster drops from 1–3 MB to about 200 KB with no visible difference. `null` keeps the originals.
- **`write_nfo`:** writes Kodi `.nfo` files where none exists.

Changing a setting moves existing artwork in the background ("Moving artwork · N left", `artwork.progress` events). It resumes after a restart, reuses copies when they are good enough, and downloads originals again otherwise. Choosing `media` or `write_nfo` first checks that every folder is writable (`400` otherwise).

**Your files are safe.** Every file Lithium writes into a library folder is recorded with its hash. Only those files, and only while unchanged, are ever replaced or removed. A written file you edit becomes yours. Deleting a library with `?remove_written_files=true` removes Lithium's unchanged files too.

## Details, cast and scores

For matched movies and shows the metadata agent also fetches runtime, tagline, studios or networks, scores, and cast and crew:

| Source | Needs | Adds |
|---|---|---|
| TMDB | the TMDB key | movies and shows: score, cast with photos, directors, writers, creators, age rating, runtime, tagline, studios |
| TVmaze | nothing | shows: score, cast with photos, network |
| TheTVDB | optional key and subscriber PIN | shows: cast, age rating (TVDB has no audience score) |
| OMDb | optional key (1,000 titles a day on the free tier) | IMDb, Rotten Tomatoes and Metacritic scores |

Keys are set in Settings → Posters and info (`PUT /api/v1/settings/metadata`) and are write-only. Saving a key fetches details again for everything matched. When OMDb refuses the key or the day's limit is reached, it pauses for 24 hours. Each person is stored once (`GET /api/v1/people/{id}` lists their titles you can see); their photo is downloaded the first time it's viewed.

**Refresh** (admins): `POST /api/v1/items/{id}/metadata/refresh`, `/api/v1/libraries/{id}/metadata/refresh` or `/api/v1/metadata/refresh`, with `?mode=missing` (default: search unmatched items again and fetch only what's absent) or `?mode=replace` (fetch everything again, artwork included). Both keep matches: matched items are fetched by their provider id, never searched by title. Library stats report `metadata_refreshing`, and `metadata.progress` events count down.

## Indexers and release search

Lithium ships no indexer definitions. Add the Torznab (torrents) or Newznab (Usenet) feeds you already use, for example from Prowlarr or Jackett, in Settings → Indexers or with `POST /api/v1/indexers` (`name`, `kind`, `url`, `api_key`).
- Keys are write-only.
- Each indexer is tested on save (`t=caps`); `POST /api/v1/indexers/{id}/test` checks it again.
- `GET /api/v1/releases/search` queries every enabled indexer in parallel:
  - by text (`q`), or by `kind=movie&imdb=`/`tmdb=`, or `kind=show&tvdb=&season=&episode=`;
  - ids are used when the indexer supports them, with text fallbacks;
  - results are de-duplicated by info hash;
  - an indexer that fails or takes more than 20 s only records its error.
- Release names are parsed: resolution, source, codec, HDR, audio, languages, group, proper/repack, season and episodes.

## Quality profiles

A profile says what to grab, and is set in Settings → Quality or `/api/v1/quality-profiles`:
- allowed qualities, from CAM up to 2160p Remux (`GET /api/v1/qualities`);
- a cutoff, after which upgrades stop;
- accepted audio languages (MULTi always counts);
- size limits in MB per hour of runtime;
- minimum seeders;
- preferred words with points, and rejected words.

Three defaults ship: "Any HD", "1080p" and "4K". Each library has a default profile (`quality_profile_id`), and a profile in use can't be removed. `GET /api/v1/releases/search?profile=<id>` returns each release's decision, accepted or rejected with plain reasons, best first.

## Wanted movies and shows

Add what you want, and Lithium finds and downloads it (Wanted page, `/api/v1/wanted`):
- Find titles with `GET /api/v1/discover/search?kind=movie|show&q=`: movies from TMDB (needs the TMDB key), shows from TVmaze.
- `POST /api/v1/wanted` adds one to a library.
  - Shows get every episode (`monitor: all`), only new ones (`future`), or none; each episode can be toggled.
  - Specials are only fetched when ticked by hand.
- Each movie and episode is *missing*, *downloading*, *available* or *upgradable*:
  - this comes from your library, matching items by TMDB or TVmaze id;
  - the file's quality is read from its name;
  - upgradable means it is in the library below the profile's cutoff;
  - a file whose name doesn't tell its quality counts as available, so it is never replaced blindly.
- Lithium searches:
  - when a title is added;
  - on demand (`POST /api/v1/wanted/{id}/search`, `POST /api/v1/wanted/search`);
  - every 15 minutes in each indexer's recent releases.
- It grabs the best release the quality profile accepts whose name matches the title (and year, or season and episode).
  - It never grabs a release twice, even one you removed.
  - It takes a season pack only when every aired episode of that season is missing.
- `GET /api/v1/wanted/{id}/releases` lists releases with the profile's decision. Grab one with `POST /api/v1/downloads` and `wanted_id` (plus `season` and `episodes`).
- Removing a title from the list never deletes files or downloads.

## Calendar

- **Mine** (`GET /api/v1/calendar?from=&to=`, up to 62 days) lists:
  - wanted episodes on their air date;
  - wanted movies on their cinema, digital and disc release dates (from TMDB, for your metadata language's country, else the earliest anywhere);
  - each as *upcoming*, or for past dates *in your library*, *downloading* or *missing*.
- **Discover** (`GET /api/v1/calendar/discover?kind=movie|show&from=&to=`, up to 14 days) lists:
  - movies coming to cinemas or digital (TMDB, by popularity; needs the key);
  - episodes airing on TV in your country and on streaming services (TVmaze), season premieres first;
  - filters: `genre` and `network`;
  - anything can be added to Wanted from there.

  Results are cached for an hour.

## Importing downloads

When a download for a wanted movie or episode finishes, Lithium adds it to the library:
- **What is imported:** the movie's largest video, or each video of a targeted episode (samples are skipped), with its subtitles.
- **Hard links, else copies.** Files are hard-linked when the library is on the same disk as the downloads, and copied otherwise. The download keeps seeding from its untouched original.
  - Lithium never writes into media files.
  - A tool that edits files in place would also change the seeded copy of a hard link.
- **Where files go:**
  - into the folder the movie or show already uses;
  - otherwise into `Title (Year)/` or `Title/Season NN/` in the library's first folder.
- **Nothing is overwritten.** A different file with the same name gets a ` (2)` copy next to it.
- **Afterwards,** the library is rescanned and the title matched by its known TMDB or TVmaze id.
- **Per library, both off by default:**
  - *Rename downloaded files* uses the templates in Settings → Downloads (Advanced). Files already in the library are never renamed.
  - *Remove the older version after an upgrade* deletes an older file only if Lithium imported it and its size and modification time are unchanged. Your own files are never removed.
- **Failures.** A failed import is shown on the Downloads page. `POST /api/v1/downloads/{id}/import` retries it. Until then the title counts as downloading, so the same release isn't fetched again.

## Downloads

Lithium has a built-in torrent client (librqbit). Usenet releases are refused until an external download client can be configured.
- Grab a release from a search, paste a magnet or `.torrent` URL on the Downloads page, or `POST /api/v1/downloads` (`link`).
- `GET /api/v1/downloads` lists downloads with progress, speeds, time left and share ratio; the `download.progress` and `download.completed` events keep pages live.
- Pause, resume or remove with `POST /api/v1/downloads/{id}/pause|resume` and `DELETE /api/v1/downloads/{id}`. Files are kept unless `delete_files=true`.
- Downloads survive restarts; queued magnets are re-added at startup.
- **Play while downloading.** Play a download's video before it finishes, from the Downloads page or with `POST /api/v1/downloads/{id}/playback` (same body as library playback, plus an optional `file` from `GET /api/v1/downloads/{id}/files`).
  - The pieces at the playback position are fetched first, and seeking moves them.
  - A paused download is resumed.
  - FFmpeg reads the torrent through a server that listens on `127.0.0.1` only, behind a random path.
- Settings → Downloads (`/api/v1/settings/downloads`):
  - the downloads folder (default `<data dir>/downloads`);
  - when to stop sharing: a share ratio (default 1.0) and/or a number of minutes (0 means no limit);
  - Advanced: the listening port (default 6881) and a network interface to bind to, for a VPN. If that interface is missing, the client stops rather than using another connection.

## Subtitles

- **Subtitle files next to a video** (`Movie (2010).fr.forced.srt`, `Movie (2010) - English SDH.srt`) are offered as tracks in the player.
  - The language, "forced" and "SDH" are read from the name.
  - Lithium only reads these files.
- **OpenSubtitles.** With an API key (Settings → Subtitles, or `PUT /api/v1/settings/subtitles`), the player's "Find subtitles…" searches by:
  1. the file's OpenSubtitles hash (results made for that exact file come first);
  2. then the movie's or episode's ids;
  3. then the title.

  `GET /api/v1/files/{id}/subtitles/search?language=fre` searches and `POST /api/v1/files/{id}/subtitles` downloads. An OpenSubtitles account is optional and raises the daily download quota. The key and password are write-only.
- **Storage.** Downloaded subtitles are stored in `<data dir>/subtitles/`, never next to your media. `DELETE /api/v1/files/{id}/subtitles/{subtitle}` removes one.
- **Automatic languages.** For the languages you choose (none by default), Lithium downloads the best match after each import when the file lacks them. Only matches made for that file or title are taken.

## Content ratings

With a TMDB key, the metadata agent fetches each movie's certification (TMDB release dates) and each show's rating (TMDB content ratings, found by the show's TVDB or IMDb id). It prefers the metadata language's region, then the US, then any known rating. Ratings map to a minimum age (`PG-13` → 13, `TV-Y7` → 7, `FSK 12` → 12, …). Admins can set a rating by hand with `PUT /api/v1/items/{id}/rating` (`content_rating`, optional `min_age`); providers never replace it, and `DELETE` goes back to the provider's rating.

## Web radio

A library of kind `radio` holds web radio stations (items of kind `station`): no folders, never scanned. Owners and admins fill it:

- `GET /api/v1/radio/search?q=&country=&tag=` searches the station directory: Radio Browser, or another server with its API set with `LITHIUM_RADIO_BROWSER_URL`. It returns up to 50 working stations.
- `POST /api/v1/libraries/{id}/stations` adds one from the directory (`{ "directory_id": … }`) or by hand (`{ "name", "url", "logo_url"?, "homepage"?, "genres"? }`). The stream must answer first; a `.pls`/`.m3u` playlist is replaced by the stream it names. The same stream twice in a library is refused (409).
- `PATCH` and `DELETE /api/v1/stations/{id}` edit and remove a station.

Stations are listed by `GET /api/v1/libraries/{id}/items` with `stream_url`, `homepage`, `country` and `directory_id`; the logo is kept as the poster. Apps play `stream_url` directly: the server never relays a station.

## Server identity and public name

On first start the server creates an Ed25519 keypair in `identity.key` in the data folder (readable only by its owner). The public key, shown in z-base-32 by `GET /api/v1/health`, identifies the server to apps and other servers. Back up this file with the database: a new key means a different server to your friends. A corrupt key file stops startup instead of being replaced.

Admins can rename the server and set a **public name**, a domain they control, through `PUT /api/v1/settings/server` or Settings → Server. To prove it, publish this TXT record:

```
_lithium.den.example.com  TXT  "lithium=1 key=<public key>"
```

The server checks it on save, on `POST /api/v1/settings/server/verify`, and every 6 hours. `GET /api/v1/resolve?name=den.example.com` returns the key any Lithium name publishes.

## Remote access

The server is reachable from anywhere through [iroh](https://iroh.computer), peer to peer and end-to-end encrypted. It needs no port forwarding and no Lithium account.
- **Node ID.** The [iroh](https://www.iroh.computer/) node ID is the server key (`identity.key`). Apps and friends' servers dial it by that key.
  - Connections punch through NATs.
  - When a direct path isn't possible, encrypted traffic goes through [n0](https://n0.computer/)'s free public relays, or your own relay ([iroh relays](https://docs.iroh.computer/concepts/relays)).
  - iroh also asks the router for a port (UPnP-IGD, NAT-PMP, PCP) for direct connections.
- **API over iroh.** The whole API is served over iroh (ALPN `lithium/1`, one HTTP/1.1 connection per QUIC stream) with the same tokens as on the LAN. Browsers can't dial iroh; use the apps, or put your own reverse proxy in front of the HTTP port.
- **On by default.** Settings → Server turns it off. `GET /api/v1/remote` shows the status, and `PUT /api/v1/settings/remote` takes `enabled` and `relay`.

## Friends on other servers

Invites also come with a friend link, `lithium://join/<server>/<code>`, for someone who runs their own Lithium server. See [federation.md](../../docs/architecture/federation.md).
- They paste it in Settings → Shared with me (`POST /api/v1/connections`). Their server dials yours over iroh and redeems the code for them.
- You get a remote account for them, with the invite's libraries. It's always a viewer and has no password; manage or remove it in Users.
- Their server keeps a **connection** with the token; their apps list it (`GET /api/v1/connections`) and talk to your server directly.
- `POST /api/v1/connections/{id}/check` shows when access was removed, and refreshes their name on your server.
- The redemption endpoint (`/api/v1/federation/join`) only answers over iroh. The calling server's key comes from the encrypted handshake, never from the request.

## Libraries

A library has a kind (`movies`, `shows`, `music` or `other`) and one or more folders on the server. Owner and admins manage libraries and see all of them. Users see only libraries granted to them (`PUT /api/v1/libraries/{id}/access`).

```sh
curl -X POST http://localhost:8730/api/v1/libraries -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"name": "Movies", "kind": "movies", "folders": ["/media/movies"]}'
```

Deleting a library removes it from Lithium only; files on disk are never touched.

### What a scan recognizes

| Kind | Files | Naming |
|---|---|---|
| Movies | video files | `Title (Year)/Title (Year).mkv` or scene names like `Title.Year.1080p...mkv`. Same title and year means one movie with several versions. |
| TV shows | video files with `S01E02`, `s1e2` or `1x02` | `Show/Season 1/Show - S01E02.mkv`. The show name comes from the file name, or from the show folder. `Specials` or `S00` is season 0. |
| Music | audio files | Tags (album artist, album, title, track, date). Without tags: `Artist/Album (Year)/02 - Title.mp3`. |
| Other | video files | The cleaned file name. |

Video files: `mkv mp4 m4v avi mov webm ts m2ts wmv mpg mpeg`. Audio files: `mp3 flac m4a aac ogg opus wav alac wma`. Hidden files and folders, and `sample` files under 300 MB, are skipped.

### When scans run

On library creation, when folders change, on server start, on request (`POST /api/v1/libraries/{id}/scan`), about 5 seconds after files change, and every hour. Scans are incremental: unchanged files are not re-read.

A missing or unreadable folder (for example an unmounted share) never removes items. The scan keeps them and reports the folder in `last_scan_error`.

On Linux, watching very large folder trees may hit the inotify limit. If the log shows `cannot watch folder`, raise it:

```sh
sudo sysctl fs.inotify.max_user_watches=524288
```

Hourly scans keep working either way.

## Metadata

After each scan, Lithium looks up new items in the background:

| Items | Provider | Key |
|---|---|---|
| Movies | [TMDB](https://www.themoviedb.org) | Required. Get a free key in your TMDB account settings and set it with `PUT /api/v1/settings/metadata`. |
| Shows, seasons, episodes | [TVmaze](https://www.tvmaze.com) | None |
| Artists, albums | [MusicBrainz](https://musicbrainz.org) + [Cover Art Archive](https://coverartarchive.org) | None |

```sh
curl -X PUT http://localhost:8730/api/v1/settings/metadata -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"tmdb_api_key": "<your key>", "language": "en-US"}'
```

The key is write-only: reads return only `tmdb_api_key_set`. Until a key is set, movies stay `pending`.

- **Status:** each item has a `metadata_status`: `pending`, `matched`, `unmatched` (no result), `failed` (provider error, retried after an hour) or `none` (tracks and other videos are not looked up).
- **Fixing a match:** `PUT /api/v1/items/{id}/metadata/match` with `{"provider_id": "603"}` (TMDB id for movies, TVmaze id for shows, MusicBrainz id for artists and albums). `POST /api/v1/items/{id}/metadata/refresh` looks an item up again.
- **Images:** posters and backdrops are downloaded once into `<data dir>/images/`. `poster_url` and `backdrop_url` accept `?width=N`, which returns a JPEG resized to the next of 160, 320, 480, 640, 960, 1280 or 1920 pixels (cached on disk).
- **Network and privacy:** requests go to api.themoviedb.org, image.tmdb.org, api.tvmaze.com, static.tvmaze.com, musicbrainz.org and coverartarchive.org. They contain only titles, years and provider ids, never user data. MusicBrainz is limited to 1 request per second and TVmaze to 2.

## Playback

Every file plays on every client, at the best quality the client can show.

`POST /api/v1/files/{id}/playback` takes the client's capabilities (containers, video and audio codecs, HDR, maximum height and audio channels, HLS) and returns the cheapest method that keeps the most quality:

| Method | When | What happens |
|---|---|---|
| **Direct play** | The client plays the file as is | The original file, with seeking. |
| **Direct stream** | The video fits, but the container or audio doesn't | Video copied untouched (4K, HDR kept), repackaged as HLS. Audio copied, or converted to **FLAC** (lossless, multichannel), or to AAC for clients without FLAC. |
| **Transcode** | The video doesn't fit, a lower quality was chosen, or image subtitles are shown | Video re-encoded with the best encoder found (VideoToolbox, NVENC, Quick Sync, else software). HDR stays HDR10 (HEVC 10-bit) for HDR clients; otherwise tone-mapped to SDR H.264. |

- **Quality on request:** `max_bitrate` (20, 8, 4 or 2 Mb/s) converts live to fit.
- **Tracks:** choose the audio track (`audio_stream`) and subtitles (`subtitle_stream`). Text subtitles are served as WebVTT; image subtitles (PGS, VobSub) are burned in.
- **Session URLs** (`/api/v1/playback/{session}/…`) need no token: the session id is unguessable and expires after a minute without use, so native players (AVPlayer, ExoPlayer, Safari) can use them directly.
- Conversions need **FFmpeg**. Admins see the encoders in use and active sessions at `GET /api/v1/system/transcoding`. Temporary files live in `<data dir>/transcode` and are cleared on start.

### Direct files and playback state

- **Direct play:** `GET /api/v1/files/{id}/stream` serves the original file with HTTP range requests (seeking), `HEAD` and caching headers. File ids are in `GET /api/v1/items/{id}` → `files`. Browsers use the session cookie; apps send the bearer token.
- **Media info:** `GET /api/v1/files/{id}/info` returns container, duration, bitrate and video/audio/subtitle streams (codecs, resolution, HDR, languages), so a client can tell whether it can play the file as is. The info is read with `ffprobe` on first request and cached. Install FFmpeg, or point to it with `ffprobe` (file), `LITHIUM_FFPROBE` or `--ffprobe`. Without it, this endpoint returns `503`; streaming still works.
- **Progress:** players report `PUT /api/v1/items/{id}/progress` with `{"position": 1200, "duration": 6000}` (seconds). Past 90% the item is marked watched. `PUT` / `DELETE /api/v1/items/{id}/watched` marks an item, or a whole show, season, artist or album, watched or unwatched.
- **State in responses:** items include the signed-in user's `position`, `watched`, `play_count`, `last_played_at`, and `unwatched_count` for parents. `GET /api/v1/me/continue` lists started, unfinished items.

## LAN discovery

While running, the server advertises itself over mDNS as `_lithium._tcp` with TXT records `id`, `name`, `key`, `version` and `api`, so apps on the same network find it with no address to type. Check it from a Mac with `dns-sd -B _lithium._tcp`, or from Linux with `avahi-browse _lithium._tcp`. Turn it off with `discovery = false`. If the network has no multicast, the server logs a warning and runs normally.

## Endpoints

| Path | Description |
|---|---|
| `GET /api/v1/health` | Status, version, server ID, name and public key. `503` when the database is unreachable. Public. |
| `GET /api/v1/openapi.json` | OpenAPI 3.1 document for the whole API. Public. |
| `GET, POST /api/v1/setup` | First-run owner setup. Public. |
| `POST /api/v1/auth/login`, `/logout` | Sign in (public) and sign out. |
| `GET, PATCH /api/v1/me`, `PUT /api/v1/me/password`, `/api/v1/me/devices` | The signed-in user. |
| `/api/v1/users`, `/api/v1/users/{id}` | Account management (owner and admins). |
| `PUT, DELETE /api/v1/me/avatar`, `/api/v1/users/{id}/avatar` | Profile photos (any signed-in user reads; admins manage others'). |
| `PUT, DELETE /api/v1/me/pin`, `GET /api/v1/profiles`, `POST /api/v1/auth/switch` | Profile PIN and switching on shared screens. |
| `GET, PUT /api/v1/users/{id}/libraries` | Libraries a person can see (admins). |
| `POST /api/v1/items/{id}/metadata/refresh`, `/api/v1/libraries/{id}/metadata/refresh`, `/api/v1/metadata/refresh` | Refresh metadata, `?mode=missing` or `replace` (admins). |
| `GET /api/v1/people/{id}`, `/api/v1/people/{id}/photo` | A person, their titles you can see, and their photo. |
| `PUT, DELETE /api/v1/items/{id}/rating` | Set a content rating by hand, or go back to the provider's (admins). |
| `/api/v1/invites`, `/api/v1/invites/{id}` | Create, list and revoke invite links (admins). |
| `GET, POST /api/v1/join/{code}` | What an invite offers; accept it and create the account. Public. |
| `GET, PUT /api/v1/settings/server`, `POST .../verify` | Server name and public name (admins). |
| `GET /api/v1/resolve?name=` | The key a public name publishes in DNS. Public. |
| `/api/v1/libraries`, `/api/v1/libraries/{id}`, `/scan`, `/access` | Libraries, scans and access grants. |
| `GET /api/v1/libraries/{id}/items?q=&limit=&offset=` | Top-level items of a library (movies, shows, artists, videos). |
| `GET /api/v1/items/{id}`, `/api/v1/items/{id}/children` | An item with its files, and its children (seasons, episodes, albums, tracks). |
| `GET /api/v1/items/{id}/images/{poster,backdrop}?width=` | Artwork, optionally resized. |
| `POST /api/v1/items/{id}/metadata/refresh`, `PUT .../metadata/match` | Look up again, or match to a provider id (admins). |
| `GET, PUT /api/v1/settings/metadata` | TMDB key (write-only) and metadata language (admins). |
| `GET /api/v1/files/{id}/stream`, `/api/v1/files/{id}/info` | Direct play with range requests; media information. |
| `PUT /api/v1/items/{id}/progress`, `PUT, DELETE /api/v1/items/{id}/watched`, `GET /api/v1/me/continue` | Per-user playback state. |
| `GET /api/v1/filesystem?path=` | Subfolders of a server path, for picking library folders (admins). |
| `GET /api/v1/events` | WebSocket event stream. The first message is `hello`; later messages are `{"type", "data"}`. |
| any other path | The web UI build from `ui_dir`, with single-page-app fallback. |

The OpenAPI document has every request and response schema. API errors use RFC 9457 problem details (`application/problem+json`).

## Development

```sh
cargo test -p lithium-server
cargo clippy --workspace --all-targets -- -D warnings
cargo fmt --all
```

### Database migrations

Migrations are numbered SQL files in `migrations/` (`0001_…` onward), embedded in the binary by `sqlx::migrate!()`. They only go forward: there are no down migrations.

On start (`db::open`), the server:
1. copies the database and its keys to `backups/before-<version>-<date>/` when an existing database has migrations to apply (the last 3 copies are kept; if the copy fails, the server stops and leaves the database as it was);
2. applies the missing migrations in order, each in its own transaction, on one connection with foreign keys off;
3. checks every reference (`PRAGMA foreign_key_check`) and refuses to start if one is broken;
4. opens the pool with foreign keys on (WAL, 5 s busy timeout).

Writing one:
- **Take the next free number when you merge.** Two branches that both add `00NN` collide (`UNIQUE constraint failed: _sqlx_migrations.version`): renumber yours.
- **Never edit a migration that has shipped.** sqlx keeps each file's checksum, and a server that ran the old version refuses to start.
- **Changing a `CHECK` or a column's type means rebuilding the table**: create `x_new`, copy the rows, drop `x`, rename `x_new` (see `0046_indexer_catalog.sql`). List every column, including those later migrations added with `ALTER TABLE`: the live schema (`sqlite_master` of a recent database) is the reference, not the first `CREATE`. Foreign keys are off during migrations so that dropping the old table doesn't cascade to the rows pointing at it.
- **A rebuild or a backfill gets an upgrade test** in `db.rs`: build an older database by running the migrator up to the version before, fill it, upgrade, and check the data (e.g. `users_rebuild_keeps_related_rows_and_backfills_uids`).

An older binary refuses a database migrated by a newer one. To go back, restore the `before-…` copy.
