# Lithium for Home Assistant

A custom integration that shows the [Lithium](https://lithium.stream) apps you have open (the desktop app, a browser tab, the TV) and your server's DLNA TVs and speakers (Sonos groups included) as Home Assistant media players.

- **What plays, live:** title, artist, album, cover, position, duration and volume, pushed by the server over its event WebSocket (no polling), with a reconnect when it drops.
- **Controls:** play, pause, stop, next, previous, seek and volume.
- **Media browser:** your music libraries (artists, albums, songs), radio libraries (stations and radios) and playlists, to play on an app or a speaker. Stations and radios play on apps only.

The full guide: <https://lithium.stream/docs/home-assistant/>.

## Install

Copy `custom_components/lithium` into your configuration's `custom_components` folder, and restart Home Assistant.

HACS installs integrations from a repository whose root holds `custom_components/` and `hacs.json`. This folder is laid out that way, ready to be published as a repository of its own; HACS can't install it from inside Lithium's repository.

## Set up

1. In Lithium, open **Settings → Agents & API** and make a token with the **Everyday use** level (the `control` scope). A **Look only** token is refused.
2. In Home Assistant, **Settings → Devices & services → Add integration → Lithium**, and enter the server's address (such as `http://192.168.1.10:8730`) and the token.

## An app's media player exists only while the app is open

Lithium has no headless player: music and videos play in its apps. So each app's media player appears when the app opens and is removed when it closes. To play music from an automation, keep an app open somewhere (a TV, a desktop app), or play on a speaker.

An app refuses Home Assistant's commands while **Let agents control this app** is off on that device; the entity's `agents_allowed` attribute says which.

## Tests

The tests run against a stubbed Lithium server, with [pytest-homeassistant-custom-component](https://github.com/MatthewFlamm/pytest-homeassistant-custom-component) (Python 3.14):

```sh
python3.14 -m venv .venv && .venv/bin/pip install -r requirements_test.txt
.venv/bin/python -m pytest
```
