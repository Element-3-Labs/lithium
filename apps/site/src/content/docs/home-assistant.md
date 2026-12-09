---
title: Home Assistant
description: "Your open Lithium apps and your speakers as media players in Home Assistant: what plays, live, with play, pause, skip, seek and volume, and your music to browse and play."
group: Build on it
order: 6
---

The Lithium integration for [Home Assistant](https://www.home-assistant.io) shows each Lithium app you have open as a media player: the desktop app, a browser tab, the TV. It shows what plays, live, with the cover, and lets you play, pause, skip, seek and set the volume from Home Assistant, its dashboards and its automations. Your DLNA TVs and speakers, Sonos groups included, are media players too.

From Home Assistant's media browser, you can browse your music libraries, your radios and your playlists, and play them on an app or a speaker.

## Install it

The integration is in Lithium's repository, in `integrations/home-assistant`:

1. Copy its `custom_components/lithium` folder into the `custom_components` folder of your Home Assistant configuration (make that folder if it isn't there).
2. Restart Home Assistant.

It isn't in [HACS](https://hacs.xyz) yet: HACS installs an integration from a repository of its own.

## Add your server

1. In Lithium, open **Settings → Agents & API** and make a token named "Home Assistant". Choose **Everyday use**: Home Assistant needs it to control your apps. A **Look only** token is refused.
2. In Home Assistant, open **Settings → Devices & services → Add integration**, and choose **Lithium**.
3. Enter:
   - **Server address**: your server, such as `http://192.168.1.10:8730`;
   - **API token**: the token you just made.

Home Assistant checks both. It says so when no server answers at that address, or when Lithium doesn't know the token. When you revoke the token, Home Assistant asks for a new one.

Add each of your servers, each with its own token.

## Media players

**Each open app** is a media player named after its device. It appears when the app opens, and disappears when it closes. Lithium has no player of its own that runs without an app, so a closed app has no media player. An automation that plays music needs an app open: a TV or a desktop app left on works well.

An app's media player shows:

- the title, the artist and the album, and the cover;
- where the song or video is, and how long it is;
- its volume;
- `agents_allowed`: whether the app lets agents in. When **Let agents control this app** is off on that device, the app refuses Home Assistant's commands, and Home Assistant says so.

Lithium tells Home Assistant each change as it happens, over the server's event connection. Home Assistant doesn't poll. When the connection drops, the apps show as unavailable until it comes back, by itself.

**Each DLNA TV and speaker** your server found on the network is a media player too. Its controls act on what you sent it. Someone else's music on it stays theirs to control.

## Play your music

Open the media browser on a Lithium media player. It lists:

- your **music libraries**, then their artists, albums and songs;
- your **radio libraries**, with their stations and radios;
- your **playlists**.

Play an artist, an album, a song or a playlist, on an app or on a speaker. An app plays at most 500 songs of it, in order. Stations and radios play on apps only.

In automations, use **media_player.play_media** with the ids the browser shows, such as `lithium://item/12` for an album or `lithium://playlist/4` for a playlist.

## What Home Assistant can do with your token

The token acts as you, with the **Everyday use** level: your apps and your libraries, nothing of other people's. See [API tokens & scopes](/docs/tokens/).
