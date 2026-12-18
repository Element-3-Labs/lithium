---
title: API tokens & scopes
description: "Give a script or an AI agent its own token, limited to reading, to everyday use, to running the server, or to everything you can do."
group: Build on it
order: 3
---

An API token lets a script or an agent use Lithium as you, without your password. Each token has a **scope** that caps what it may do. You can revoke it at any time without signing anything else out.

## Making a token

1. In the app, open **Settings → Agents & API**.
2. Choose **Make a token**, and give it a name that says where it's used, like "Claude on my laptop".
3. Pick its scope and when it expires: after 30 days, 90 days or a year, or **Never**, for a token that runs for good, like Home Assistant's. Through the API, `expires_days` takes 1 to 3650, or `null` for never.
4. Copy the token. It is shown **once**. The server keeps only a hash of it, so a lost token can't be shown again: revoke it and make another.

The same page lists your tokens with their scope, when each was last used and when it expires.

## Tokens from signing in

An agent you [connect with sign-in](/docs/mcp/#connect-an-agent) gets a token too, without you copying it. On your server's **Connect … to Lithium** page you choose who it acts as (you or one of your profiles), its scope and when it expires. It then appears in the same list, under the agent's name ("Claude Code"). A connection made for a profile says so ("As Robin"), and you revoke it there like your own. A profile can't connect agents itself: the account holder does it for them.

When such a token expires or is revoked, the agent asks you to sign in again.

Tokens are made and revoked only from a signed-in app, never with another token. A leaked token can't make more of itself.

## Scopes

A token can never do more than its owner. The scope narrows that further:

| Scope | For | May |
|---|---|---|
| **Read** | Dashboards, reports, an agent that only looks | Read everything its owner can see. Change nothing. |
| **Control** | Everyday agents and automations, [Home Assistant](/docs/home-assistant/) | Read, plus everyday actions: playlists, watched state and ratings, playing, casting, requests, and commanding open apps. |
| **Manage** | [Raycast](/docs/raycast/), an admin's agent | Control, plus running the server: downloads, deciding requests, jobs, scans and info refreshes, the wanted list. For admins only. |
| **Full** | Admin scripts, trusted agents | Everything its owner can do. An admin's full token can manage the server. |

A request outside the scope gets `403 Forbidden`. Each endpoint's page in the [API reference](/docs/api/) names the narrowest scope that may call it.

### Read

`GET`, `HEAD` and `OPTIONS` on any operation, plus four `POST`s that only read:

- `POST /items/playable`
- `POST /items/presence`
- `POST /items/present`
- `POST /playlists/smart/preview`

### Control

Everything Read allows, plus these writes. Paths are relative to `/api/v1`. `*` stands for one path segment, and a method of `*` means any method.

| Method | Path | What it covers |
|---|---|---|
| `*` | `/playlists` | Making playlists |
| `*` | `/playlists/*` | Renaming, editing or deleting a playlist |
| `*` | `/playlists/*/*` | A playlist's items, order and sharing |
| `*` | `/playlists/*/*/*` | Stopping sharing with someone |
| `*` | `/items/*/progress` | Where you stopped watching |
| `*` | `/items/*/watched` | Marking watched or unwatched |
| `*` | `/items/*/rating` | Rating a title |
| `POST` | `/items/*/playback` | Starting to play a title |
| `POST` | `/items/*/keep` | Keeping a streamed title for good (admins only) |
| `POST` | `/items/warm` | Getting the next songs ready to start at once |
| `POST` | `/files/*/playback` | Starting to play a file |
| `DELETE` | `/playback/*` | Stopping playback |
| `*` | `/cast/*/*` | Casting to a screen, and controlling the cast |
| `*` | `/cast/*/*/*` | A screen starting what was cast to it |
| `PUT` | `/cast/state` | A screen reporting what it plays |
| `POST` | `/requests` | Asking for a title |
| `DELETE` | `/requests/*` | Withdrawing a request |
| `POST` | `/requests/*/seen` | Hiding a request from "Now available" |
| `POST` | `/apps/*/command` | [Commanding an open app](/docs/mcp/#driving-open-apps) |
| `POST` | `/assistant/apply` | [Applying a change the assistant prepared](/docs/mcp/#the-assistant-runs-your-server) (admins; the change itself needs the token's scope) |

### Manage

Everything Control allows, plus these writes. They're admin operations, so the token's owner must be an admin of the server.

| Method | Path | What it covers |
|---|---|---|
| `*` | `/downloads`, `/downloads/*`, `/downloads/*/*` | Adding, pausing, resuming, ordering and removing downloads |
| `POST` | `/requests/*/accept`, `/requests/*/refuse` | Deciding requests |
| `POST` | `/activity/*/*` | Cancelling, pausing and resuming jobs |
| `POST` | `/libraries/*/scan` | Scanning a library |
| `POST` | `/libraries/*/metadata/refresh`, `/metadata/refresh` | Refreshing info |
| `*` | `/wanted`, `/wanted/*`, `/wanted/*/*` | The wanted list |

Everything else needs a Full token: changing libraries, users and server settings.

## What tokens can't do

- Make or revoke tokens.
- Appear as a device, or be driven as an app by an agent.
- Work on another server. A token is valid only on the server that issued it.

## Revoking

**Settings → Agents & API → Revoke** stops a token at once. The next request with it gets `401 Unauthorized`. A token past its expiry date stops the same way.

Device tokens (apps signed in) are separate: they're in **Settings → Devices**, and expire after 90 days without use.

## Using a token

Send it in the `Authorization` header:

```sh
curl -H "Authorization: Bearer {{token}}" {{server}}/api/v1/me
```

See [REST API](/docs/api/) for the rest, or connect an agent with [Agents & MCP](/docs/mcp/).
