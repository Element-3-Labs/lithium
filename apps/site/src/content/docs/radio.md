---
title: Radio
description: "A Radio library holds web radio stations and radios: live stations from the directory or by their address, and endless music from your own library, picked by rules."
group: Watching
order: 8
---

A **Radio** library holds two kinds of radio:

- **Stations**: web radio stations, live from the internet.
- **Radios**: endless music from your own libraries, picked by a few rules, like a radio that only plays what you have.

Everyone who has the library can listen to them; owners and admins choose what's in it.

## Adding a Radio library

1. Open your server's **Libraries** and choose **Add library**.
2. Pick **Radio**. A Radio library has no folders: its stations are added one by one.

## Adding stations

Open the library and choose **Add stations**.

- **Search**: type a station's name, and a country code (`FR`, `US`…) if you like. Results come from [Radio Browser](https://www.radio-browser.info), a free directory of stations, with their logo, country and format. Choose **Add** on the ones you want.
- **Enter it yourself**: give the station a name and its **stream address**: the stream itself, or a `.pls` or `.m3u` file that names it. A logo (an address, or a picture you upload), website, country and genres are optional.

Lithium checks that the station answers before adding it. A station that doesn't is refused with "This station can't be reached".

To rename a station or change its stream, choose **⋯ → Edit** on it. **⋯ → Remove** takes it out of the library.

## Listening

Select a station to play it. The music bar shows **Live**: there's no time and no seeking, and nothing is kept as progress. **Next** and **Previous** move between the library's stations, and your keyboard's media keys and the system's controls work as for music.

Stations play straight from the station, not through your server. Two things follow:

- The device you listen on must reach the station on the internet.
- A station that streams only over `http://` can't play when you open Lithium through an `https://` address: the browser blocks it, and the player says so. The desktop and TV apps play it.

## Radios

A radio plays music from your libraries without end. It picks ten tracks at a time, at random within its rules, and adds ten more before the queue runs out. It keeps the same artist from coming back too soon, and never repeats what it just played.

### Making a radio

Open the Radio library, choose **Add stations**, then **Make a radio**. Give it a name, then choose what it plays:

- **Libraries** and **Genres**: none chosen means all of them.
- **From year** and **To year**.
- **Your rating at least**, out of 10.
- **Plays**: **Played or not**, **Never played** or **Not played lately**.
- **Only my favorites**.
- **What it plays**, a dial from **Familiar** to **New to you**. Familiar leans to songs you play often, love or rate highly; New to you, to songs you've never played and artists you rarely hear.

**It would play** shows a sample while you choose. **Make radio** saves it in the library, with a cover made of its first albums. To change its rules, choose **⋯ → Edit** on it.

### Start radio

On an artist, an album or a song, choose **Start radio** in its menu. Or say it, or type it in the command palette: "start radio Daft Punk". The radio plays that music, the artist's own songs, artists like them, and songs of the same genres from around the same years. Your server asks [ListenBrainz](https://listenbrainz.org) which artists are alike, and remembers the answer for a month.

### Made for you

A Radio library opens with **Made for you**: radios Lithium makes for each listener, from what they play. Your top genres, your favorite decades, **Rediscover** (what you haven't played lately), **New to you** and **Your favorites**. Admins can keep one in the library with **Save as a radio**.

### While a radio plays

The music bar says **Radio** and its name. The queue and **Next** work as usual; shuffle and repeat are off, since a radio never ends. Playing anything else ends the radio.

## For admins

The station directory is Radio Browser by default. A server can use another directory with the same API: set `LITHIUM_RADIO_BROWSER_URL` (for example `https://nl1.api.radio-browser.info`).
