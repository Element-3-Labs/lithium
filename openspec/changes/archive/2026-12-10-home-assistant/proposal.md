## Why

People who run Home Assistant want Lithium in it: what plays on the TV or the desktop app on their dashboards, its controls in their automations, and their music to start from Home Assistant. Lithium already lists and commands open apps for API tokens (`GET /apps`, `POST /apps/{id}/command`), but a token only learns what changed by polling, and Home Assistant has no integration for it.

## What Changes

- **Server:** an API token of the `control` scope or more (`manage`, `full`) that opens the event WebSocket gets `app.report` for its person's open apps, each time one reports what it shows and plays (and `null` when it closes), like the person's other apps. A `read` token doesn't, and no token hears another person's apps. Nothing else changes: the same auth checks, the same `/apps` and command rules.
- **Web:** an app's `play` command takes a radio library's station or radio sent alone (a station plays live, a radio starts its music), so Home Assistant can play radios; the "Everyday use" level in Settings → Agents & API says it's the one Home Assistant needs.
- **Home Assistant integration** (`integrations/home-assistant/`, a custom integration with `hacs.json`): a config flow (server address and token, checked against the server, with errors for an unreachable server, an unknown token and a look-only token); a `media_player` per open app, fed by the event WebSocket with reconnects, with title, artist, album, cover (through Home Assistant's image proxy, fetched with the token), position, duration and volume, and play, pause, stop, next, previous, seek and volume through app commands; a `media_player` per DLNA TV or speaker (Sonos groups included), driven with the cast API; a media browser of music libraries, radio libraries and playlists that plays on an app or a speaker. Tested with pytest against a stubbed Lithium; a CI job runs it.
- **Docs:** `/docs/home-assistant/`, linked from the docs index, the tokens and API pages and the features catalog.

## Capabilities

### New Capabilities
- `home-assistant`: Lithium's open apps and speakers in Home Assistant, followed live through the event connection of a `control` token.

### Modified Capabilities

## Impact

- Server: `api/apps.rs` (tokens following their person's apps), `events.rs` (a `control`+ token's connection registers as a follower). OpenAPI description of `/events` updated.
- Web: `lib/agentControl.ts` (stations and radios in `play`), `pages/settings/agents.tsx` (hint).
- New: `integrations/home-assistant/`, `apps/site/src/content/docs/home-assistant.md`; CI job `home-assistant` in `lithium-ci.yml`.
- Tests: `tests/it/apps.rs`; `lib/agentControl.test.ts`; e2e `agents.mjs` and `radio.mjs`; pytest in `integrations/home-assistant/tests`.
