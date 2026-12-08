---
title: Web radio
description: "A Radio library holds web radio stations: find them in the station directory or add one by its address, then listen like you listen to music."
group: Watching
order: 7
---

A **Radio** library holds web radio stations. Everyone who has the library can listen to its stations; owners and admins choose which ones are in it.

## Adding a Radio library

1. Open your server's **Libraries** and choose **Add library**.
2. Pick **Radio**. A Radio library has no folders: its stations are added one by one.

## Adding stations

Open the library and choose **Add stations**.

- **Search**: type a station's name, and a country code (`FR`, `US`…) if you like. Results come from [Radio Browser](https://www.radio-browser.info), a free directory of stations, with their logo, country and format. Choose **Add** on the ones you want.
- **Enter it yourself**: give the station a name and its **stream address**: the stream itself, or a `.pls` or `.m3u` file that names it. A logo, website and genres are optional.

Lithium checks that the station answers before adding it. A station that doesn't is refused with "This station can't be reached".

To rename a station or change its stream, choose **⋯ → Edit** on it. **⋯ → Remove** takes it out of the library.

## Listening

Select a station to play it. The music bar shows **Live**: there's no time and no seeking, and nothing is kept as progress. **Next** and **Previous** move between the library's stations, and your keyboard's media keys and the system's controls work as for music.

Stations play straight from the station, not through your server. Two things follow:

- The device you listen on must reach the station on the internet.
- A station that streams only over `http://` can't play when you open Lithium through an `https://` address: the browser blocks it, and the player says so. The desktop and TV apps play it.

## For admins

The station directory is Radio Browser by default. A server can use another directory with the same API: set `LITHIUM_RADIO_BROWSER_URL` (for example `https://nl1.api.radio-browser.info`).
