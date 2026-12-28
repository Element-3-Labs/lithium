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

Get it from the [Download page](/download/). On a Mac, Homebrew works too:

```sh
brew trust element-3-labs/tap   # newer Homebrew asks this once for a tap outside Homebrew
brew install --cask element-3-labs/tap/lithium
```

It's built with [Tauri](https://tauri.app/), like the Lithium Server app. On first launch it offers to start a server on this computer, or to connect to one you already have.

The server it starts runs in the background while the app is open:

- At first only this computer can reach it. **Put Lithium on your other devices**, in the setup checklist on Home, opens it to your network, so phones, TVs and other computers can find it.
- Its data folder is `server` in the app's data folder:
  - macOS: `~/Library/Application Support/computer.lithium.desktop/server`;
  - Windows: `%APPDATA%\computer.lithium.desktop\server`;
  - Linux: `~/.local/share/computer.lithium.desktop/server`.
- Its log is `server.log` in the app's log folder.

On Linux, the AppImage carries what it needs to play audio and video, and the `.deb` installs it (the GStreamer good and libav plugins). The app also turns off WebKitGTK's DMA-BUF renderer, which left the window frozen after its first frame with NVIDIA cards and some Wayland desktops. If you set `WEBKIT_DISABLE_DMABUF_RENDERER` yourself, the app leaves it as you set it.

### The tray player

The desktop app puts a mini player in the menu bar on a Mac, or the system tray on Windows and Linux. Click the Lithium icon to see what's playing, with play, pause and skip, and the queue:

- each song with its length;
- drag a song to move it;
- **Add** searches your libraries and adds a song at the end or plays it next.

The mini player takes on the colors of the album that's playing. While it's on, closing the window keeps Lithium running and the music playing, and the server with it. Quit from the tray icon's menu. To turn it off, open **Settings → Playback → Tray player**: closing the window then quits Lithium.

## The Lithium Server app

Get it from the [releases page](https://github.com/Element-3-Labs/lithium/releases): `Lithium-Server_<version>_<platform>` as a `.dmg` (macOS), `.msi` (Windows), `.deb` or `.AppImage` (Linux). It lives in the menu bar on a Mac, or the system tray on Windows and Linux, and runs the server for you:

- **First launch:** before anything starts, the app asks for the server's name (this computer's, to begin with), its data folder and its port. **Start the server** starts it; from then on it starts on its own. A folder that already holds a Lithium server keeps its library and its name.
- **Status:** whether the server runs, **Start**, **Stop** and **Restart**, **Open Lithium** (the web app in your browser; **Set up your server** the first time), and the address other devices use.
- **Settings:**
  - the server's **Name**, as phones, TVs and other computers show it;
  - the data folder: by default the standalone server's own (below), so a library you ran with the archive carries over;
  - **Share with devices on your network** (on);
  - **Start at login** (on): it starts in the tray, without its window;
  - **Install updates automatically** (on): an update downloads in the background and installs when nobody is watching or listening; off, the app asks first.
  - the port (8730), hardware acceleration and how many conversions run at once.
- **Logs:** the server log as it's written, filtered by level, with **Copy** and **Open the logs folder**.

The **Jobs** tab shows what the server does in the background, and turns off for good what you don't need, like sonic analysis.

Closing the window keeps the server running; **Open Server App** in the tray menu brings it back. **Quit Lithium Server** in the tray menu stops it: the server finishes what it's serving first. If the server stops unexpectedly, the app starts it again, up to three times in a row.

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

On Linux, a systemd service starts the server with the machine and restarts it if it stops. `RestartForceExitStatus=75` restarts it when it asks to, to finish restoring a backup. Adjust the paths and the user to yours:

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
RestartForceExitStatus=75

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

### On a NAS

Ready-made setups for NAS systems, using the image above with the port, a data folder and a media folder already set:

