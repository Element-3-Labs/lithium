---
title: Networking & remote access
description: "Ports, how apps find the server, reaching it from anywhere, behind a reverse proxy, network shares, and what leaves your network."
group: Run it
order: 2
builtOn: [iroh, mdns, hickory, igdNext]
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

Remote access lets your server be reached by its key, directly and encrypted, without port forwarding, a VPN or an account with Lithium. It is on unless you turn it off in the server's **Server** settings.

The apps don't use it yet; they will. For now, away from home, they connect to your server by an address that works from where you are.

How it works:

- **The server's key is its address.** Each server has a key pair, kept in `identity.key`. Apps and other servers dial it by its public key, so the address doesn't change when your home IP does.
- **Connections are direct when they can be.** The servers use [iroh](https://www.iroh.computer/) over QUIC. They find a direct path through routers (hole punching), with the router's help (port mapping) when it offers it.
- **A relay when they can't.** When no direct path exists, traffic goes through a relay. It stays end-to-end encrypted: the relay can't read it. By default these are the public relays run by iroh's makers, [n0](https://n0.computer/). The **Remote access** card in the **Server** settings takes the address of a relay of your own instead: iroh's [relay guide](https://docs.iroh.computer/concepts/relays) explains what relays do and how to run one.
- **The same API.** Over this connection the server answers the same HTTP API as on your network, with the same sign-in and permissions.

### A name instead of a key

A server can also be found by a domain you own, proven with a DNS record. No Lithium service is involved:

```
_lithium.{{host}}  TXT  "lithium=1 key=<your server key>"
```

The **Server** settings show the exact record to add, and whether it checks out. The name only points to the key, and the key is what's verified. A hijacked DNS record can at worst send someone to a server that isn't yours, and the connection then fails visibly.

## Behind a reverse proxy

To reach your server at your own domain with HTTPS, put a reverse proxy in front of its port: Caddy, nginx, Nginx Proxy Manager or Traefik. The server itself speaks plain HTTP. Whatever the proxy, it needs to:

- **send plain HTTP** to the server's address and port (`http://`, not `https://`);
- **pass WebSockets**: the apps get live updates (download progress, scans, remote control) at `/api/v1/events`;
- **accept large uploads**: restoring a backup from a file sends the whole backup;
- **not buffer, and wait**: music, video and live events stream for a long time.

In the examples, the server runs at `192.168.1.10:8730` and your domain is `media.example.com`. Give the server's computer a fixed address on your network (a DHCP reservation in your router) so the proxy keeps finding it.

**Caddy** gets the HTTPS certificate and handles WebSockets and uploads by itself:

```
media.example.com {
    reverse_proxy 192.168.1.10:8730
}
```

**nginx:**

```
server {
    listen 443 ssl;
    server_name media.example.com;
    # ssl_certificate and ssl_certificate_key: from certbot, or your own

    client_max_body_size 0;

    location / {
        proxy_pass http://192.168.1.10:8730;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_buffering off;
        proxy_read_timeout 1h;
    }
}
```

**Nginx Proxy Manager**, in the proxy host:

- **Details:** **Scheme** `http`; **Forward Hostname / IP** the address alone (`192.168.1.10`, without `http://` or a port); **Forward Port** `8730`; **Websockets Support** on.
- **SSL:** request a Let's Encrypt certificate, and turn on **Force SSL**.
- **Advanced:** `client_max_body_size 0;` and `proxy_buffering off;`.

### When it doesn't work

- **502 Bad Gateway:** the proxy can't reach the server. Test from the proxy's machine, and from inside its container if it runs in Docker: `curl -I http://192.168.1.10:8730/`.
  - **No answer:** a network problem between the two. Look for Wi-Fi client isolation or a guest network (common when the server's computer is on Wi-Fi), separate networks or VLANs, a firewall on either machine, or a server address that changed. A Docker container may also be on a network that doesn't reach your other machines.
  - **It answers `200`:** the proxy's settings. The scheme is `https` instead of `http`, or the address field also holds `http://` or the port.
- **The page loads but nothing updates live** (download progress stands still): WebSockets aren't passed.
- **Restoring a backup from a file fails** (`413`): the upload limit.

Testing from the server's own computer doesn't tell you much: it reaches itself even when nothing else can.

## Invites

- **Household:** an invite link (`{{server}}/join/<code>`) opens a page where the person creates an account on your server.

Invites are single-use and expire (1 to 30 days, 7 by default). Pending ones can be revoked. Removing an account cuts its access at once.

## Network shares

A library can live on a NAS or another computer without mounting anything: the server signs in to the share itself (SMB 2 and 3).

1. **Network shares → Add a network share**: the address (`smb://nas.local/media`), a username and a password. *Test connection* tries them.
2. **Libraries → Add library**: choose the share in the folder picker, then a folder in it.

The share's password is stored encrypted, with a key kept in `secrets.key` in the data folder. A copy of the database alone can't reveal it. The API never returns it.

A share that stops answering marks its library *Offline*, keeping its items, instead of blocking anything. Changes made from other computers show up within seconds. Every share is also checked every five minutes. Writes (imports, renames, artwork) go to a temporary name first, so a failed write never leaves a half-written file.

Not supported yet: Kerberos sign-in, and one share used with two different accounts.

## What leaves your network

Lithium has no account, no tracking and no Lithium-run service in the path of your media. The server talks to the outside world only for these:

- **Details and artwork** from metadata services (such as TMDB, TVDB, TVmaze, OMDb and MusicBrainz), looked up by title or id.
- **The sources you add**, when it searches them, and **torrent peers**, when it downloads. Lithium ships with no sources: what it searches is what you configured.
- **Remote access**: iroh's relays and address lookup, while remote access is on.
- **Your router**, asked to forward ports (UPnP).
- **FFmpeg**, downloaded once from the project's releases when the machine has none.
- **Updates**: the desktop app checks the project's releases when it starts.
- **AI**, only if you set up a model, and only with the service you chose.
- **Feedback**, only when you send a feature request or an issue from the app.
- **Usage count**: once a day, the server sends lithium.stream an anonymous count: its version, its system (macOS, Linux, Windows), how it was installed (desktop app, server app, Docker, archive), whether it's its first count this week and this month, and how many devices used it in the last 24 hours, by kind (TV, desktop, phone, tablet, browser, other); the first count of a month adds the devices of the last 30 days. No id, name or address of the server, and nothing about titles, people or libraries. The apps send nothing. **Server → Usage count** shows the exact count and turns it off; `LITHIUM_USAGE=off` turns it off too.

The [privacy policy](/privacy/) has the full picture.
