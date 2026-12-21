# Proposal

## Why
At home, the apps reach the server by the address they were given: often a public domain behind a proxy, which sends every request out to the router and back in (hairpin). That path is slower, and on some routers it drops requests: on Claudy, an Apple TV at home lost a segment request every few minutes and showed "Reconnecting". The server already knows its address on the local network (`/cast/lan`, used for casting).

## What Changes
- **The apps use the server's home address at home, on their own.** Each app asks the server for its local-network address, checks that the server answering there is the same one (its key), and uses it while it answers. Away from home, or when it stops answering, the app goes back to the address it was given. It checks again when the app starts, comes back to the front, or the network changes.
- **An optional server setting, "Address on your home network"** (Server → Name and access, empty by default), for a server Lithium can't find on its own (in Docker, or listening only on itself). It shows the address found on its own. It also sets the address casting devices fetch from.
- Web-based apps (desktop, Android and Android TV, iPhone, Tizen, webOS, Xbox) and the Apple TV. A web page served over https can't call an http address (the browser forbids it), so there the check finds nothing and the page keeps its address. The page served by the server itself is left as it is.

## Capabilities

### New Capabilities
- None.

### Modified Capabilities
- `client-app`: the apps prefer the server's home address when it answers.

## Non-goals
- Finding servers on the network (that's `lan-discovery`).
- Remote (linked or friend) accounts: the home address is given to the server's own accounts only, as for casting.
