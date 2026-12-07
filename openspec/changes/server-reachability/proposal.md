# Proposal

## Why

The client app mixes media from several servers. When one stops answering, its rows quietly shrink, its libraries vanish from the sidebar if it was down at start, and its library page fails with no message. People can't tell a sleeping server from missing media. The owner also has no way to say why ("the NAS sleeps at night").

Implements PRD W1–W3 (home, library, detail on every client) and G7 (several servers on one device).

## What Changes

- **The client knows, live, which servers answer.** No new polling:
  - the events socket each signed-in server already has reports when it stays closed (confirmed with one health request);
  - any request that can't reach a server marks it down, and any answer marks it up;
  - a device with no network counts every server as down.
- **One calm sign, everywhere their content shows:** the `Unplug` icon and "‹Server› isn't answering".
  - Media tiles from that server are dimmed with a small round mark, except titles downloaded to this device.
  - Its libraries stay in the sidebar (cached), with the icon.
  - Home has one quiet line naming the servers that are down, with **Try again**.
  - Its library and title pages show an empty state instead of an error.
  - Settings → Servers shows the live status.
  - When the server comes back, everything returns by itself.
- **The owner's message:** owners and admins can write a short message, shown in those places while the server is down.
  - Clients keep the latest copy from `GET /api/v1/me` (field `unavailable_message`) and from a `server.changed` event.
  - It is set in the server settings next to the name: 280 characters at most.

## Non-goals

- Polling servers in the background, or telling people when a server comes back (it just reappears).
- Hiding the content of a down server: it stays visible, dimmed, so people know it exists.
- Scheduled maintenance windows; the message is free text.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `client-app`: adds "Servers that don't answer".
- `server-runtime`: adds the owner's message for when the server is unavailable.

## Impact

- **Web:**
  - `lib/session.ts`, `lib/events.ts`, `lib/servers.ts`, `lib/libraries.ts`;
  - `PosterTile`, `TileBadge`, `AppNav`, `HubLibraries`, a new `ServerDown` component;
  - pages: home, library, title, settings/servers, server settings, playlists.
- **Server:** `api/server_settings.rs`, `api/me.rs` (the `/me` response gains `unavailable_message`), a test. Regenerate `packages/api-client`.
