# Design

## Where the address comes from
`GET /cast/lan` already gives the server's local-network address to its own accounts, from the `Host` the request came in on or the address the system routes out from, on the port it listens on. It now returns the `home_address` setting first when an admin set one. `GET /settings/server` shows both (`home_address`, `home_address_found`); `PUT` takes `home_address` (an `http(s)://host[:port]` address; empty removes it).

## How an app switches
A server's entry keeps `url`, the address in use. While it uses the home address, `address` holds the one the person gave, and `home` remembers the home address (so it can be tried even when the public address doesn't answer from inside, as with a router that drops hairpin traffic). The device keeps `address ?? url` as the address, plus `home`: a restart begins on the given address and switches again after a check.

`findHome` (`packages/core/src/homeAddress.ts`) decides: it asks the server (through the address in use, 3 s at most) for its home address and, at the same time, probes the remembered one's `/health` (2 s). The server's answer wins when it answers there (an admin changed it); else the remembered one; else the app goes back to the given address. A server on the device itself (`localhost`, `127.*`) is never moved. Changing `url` re-creates the server's API client in both apps, so every request and stream URL follows.

## When
- Web (`lib/homeAddress.ts`): at start, when a server is signed in to, when the page comes back to the front, on `online`, and on a network change (`navigator.connection` where it exists).
- Apple TV: at start and when the app comes back to the front.

## Limits
- shortcut: a request failing on the home address between two checks fails like any other until the next check (front, network change); a check after each failure would need a debounce against the reachability store.
- A page over https can't fetch http: the probe fails and the page keeps its address. The page served by the server (`url` empty) is never switched.
