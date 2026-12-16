---
title: REST API
description: "The API every Lithium app is built on: signing in, errors, paging, live events, and every endpoint by feature."
group: Build on it
order: 1
builtOn: [axum, hyper, utoipa]
---

Every Lithium app uses the same HTTP API, and so can your scripts. Anything you can do in the app, the API does too, with the same permissions.

- **Base URL:** `{{server}}/api/v1`
- **Format:** JSON in and out.
- **Signing in:** a bearer token in the `Authorization` header, or the web app's session cookie. See [Authentication](#authentication).
- **Errors:** [problem details](#errors), `application/problem+json`.
- **Description:** an OpenAPI 3.1 document at `{{server}}/api/v1/openapi.json`. The endpoints below are generated from it.

## Authentication

Each request carries a token in the `Authorization` header:

```sh
curl -H "Authorization: Bearer {{token}}" {{server}}/api/v1/libraries
```

There are two kinds of token:

- **API tokens**, for scripts and agents. Make one in the app under **Settings → Agents & API**. Pick its scope (read, control, manage or full) and an expiry. See [API tokens & scopes](/docs/tokens/).
- **Device tokens**, which the apps get when someone signs in. Use these only for something that acts like an app.

A device token comes from signing in:

```sh
curl -X POST {{server}}/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username": "alex", "password": "…", "device_name": "My script"}'
```

```json
{ "token": "lit_…", "user": { "id": 1, "username": "alex", "role": "owner", … } }
```

The session then appears in **Settings → Devices**, where it can be signed out. Repeated wrong passwords are slowed down, with `429 Too Many Requests`.

In a browser on the server's own address, signing in also sets a session cookie, so the web app needs no header. Other origins must send the header.

A few operations need no token: the server's health and identity, the setup status, and signing in. Their pages mark them **Public**. Every other endpoint names the narrowest [token scope](/docs/tokens/#scopes) that may call it, and whether only admins may.

## Errors

Errors are [problem details](https://www.rfc-editor.org/rfc/rfc9457) with the type `application/problem+json`:

```json
{ "type": "about:blank", "title": "Bad Request", "status": 400, "detail": "password must be 8 to 1024 characters" }
```

| Status | Means |
|---|---|
| `400` | The request is wrong; `detail` says how. |
| `401` | No token, or one that's expired or revoked. |
| `403` | The person, or the token's scope, doesn't allow this. |
| `404` | Not found, or not visible to this person. |
| `409` | Conflicts with the current state, like a name already taken. |
| `429` | Too many attempts. `Retry-After` says how many seconds to wait. |
| `500` | Something broke on the server. The details are in the server's log, never in the response. |

## Paging

Long lists take `limit` and `offset`, and answer with the page and the total:

```sh
curl -H "Authorization: Bearer {{token}}" \
  "{{server}}/api/v1/libraries/3/items?limit=50&offset=100&sort=added"
```

```json
{ "items": [ … ], "total": 1234 }
```

Each endpoint's page gives its default and maximum page size. [Items in a library](/docs/api/items/#list_library_items), for instance, come 100 at a time by default, 500 at most.

## Live events

The server pushes what changes over a WebSocket at `/api/v1/events`: download progress, scans, new metadata and so on. Apps use it to update without polling.

The first message is `hello`. Every later message has the same shape:

```json
{ "type": "hello", "data": { "version": "0.1.0", "server_id": "…" } }
{ "type": "download.progress", "data": { … } }
```

| Event | When |
|---|---|
| `activity` | The server's background jobs changed. |
| `library.scan` | A library scan started, progressed or finished. |
| `metadata.progress`, `artwork.progress`, `pictures.progress`, `genres.progress` | Background work on details, artwork, picture sizes and music genres moved on. |
| `metadata.updated` | A title's details or artwork changed. |
| `organize.progress`, `organize.finished` | Renaming and moving files is under way, or done. |
| `download.progress` | Downloads moved on. |
| `download.completed`, `download.imported` | A download finished, or was moved into its library. |
| `download.stalled`, `download.failed` | A download stopped making progress, or failed. |
| `item.stream` | A title of a streaming library is being prepared to play. |
| `wanted.changed` | The wanted list changed. |
| `request.changed` | A request was made, approved, declined or fulfilled. |
| `playlist.changed` | A playlist changed. |
| `share.status` | A network share went offline or came back. |

Some events go only to the devices they concern: `cast.play`, `cast.control` and `cast.state` (casting between apps), and `app.command` (an [agent driving an app](/docs/mcp/#driving-open-apps)).

`app.report` (`{"id": <app id>, "report": …}`, with `report` null when the app closes) tells what one of your open apps shows and plays, each time it changes. It goes to your other apps, and to your tokens of the Control scope or more, so [Home Assistant](/docs/home-assistant/) follows your apps without polling. A Read token doesn't get it, and nobody gets another person's.

Ignore types you don't know: new ones are added over time.

WebSocket clients can't always set headers, so the token travels as a subprotocol. Offer `lithium` and `bearer.<token>`:

```js
const ws = new WebSocket('{{ws}}/api/v1/events', ['lithium', `bearer.${token}`])
ws.onmessage = (e) => {
  const { type, data } = JSON.parse(e.data)
  if (type === 'download.progress') console.log(data)
}
```

The server answers with `lithium` alone, never echoing the token. It pings every 30 seconds, and closes a connection that stops answering or falls too far behind. Reconnect when that happens. A revoked or expired token's connection closes too, within 30 seconds, with code `1008`.

## Versioning

The version is in the path: `/api/v1`. The OpenAPI document's `info.version` is the version of the server that serves it. New endpoints, fields and event types are added over time, so ignore what you don't know.

## OpenAPI

The document at `/api/v1/openapi.json` describes every operation, parameter and schema of the server you ask. `lithium-server --openapi` prints the same document without starting a server.

Feed it to any OpenAPI tool to generate a client. Lithium's own apps use [openapi-typescript](https://openapi-ts.dev/) and `openapi-fetch` (`packages/api-client` in the repository):

```ts
import createClient from 'openapi-fetch'
import type { paths } from './schema' // npx openapi-typescript {{server}}/api/v1/openapi.json -o schema.d.ts

const api = createClient<paths>({ baseUrl: '{{server}}', headers: { Authorization: `Bearer ${token}` } })
const { data } = await api.GET('/api/v1/search', { params: { query: { q: 'sintel' } } })
```

## Over remote access

Apps away from home reach the same API through [remote access](/docs/networking/#remote-access). It has the same operations and the same tokens. Only the transport changes.