- **Unraid:** in **Docker → Add Container**, set **Template** to the address of [`packaging/unraid/lithium.xml`](https://raw.githubusercontent.com/Element-3-Labs/lithium/main/packaging/unraid/lithium.xml) (or save it in `/boot/config/plugins/dockerMan/templates-user/`). Its data goes to `/mnt/user/appdata/lithium`, and `/mnt/user/media` is `/media`.
- **TrueNAS SCALE:** in Discover Apps once [it's accepted there](https://github.com/truenas/apps/pull/7002); until then **Apps → Discover Apps → ⋮ → Install via YAML**, and paste [`packaging/truenas/compose.yaml`](https://github.com/Element-3-Labs/lithium/blob/main/packaging/truenas/compose.yaml), with your media dataset in place of `/mnt/tank/media`.
- **CasaOS and ZimaOS:** in the App Store once [it's accepted there](https://github.com/IceWhaleTech/CasaOS-AppStore/pull/1240); until then **App Store → Custom Install → Import**, and paste [`packaging/casaos/docker-compose.yml`](https://github.com/Element-3-Labs/lithium/blob/main/packaging/casaos/docker-compose.yml). Its data goes to `/DATA/AppData/lithium`, and `/DATA/Media` is `/media`.
- **Synology, QNAP and others with Docker or Container Station:** the Compose file above.

Then open `http://<your NAS>:8730` and add the folders under `/media` as libraries.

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
| `images`, `subtitles` | Artwork and subtitles the server saved. |
| `torrents`, `downloads` | The torrent engine's state and downloads in progress. |
| `backups` | Backups, unless you chose another place, and copies made before upgrades. |
| `transcode`, `offline-cache` | Temporary conversions; safe to lose. |
| `tools` | FFmpeg, when the server had to download it. |

Your media stays where it is. The server never moves it into the data folder.

## Backups

The server backs itself up every night at 03:00 and keeps the last 7 backups. Change this in **Server settings → Backups**: only the people who manage the server (its owner and admins) see that page.

A backup is one `.zip` file holding everything but your media:

- **Always:** the database (accounts, sign-ins, libraries, settings, playlists, requests, the wanted list), `identity.key`, `secrets.key` and `lithium.toml`.
- **You choose:** watch history, downloaded subtitles and torrent progress (on by default), and artwork (off: it is fetched again).

On the page you choose:

- **Where:** a folder on the server, another disk, or a network share. The default folder is `backups` in the data folder; another disk is safer, since a failed disk would take both.
- **When:** every day, every week, or only when you click **Back up now**, and how many to keep.
- **A password:** it encrypts new backups (AES, which 7-Zip also opens). Keep it somewhere safe: nobody can restore a backup without it.

Each backup in the list can be downloaded, checked with **Verify**, restored or deleted. The people who manage the server get a notification when a backup fails, or when none has worked for a while. While backups are scheduled, Home tells them too when the last one failed, or when backups stay in the default folder, on the server's own disk.

### Restore, or move to a new computer

- **On the same server:** **Restore…** next to a backup, or **Restore from a file…**.
- **On a new computer:** install Lithium, and on its first screen click **Restore from a backup** instead of creating an account.

Lithium shows what the backup holds and asks where each library folder is now, if it isn't at the same place. It then restarts to finish. The server comes back with the same accounts, sign-ins and identity, so the apps stay connected; turn the old server off. What was there before is kept aside in the data folder, in `before-restore-<date>`.

The desktop app and the Lithium Server app restart the server on their own. Under systemd, `RestartForceExitStatus=75` does it. Run by hand, the server stops and says so: start it again to finish.

### Before upgrades

Before a new version changes the database, the server copies it with both keys to `backups/before-<version>-<date>` in the data folder, and keeps the last 3. To go back to the previous version, put that `lithium.db` back with the previous server.

## Updates

- **Desktop app:** it looks for a new version when it starts and every hour, and offers to install it in a note. **Check for updates**, on the About page or in Settings → Devices, looks right away; the About page then shows **Install and restart** too. A progress bar shows the download and the install, then the app restarts. Updates are signed: the app refuses one that isn't.
- **Lithium Server app:** automatic, when nobody is watching or listening (or when you click **Install and restart**, if automatic updates are off). Updates are signed: the app refuses one that isn't.
- **From About:** an admin can also update the server with **Update server**. While someone is watching or listening, the update waits for them; **Update now** doesn't. A film whose conversion was finished plays on after the restart.
- **Standalone server:** for now, by hand. Stop the server, unpack the new archive over the old one, and start it again. The database is upgraded on start. Back it up first.
