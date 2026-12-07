---
title: Install & run
description: "The desktop app, the Lithium Server app or a standalone server, the data folder, backups and updates."
group: Get started
order: 2
builtOn: [tauri, ffmpeg, sqlite]
---

There are three ways to run Lithium:

- **The desktop app:** the computer you use is also where your media lives, and you're the only one watching.
- **The Lithium Server app:** a server for the whole household, on a Mac, Windows or Linux computer, without a terminal. It starts at login, restarts after a crash and updates itself.
- **The standalone server:** a NAS, a headless home server, or a computer you manage from a terminal.

## The desktop app

Get it from the [Download page](/download/). It's built with [Tauri](https://tauri.app/), like the Lithium Server app. On first launch it offers to start a server on this computer, or to connect to one you already have.

The server it starts runs in the background while the app is open:

- At first only this computer can reach it. **Share with your other devices** opens it to your network, so phones, TVs and other computers can find it.
- Its data folder is `server` in the app's data folder:
  - macOS: `~/Library/Application Support/computer.lithium.desktop/server`;
  - Windows: `%APPDATA%\computer.lithium.desktop\server`;
  - Linux: `~/.local/share/computer.lithium.desktop/server`.
- Its log is `server.log` in the app's log folder.

### The tray player

The desktop app puts a mini player in the menu bar on a Mac, or the system tray on Windows and Linux. Click the Lithium icon to see what's playing, with play, pause and skip, and the queue:

- each song with its length;
- drag a song to move it;
- **Add** searches your libraries and adds a song at the end or plays it next.

The mini player takes on the colors of the album that's playing. While it's on, closing the window keeps Lithium running and the music playing, and the server with it. Quit from the tray icon's menu. To turn it off, open **Settings → Playback → Tray player**: closing the window then quits Lithium.

## The Lithium Server app

