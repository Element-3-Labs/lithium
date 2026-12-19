# Proposal

## Why

The team doesn't know how many Lithium servers run, or how many apps people use with them. Downloads and stars say little about use. The owner chose an anonymous daily count, on by default, that carries no identifier of any kind, so the numbers can't be tied to a server, a person or a place finer than a country.

## What Changes

- The server sends, at most once a UTC day, one anonymous count to `POST https://lithium.stream/api/usage`: its version, operating system, how it was installed, whether it's its first count this ISO week and this month, and how many devices used it in the last 24 hours by kind (TV, desktop, phone, tablet, browser, other). The first count of a month also carries the devices of the last 30 days.
- Nothing identifies the server: no id (not even a random one), name, address, or counts of titles, users or libraries. Apps never contact us; only the server sends.
- A server setting, **Count this server in Lithium's usage numbers**, on by default, in the server's **Server** settings, with a "See what's sent" dialog showing the exact JSON of the next count. `LITHIUM_USAGE=off` turns it off too.
- lithium.stream gets `functions/api/usage.ts`: it validates the count strictly, limits it per IP, and forwards it to PostHog (EU) as a personless `server_active` event with a fresh random `distinct_id` per request, the country from Cloudflare, and no IP.
- The networking docs, the privacy policy and the website's feature catalog say so.

## Non-goals

- Counting anything in the apps, or any per-title, per-person or per-library number.
- A stable server identifier, even a random one (servers are counted by summing daily events and the first-of-week/month flags).
- First-run setup: none of its steps is about the server's settings (see design).
- Apple TV: it has no server settings.

## Capabilities

### New Capabilities
- `usage-count`: the server's anonymous daily usage count, its setting, and the lithium.stream relay that stores it.
