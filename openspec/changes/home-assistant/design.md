## Context

Open apps report what they show on their event connection; the server keeps the last report per app (`api/apps.rs`) and sends it as `app.report` to the person's other apps (`tell_others`). API tokens can already list (`GET /apps`) and command (`POST /apps/{id}/command`) their person's apps, and open the event WebSocket (`GET /events` is a read), but targeted events reach only device sessions named in `publish_to`, and tokens never report, so they were never named.

## Goals / Non-Goals

**Goals:**
- Home Assistant learns of every change without polling, through one WebSocket per server.
- The integration uses only routes that exist, with their real payloads.

**Non-Goals:**
- A lasting entity for a closed app: Lithium has no headless player.
- Pushes for everyone's apps to an admin's `full` token: it gets its person's only (it still lists everyone's with `GET /apps`; the integration keeps `mine` apps).
- Pushing speaker state: speakers are listed again every 30 s.
- Publishing to HACS: HACS installs from a repository whose root holds `custom_components/`.

## Decisions

- **Followers registry in `Apps`.** A token connection whose scope allows commanding apps (`control`, `manage`, `full`) of a local account registers its session as a follower of its user (counted per connection, removed on drop by a guard). `tell_others` adds the followers of the app's user to the targets. Alternative: a broadcast filtered per connection by user, which would put every report on every connection's channel; the targeted channel already exists.
- **Scope as the gate.** `read` tokens look but don't follow: following the apps is part of driving them, which `control` grants. This keeps what a read token sees unchanged.
- **Token check in the config flow:** `GET /apps` (401 → unknown token), then a command to app 0 (never exists): 404 for a token allowed to command, 403 for a read token. Nothing reaches an app.
- **Song references** are `s-<server public key>-<item id>`, the key from `GET /health`, as apps put them in their reports and take them in `play`.
- **Radios through `play`:** an app's `play` with a single station or radio reference plays it as the radio library page does. Alternatives: a new command type (server and client change for one case), or `navigate` then an action (stations have no title page action).
- **Covers:** `media_image_url` names the server's poster path; Home Assistant's proxy calls `async_get_media_image`, which fetches it with the token. Browse thumbnails go through `async_get_browse_image` the same way. Only paths under `/api/v1/` are fetched.
- **Speakers** are receivers of kind `dlna` or `speaker` (`GET /cast/receivers`); play sends `item_id` and, for songs, the queue (`POST /cast/{id}/play`); controls use `POST /cast/{id}/control` (`{"action", "value"}`), which acts only on what this person cast.

## Risks / Trade-offs

- [An app closes while Home Assistant is disconnected] → on reconnect the apps are listed again and the gone ones removed.
- [Large libraries] → browsing lists the first 500 titles of a library (`shortcut:` in `api.py`); playing sends at most 500 songs.
- [Commands while "Let agents control this app" is off] → the app refuses; the error shows its message and the `agents_allowed` attribute says why.