Get it from the [releases page](https://github.com/Element-3-Labs/lithium/releases): `Lithium-Server_<version>_<platform>` as a `.dmg` (macOS), `.msi` (Windows), `.deb` or `.AppImage` (Linux). It lives in the menu bar on a Mac, or the system tray on Windows and Linux, and runs the server for you:

- **Status:** whether the server runs, **Start**, **Stop** and **Restart**, **Open Lithium** (the web app in your browser; **Set up your server** the first time), and the address other devices use.
- **Settings:**
  - the data folder: by default the standalone server's own (below), so a library you ran with the archive carries over;
  - **Share with devices on your network** (on);
  - **Start at login** (on): it starts in the tray, without its window;
  - **Install updates automatically** (on): an update downloads in the background and installs when nobody is watching or listening; off, the app asks first.
  - Under **Advanced settings**: the port (8730), hardware acceleration and how many conversions run at once.
- **Logs:** the server log as it's written, filtered by level, with **Copy** and **Open the logs folder**.

Closing the window keeps the server running. **Quit Lithium Server** in the tray menu stops it: the server finishes what it's serving first. If the server stops unexpectedly, the app starts it again, up to three times in a row.

Choosing another data folder moves nothing: to keep your library, stop the server, move the folder's contents, then choose the new folder.

## The standalone server

Each release has a server archive per platform, on the [releases page](https://github.com/Element-3-Labs/lithium/releases):

| Platform | Archive |
|---|---|
| Linux x64 | `lithium-server-<version>-x86_64-unknown-linux-gnu.tar.gz` |
| Linux arm64 | `lithium-server-<version>-aarch64-unknown-linux-gnu.tar.gz` |
| Linux 32-bit Arm (Raspberry Pi 2 and up with a 32-bit system) | `lithium-server-<version>-armv7-unknown-linux-gnueabihf.tar.gz` |
| macOS, Apple silicon | `lithium-server-<version>-aarch64-apple-darwin.tar.gz` |
| macOS, Intel | `lithium-server-<version>-x86_64-apple-darwin.tar.gz` |
| Windows x64 | `lithium-server-<version>-x86_64-pc-windows-msvc.zip` |
| Windows on Arm | `lithium-server-<version>-aarch64-pc-windows-msvc.zip` |

Each archive holds the server, Lithium's own FFmpeg and ffprobe, the web app (`web/`) and the licenses. Nothing else needs installing:

- **Linux:** any distribution with glibc 2.28 or later (2018 on: Debian 10, Ubuntu 18.10, RHEL and Rocky 8, Fedora, openSUSE Leap 15, most NAS systems); 2.31 for 32-bit Arm (Raspberry Pi OS 11). It uses the system's certificates for HTTPS: most systems have them; on a minimal one, install `ca-certificates`. Distributions built on musl, like Alpine, run [the Docker image](#docker) instead.
- **macOS:** 12 or later. The programs are signed and notarized.
- **Windows:** 10 or later.

Unpack it anywhere and start the server:

```sh
tar -xzf {{archive}}.tar.gz
cd {{archive}}
./lithium-server
```

On Windows, unzip `{{archive}}.zip` and run `lithium-server.exe` from it.

Then open `{{server}}` in a browser. The first visit creates the owner account, then walks you through adding libraries.

To change the port, the data folder or anything else, see [Configuration](/docs/configuration/).

### Keep it running

On Linux, a systemd service starts the server with the machine and restarts it if it stops. Adjust the paths and the user to yours:

```ini
# /etc/systemd/system/lithium.service
[Unit]
Description=Lithium media server
After=network-online.target
Wants=network-online.target

[Service]
User=lithium
ExecStart=/opt/lithium/lithium-server --data-dir /var/lib/lithium
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

```sh
sudo systemctl enable --now lithium
```

## Docker

The server is also an image for `linux/amd64`, `linux/arm64` and `linux/arm/v7`, with the same FFmpeg and web app: `ghcr.io/element-3-labs/lithium`. Its data folder is `/data`; mount your libraries wherever you like and add them from the web app.

```sh
docker run -d --name lithium --restart unless-stopped \
  -p 8730:8730 \
  -v lithium-data:/data \
  -v /path/to/media:/media \
  ghcr.io/element-3-labs/lithium:latest
```

Or with Docker Compose:

```yaml
# compose.yaml
services:
  lithium:
    image: ghcr.io/element-3-labs/lithium:latest
    restart: unless-stopped
    ports:
      - "8730:8730"
    volumes:
      - lithium-data:/data
      - /path/to/media:/media
volumes:
  lithium-data:
```

- **Your files:** the server runs as user 1000. If your media belongs to someone else, run it as them with `--user <uid>:<gid>` (`user:` in Compose), and give that user the data folder.
- **Apps finding it on your network:** the server announces itself with mDNS, which needs the host's network: `--network host` (`network_mode: host`), without `-p`.
- **NVIDIA hardware conversions:** with the NVIDIA Container Toolkit, add `--gpus all` (or a `deploy.resources.reservations.devices` entry in Compose).
- **Updating:** `docker pull ghcr.io/element-3-labs/lithium:latest`, then recreate the container. The data folder stays. Each version has its own tag too, like `:<version>`, to stay on one.
- **Settings:** any setting from [Configuration](/docs/configuration/) as an environment variable, like `-e LITHIUM_LOG=debug`.

## The data folder

Unless you choose another with `--data-dir`, the server keeps everything here:

- macOS: `~/Library/Application Support/Lithium`
- Linux: `$XDG_DATA_HOME/lithium`, usually `~/.local/share/lithium`
- Windows: `%APPDATA%\Lithium`

What's in it:

| Name | What |
|---|---|
| `lithium.db` | The database: accounts, libraries, watch history, settings. |
| `identity.key` | The server's identity, its key for remote access. |
| `secrets.key` | Encrypts the passwords of network shares stored in the database. |
| `lithium.toml` | The config file, when you make one. |
| `images`, `thumbnails`, `subtitles` | Artwork, preview thumbnails and subtitles the server saved. |
| `torrents`, `downloads` | The torrent engine's state and downloads in progress. |
| `transcode`, `offline-cache` | Temporary conversions; safe to lose. |
| `tools` | FFmpeg, when the server had to download it. |

Your media stays where it is. The server never moves it into the data folder.

## Backups

Back up `lithium.db`, `identity.key` and `secrets.key` together:

- Without `identity.key`, the server gets a new key for remote access.
- Without `secrets.key`, the passwords of network shares must be entered again.

To copy the database while the server runs, use SQLite's backup command rather than copying the file:

```sh
sqlite3 lithium.db ".backup '/path/to/backup/lithium.db'"
```

Artwork, thumbnails and the rest can be fetched or made again, so a backup can skip them.

## Updates

- **Desktop app:** it looks for a new version each time it starts, and offers to install it. A progress bar shows the download and the install, then the app restarts. Updates are signed: the app refuses one that isn't.
- **Lithium Server app:** automatic, when nobody is watching or listening (or when you click **Install and restart**, if automatic updates are off). Updates are signed: the app refuses one that isn't.
- **Standalone server:** for now, by hand. Stop the server, unpack the new archive over the old one, and start it again. The database is upgraded on start. Back it up first.
