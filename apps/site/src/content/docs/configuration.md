---
title: Configuration
description: "Every server flag, environment variable and config file setting, with its default."
group: Run it
order: 1
builtOn: [ffmpeg, openh264]
---

Most of Lithium is set up in the app and kept in the database. What's here is what the server needs before it starts: where its data lives, where it listens, which tools it runs.

Every setting has a default that works, so a server needs none of them.

## Three ways to set them

Each setting can come from a flag, an environment variable or the config file. When one is set in several places, the most specific wins:

1. a command-line flag, like `--port 9000`;
2. an environment variable, like `LITHIUM_PORT=9000`;
3. the config file, `lithium.toml`;
4. the default.

## Settings

| Flag | Variable | Default | What |
|---|---|---|---|
| `--data-dir` | `LITHIUM_DATA_DIR` | Per system, see [the data folder](/docs/install/#the-data-folder) | Where the database, keys and caches live. |
| `--config` | `LITHIUM_CONFIG` | `lithium.toml` in the data folder, if there | The config file to read. |
| `--host` | `LITHIUM_HOST` | `0.0.0.0` (every interface) | The address to listen on. `127.0.0.1` keeps the server to this computer. |
| `--port` | `LITHIUM_PORT` | `8730` | The port of the web app, the API and the MCP endpoint. |
| `--ui-dir` | `LITHIUM_UI_DIR` | `web` next to the server, when there | The web app's files. |
| `--log` | `LITHIUM_LOG` | `info` | What to log: a level (`error`, `warn`, `info`, `debug`, `trace`) or a filter like `info,lithium_server=debug`. |
| `--log-format` | `LITHIUM_LOG_FORMAT` | `pretty` | `pretty` for people, `json` for log collectors. |
| `--discovery` | `LITHIUM_DISCOVERY` | `true` | Announce the server on the local network so apps find it (mDNS). |
| `--ffmpeg` | `LITHIUM_FFMPEG` | See [FFmpeg](#ffmpeg) | The `ffmpeg` program, for streaming and conversions. |
| `--ffprobe` | `LITHIUM_FFPROBE` | See [FFmpeg](#ffmpeg) | The `ffprobe` program, to read media files. |
| `--hardware-acceleration` | `LITHIUM_HARDWARE_ACCELERATION` | `auto` | `auto` uses a hardware video encoder when the machine has one; `none` never does. |
| `--max-transcodes` | `LITHIUM_MAX_TRANSCODES` | `4` | How many conversions may run at once (at least 1). |
| `--launched-by` | `LITHIUM_LAUNCHED_BY` | none | Set by the desktop app (`desktop`) and the Lithium Server app (`server-app`) for the server they start, so the Overview says how its data folder is handled. Leave it unset. |
| `--manager-secret` | `LITHIUM_MANAGER_SECRET` | none | Set by the Lithium Server app, a new one at each launch: only that app, on this computer, can then ask the server how busy it is and stop it. Leave it unset. |

Two flags do something else and exit:

- `--openapi` prints the server's [OpenAPI document](/docs/api/#openapi).
- `--version` prints the version.

One command does too, with the same `--data-dir` (or `--config`) as the server:

- `lithium-server name` prints the server's name; `lithium-server name "Living room"` renames it (1 to 100 characters). It works while the server runs; devices on the network see the new name once the server restarts.

`--help` lists every flag.

`LITHIUM_USAGE=off` turns off the server's anonymous daily [usage count](/docs/networking/#what-leaves-your-network), as the switch in the server's **Server** settings does.

## The config file

`lithium.toml` takes the same settings, named as the flags without their dashes, with `_` between words. Put it in the data folder, or point `--config` to it.

```toml
# lithium.toml
port = 9000
host = "0.0.0.0"
log = "info"
log_format = "json"
discovery = true
hardware_acceleration = "auto"
max_transcodes = 2
ffmpeg = "/usr/bin/ffmpeg"
ffprobe = "/usr/bin/ffprobe"
ui_dir = "/opt/lithium/web"
```

A `data_dir` in a config file outside the data folder moves the data folder. The server refuses to start when the file holds a setting it doesn't know. A typo then fails loudly instead of being ignored.

## FFmpeg

The server uses FFmpeg to read media files and to convert those an app can't play as they are. It looks for it in this order:

1. the program set with `--ffmpeg` and `--ffprobe`;
2. the copy next to the server (server archives and the desktop app include one);
3. a copy it downloaded before, in `tools` in the data folder;
4. `ffmpeg` and `ffprobe` on the system's `PATH`.

When none of these runs, the server downloads Lithium's build of FFmpeg, from the project's releases. It accepts only the files whose SHA-256 it was built with. Without FFmpeg the server still starts, and says why media can't be read.

## Local AI models

AI models downloaded in **Settings → AI models → Run on this server** run with llama.cpp's `llama-server`. The server downloads it the first time, from llama.cpp's releases, and accepts only the files whose SHA-256 it was built with; it goes in `tools` in the data folder, and the models in `models`. It starts when a model is asked something, loads one model at a time, and frees its memory after 10 minutes without a question.

It runs on macOS, Windows, and Linux with glibc 2.38 or later (Ubuntu 24.04, Debian 13, and the Docker image). On Linux and Windows it uses the graphics card through Vulkan when there is one, and the processor otherwise; in Docker, pass the card with `--device /dev/dri`.

- `LITHIUM_LLAMA_SERVER` runs another `llama-server` program instead.
- `LITHIUM_LOCAL_AI_URL` uses a `llama-server` already running in router mode (`--models-dir`) instead of starting one, with its key in `LITHIUM_LOCAL_AI_KEY`.

## Hardware acceleration

With `auto`, the server tests the hardware video encoders FFmpeg offers on this machine: VideoToolbox on a Mac, NVIDIA's NVENC, and Intel's Quick Sync. It uses one that works, and falls back to the processor when none does.

Choose `none` if a driver misbehaves.

## Logs

Logs go to the standard output. With `--log-format json`, each line is one JSON object, ready for a log collector.

The desktop app's server writes to `server.log` in the app's log folder.
