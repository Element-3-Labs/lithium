---
title: Install & run
description: "The desktop app or a standalone server, the data folder, backups and updates."
group: Get started
order: 2
---

There are two ways to run Lithium. Pick the desktop app if the computer you use is also where your media lives. Pick the standalone server for a NAS, a home server or a computer that stays on.

## The desktop app

Get it from the [Download page](/download/). On first launch it offers to start a server on this computer, or to connect to one you already have.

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

## The standalone server

Each release has a server archive per platform, on the [releases page](https://github.com/Element-3-Labs/lithium/releases):

| Platform | Archive |
|---|---|
| Linux x64 | `lithium-server-<version>-x86_64-unknown-linux-gnu.tar.gz` |
| Linux arm64 | `lithium-server-<version>-aarch64-unknown-linux-gnu.tar.gz` |
| macOS, Apple silicon | `lithium-server-<version>-aarch64-apple-darwin.tar.gz` |
| macOS, Intel | `lithium-server-<version>-x86_64-apple-darwin.tar.gz` |
| Windows x64 | `lithium-server-<version>-x86_64-pc-windows-msvc.zip` |

Each archive holds the server, Lithium's own FFmpeg and ffprobe, the web app (`web/`) and the licenses. Unpack it anywhere and start the server:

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

## The data folder

Unless you choose another with `--data-dir`, the server keeps everything here:

- macOS: `~/Library/Application Support/Lithium`
- Linux: `$XDG_DATA_HOME/lithium`, usually `~/.local/share/lithium`
- Windows: `%APPDATA%\Lithium`

What's in it:

| Name | What |
|---|---|
| `lithium.db` | The database: accounts, libraries, watch history, settings. |
| `identity.key` | The server's identity. Friends' servers and remote apps know your server by it. |
| `secrets.key` | Encrypts the passwords of network shares stored in the database. |
| `lithium.toml` | The config file, when you make one. |
| `images`, `thumbnails`, `subtitles` | Artwork, preview thumbnails and subtitles the server saved. |
| `torrents`, `downloads` | The torrent engine's state and downloads in progress. |
| `transcode`, `offline-cache` | Temporary conversions; safe to lose. |
| `tools` | FFmpeg, when the server had to download it. |

Your media stays where it is. The server never moves it into the data folder.

## Backups

Back up `lithium.db`, `identity.key` and `secrets.key` together:

- Without `identity.key`, friends' servers no longer recognize yours, and remote apps must find it again.
- Without `secrets.key`, the passwords of network shares must be entered again.

To copy the database while the server runs, use SQLite's backup command rather than copying the file:

```sh
sqlite3 lithium.db ".backup '/path/to/backup/lithium.db'"
```

Artwork, thumbnails and the rest can be fetched or made again, so a backup can skip them.

## Updates

- **Desktop app:** it looks for a new version each time it starts, and offers to install it. A progress bar shows the download and the install, then the app restarts. Updates are signed: the app refuses one that isn't.
- **Standalone server:** for now, by hand. Stop the server, unpack the new archive over the old one, and start it again. The database is upgraded on start. Back it up first.
