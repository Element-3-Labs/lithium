---
title: Agents & MCP
description: "Connect Claude, Codex, Cursor or another AI agent to your server with a browser sign-in, let it build playlists and requests, and drive the Lithium apps you have open."
group: Build on it
order: 4
---

Lithium speaks the [Model Context Protocol](https://modelcontextprotocol.io) (MCP). An AI agent connected to your server can:

- search your libraries;
- build playlists and ask for titles;
- check downloads and the wanted list;
- drive the Lithium apps you have open: "play Sintel on the living-room TV".

The agent acts as you, within the [scope of its token](/docs/tokens/). It can do nothing you couldn't do yourself.

## Connect an agent

Give your agent the server's address, then sign in through your browser: no token to copy. The commands below use the address in **Your server**, at the top of this page. **Settings → Agents & API → Connect an agent** in the app shows the same, with your address filled in.

The first time the agent uses Lithium, your browser opens on your server:

1. Sign in, if this browser isn't already.
2. Choose who the agent acts as: you, or one of your profiles.
3. Choose what it may do (**Everyday use** suits most agents; see the [token levels](/docs/tokens/)) and when it stops working.
4. Press **Connect**. The agent is connected, and it shows on **Agents & API**, where you can disconnect it.

### Claude Code

```sh
claude mcp add --transport http lithium {{server}}/mcp
```

Then type `/mcp` in Claude Code, pick **lithium** and choose **Authenticate**.

### Codex

```sh
codex mcp add lithium --url {{server}}/mcp
codex mcp login lithium
```

### Claude Desktop and claude.ai

Open **Settings → Connectors → Add custom connector**, name it Lithium, give it `{{server}}/mcp`, then press **Connect**. Claude connects from Anthropic's servers, so your server must be reachable at a public `https` address, through your own domain or reverse proxy.

### Cursor and VS Code

**Agents & API** has an **Add to Cursor** and an **Add to VS Code** button. Or add this to `~/.cursor/mcp.json`:

```json
{ "mcpServers": { "lithium": { "url": "{{server}}/mcp" } } }
```

or to `.vscode/mcp.json`:

```json
{ "servers": { "lithium": { "type": "http", "url": "{{server}}/mcp" } } }
```

### With a token instead

Agents and scripts without browser sign-in use a token: make one on **Agents & API → New token**, and send it in the `Authorization` header.

```sh
claude mcp add --transport http lithium {{server}}/mcp \
  --header "Authorization: Bearer {{token}}"
```

The agent must be able to reach the server. On another network, put the agent on a machine that can, or expose the server behind your own HTTPS.

## The protocol

- **Endpoint:** `POST /mcp`, MCP's Streamable HTTP transport.
- **Stateless:** each request stands alone, and answers come as plain JSON (no event stream).
- **Methods:** `initialize`, `ping`, `tools/list` and `tools/call`.
- **Versions:** `2025-06-18`, `2025-03-26` and `2024-11-05`.
- **Sign-in:** a token in the `Authorization: Bearer` header, and nothing else. The browser's session cookie is ignored here, so a web page can't use the endpoint as you.
- **OAuth:** a call without a valid token gets `401` with `WWW-Authenticate: Bearer resource_metadata="…/.well-known/oauth-protected-resource/mcp"`. The server publishes its authorization-server metadata (`/.well-known/oauth-authorization-server`), lets clients register (`/oauth/register`, public clients), and signs them in with the authorization code flow and PKCE `S256` (`/oauth/authorize`, `/oauth/token`). The token it gives is an API token with the level and expiry the person chose; there's no refresh token, so an expired connection signs in again.

## Tools

Each tool is one or two calls to the [REST API](/docs/api/) with the agent's token, so permissions and scopes apply as they do everywhere. The last column is the scope a tool needs.

| Tool | What it does | Scope |
|---|---|---|
| `search` | Find movies, shows, artists and videos by title. | Read |
| `get_title` | One title with its files and details. | Read |
| `list_libraries` | The libraries you can see. | Read |
| `browse_library` | A library's titles: filter by words, unwatched or genre, and sort. | Read |
| `home` | Your home rows: continue watching, recently added, top picks, rediscover. | Read |
| `list_playlists` | Your playlists, Favorites and Later included, and those shared with you. | Read |
| `create_playlist` | Make a playlist. | Control |
| `add_to_playlist` | Add titles at the end of a playlist. Albums, shows and artists add all they hold. | Control |
| `find_to_request` | Find a movie, show or album to ask for, and whether it's already here or coming. | Read |
| `request_title` | Ask for a title the server doesn't have. | Control |
| `list_requests` | Your requests (admins: everyone's). | Read |
| `follow_title` | Add a movie or show to a library's wanted list. | Manage, admins |
| `list_wanted` | The wanted list and each entry's status. | Read |
| `list_downloads` | Downloads with their live progress. | Read |
| `add_download` | Start a download from a magnet link or a `.torrent` URL. | Manage, admins |
| `scan_library` | Look for new, changed or removed files in a library. | Manage, admins |
| `server_status` | The server's name, version and health. | Read |
| `list_apps` | The Lithium apps open now that you may drive. | Read |
| `app_navigate` | Open a page in an app. | Control |
| `app_command` | Tell an app what to do in words, as with its voice control. | Control |
| `app_player` | Pause, play, toggle, next, previous, stop, louder, softer, mute; seek, volume and jump with a `value` (seconds, 0 to 1, a queue index). | Control |
| `app_action` | Run one of the actions an app lists for what it shows. | Control |
| `api_operations` | Every operation of the API, optionally by tag. | Read |
| `api_call` | Call any operation of the API. | The operation's |

`api_operations` and `api_call` reach everything else the API offers, so an agent is never limited to the tools above. Answers are capped at 4 MiB.

## Driving open apps

Every Lithium app that's signed in and open reports what it shows to the server: the page, the title, what plays, and the actions available. An agent can then command it.

1. `list_apps` returns each open app with an `id`, the device's name, whose app it is, and its report.
2. The agent sends a command to an `id`:
   - **navigate**: open a page, like `/search?q=sintel` or `/title/<server>:<id>`;
   - **say**: a sentence, as said to the app's voice control: "play Sintel", "shuffle Out of It", "resume", "mark watched" (English or French);
   - **player**: pause, play, next, previous, stop, louder, softer or mute;
   - **action**: one of the actions the app listed: those of what's open (a title, the player), then the command palette's pages (`go:<path>`) and actions (`do:<action>`). Signing out isn't one;
   - **play**: songs by reference (`s-<server key>-<id>`, at most 500), as a new queue, from an `index` and a `position`;
   - **queue**: edit the queue the app reported: `move`, `remove`, `clear`, `shuffle`, `unshuffle`, `repeat`; or add songs without replacing what plays, with `next` (right after the current one) or `append` (after the other songs added, before the rest of the album or radio) and their `refs`.
3. The app carries it out and answers with what happened and its new report. If it doesn't answer within 10 seconds, the call fails with `504`.

Without MCP, the same goes through the API: `GET /api/v1/apps`, then `POST /api/v1/apps/{id}/command` with `{"type": "say", "text": "play Sintel"}`.

To drive them by hand from your Mac, see [Raycast](/docs/raycast/).

### Whose apps

- An agent sees and drives **your** open apps.
- **The owner and admins**, with a Full token, see the open apps of everyone with an account on the server too. Each is labeled with the person and the device, so you choose exactly which screen to command.
- Only apps signed in to an account of this server appear: a friend's account from their own server, and anything using an API token, never does.

### On the screen

- When an agent commands an app, the app shows a notice saying so, with a **Stop** button. Stop turns agent control off on that device.
- Each device has a **Let agents control this app** switch in **Settings → Devices**. It's on by default. When it's off, the app still appears in `list_apps` (its report says `agents: false`), but it refuses agents' commands. Your own other apps can still control it (see [Casting and remote control](/docs/casting/)).

## The assistant runs your server

The assistant in the apps uses these same tools for the owner and admins. Ask it "pause everything from that tracker", "approve Anna's requests" or "give Tom access to Kids", and it does it, as you.

- **Runs at once:** pausing, resuming, prioritizing and grabbing downloads, approving and declining requests, the wanted list, scans, metadata refreshes and fixing matches.
- **Waits for Apply:** anything that deletes, and every change to settings and users. A card under the answer says what will change and exactly what is sent. Nothing happens until you press **Apply**; **Cancel** drops it.
- **Never:** tokens, sign-ins, link codes, AI models, the assistant's own settings, restores, updates and your own account.

In **Server settings → AI models → Assistant**, a switch per group says what it may touch: Downloads, Requests, Wanted list, Library upkeep, Download settings, Indexers & subtitles, Users & access, and Libraries & server. All are on at first. Turned off, the assistant says so and changes nothing there. People who aren't admins keep an assistant that only proposes buttons. An assistant asked through a token stays within that token's scope.

## Security

- **Give each agent its own token**, named after where it runs. Revoke it when you stop using it.
- **Use the smallest scope that works.** Read can't change anything. Control can't delete libraries, start downloads or change settings.
- **Set an expiry** for tokens on machines you don't fully control.
- **Treat a token like a password.** Anyone holding it acts as you, within its scope.
- An agent works from what it reads, including titles, descriptions and names that others typed. Prefer Read or Control for agents that also browse the web or read untrusted text.
