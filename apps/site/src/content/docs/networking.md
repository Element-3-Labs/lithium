---
title: Networking & remote access
description: "Ports, how apps find the server, reaching it from anywhere, friends' servers, network shares, and what leaves your network."
group: Run it
order: 2
---

## Ports

| Port | Protocol | What | Change it |
|---|---|---|---|
| `8730` | TCP (HTTP) | The web app, the API, live events and the MCP endpoint. | `--port` |
| `6881` | TCP and UDP | The torrent engine, for peers. | The server's **Download settings** |
| `5353` | UDP (mDNS) | Announcing the server on the local network. | `--discovery false` turns it off |

Remote access uses UDP too, on ports it picks itself (below). Nothing needs forwarding by hand.

The torrent engine asks your router to forward its port (UPnP). If the router says the port is taken, it tries up to three others. **Download settings** shows whether peers can reach it.

## Finding servers on your network

The server announces itself as `_lithium._tcp` over mDNS, the protocol printers and AirPlay speakers use. Apps on the same network list it without typing an address.

Turn it off with `--discovery false`. Apps can then still connect by address: `{{server}}`.

The server also finds smart TVs, game consoles and Kodi on the network (DLNA, over SSDP), so you can cast to them.

## Remote access

Remote access lets friends' servers reach yours directly and encrypted, without port forwarding, a VPN or an account with Lithium. It is on unless you turn it off in the server's **Server** settings.

The apps don't use it yet: away from home, they connect to your server by an address that works from where you are.

How it works:

- **The server's key is its address.** Each server has a key pair, kept in `identity.key`. Apps and other servers dial it by its public key, so the address doesn't change when your home IP does.
- **Connections are direct when they can be.** The servers use [iroh](https://www.iroh.computer/) over QUIC. They find a direct path through routers (hole punching), with the router's help (port mapping) when it offers it.
- **A relay when they can't.** When no direct path exists, traffic goes through a relay. It stays end-to-end encrypted: the relay can't read it. By default these are the public relays run by iroh's makers (n0). With **Advanced** settings on, the **Server** settings take the address of a relay of your own instead.
- **The same API.** Over this connection the server answers the same HTTP API as on your network, with the same sign-in and permissions.

### A name instead of a key

A server can also be found by a domain you own, proven with a DNS record. No Lithium service is involved:

```
_lithium.{{host}}  TXT  "lithium=1 key=<your server key>"
```

The **Server** settings show the exact record to add, and whether it checks out. The name only points to the key, and the key is what's verified. A hijacked DNS record can at worst send someone to a server that isn't yours, and the connection then fails visibly.

## Household and friends

- **Household:** an invite link (`{{server}}/join/<code>`) opens a page where the person creates an account on your server.
- **Friends with their own server:** a friend invite (`lithium://join/<server key or name>/<code>`) is pasted into the friend's own server. Their server connects to yours by key, and both sides prove who they are in the encrypted handshake. Your server then makes a *remote account* for the friend, limited to the libraries you chose. Their apps show your libraries next to theirs, streaming from your server directly.

Invites are single-use and expire (1 to 30 days, 7 by default). Pending ones can be revoked. Removing a friend's account cuts their access at once.

## Network shares

A library can live on a NAS or another computer without mounting anything: the server signs in to the share itself (SMB 2 and 3).

1. **Network shares → Add a network share**: the address (`smb://nas.local/media`), a username and a password. *Test connection* tries them.
2. **Libraries → Add library**: choose the share in the folder picker, then a folder in it.

The share's password is stored encrypted, with a key kept in `secrets.key` in the data folder. A copy of the database alone can't reveal it. The API never returns it.

A share that stops answering marks its library *Offline*, keeping its items, instead of blocking anything. Changes made from other computers show up within seconds. Every share is also checked every five minutes. Writes (imports, renames, artwork) go to a temporary name first, so a failed write never leaves a half-written file.

Not supported yet: Kerberos sign-in, and one share used with two different accounts.

## What leaves your network

Lithium has no account, no telemetry and no Lithium-run service in the path of your media. The server talks to the outside world only for these:

- **Details and artwork** from metadata services (such as TMDB, TVDB, TVmaze, OMDb and MusicBrainz), looked up by title or id.
- **The sources you add**, when it searches them, and **torrent peers**, when it downloads. Lithium ships with no sources: what it searches is what you configured.
- **Remote access**: iroh's relays and address lookup, while remote access is on.
- **Your router**, asked to forward ports (UPnP).
- **FFmpeg**, downloaded once from the project's releases when the machine has none.
- **Updates**: the desktop app checks the project's releases when it starts.
- **AI**, only if you set up a model, and only with the service you chose.
- **Feedback**, only when you send a feature request or an issue from the app.

The [privacy policy](/privacy/) has the full picture.
