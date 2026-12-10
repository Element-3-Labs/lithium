---
title: Lithium on your phone
description: "Use Lithium from a phone's browser, add it to the home screen, and what the phone layout shows."
group: Get started
order: 3
builtOn: [react, hlsjs]
---

The iPhone, iPad and Android apps wrap this same app and keep music playing with the screen locked. They aren't in the stores yet: [build them yourself](/download/#dl-phone) for now. Until then, your phone's browser runs Lithium in a layout made for it.

## Open it

On your phone, open your server's address in Safari or Chrome: `{{server}}`. At home, use one of the addresses listed on a computer under your server's **Overview**, **System** tab, **Addresses**; away from home, see [Away from home](#away-from-home).

**Add it to your home screen** and it opens full screen, like an app, with its own icon:

- **iPhone and iPad (Safari):** the **Share** button, then **Add to Home Screen**.
- **Android (Chrome):** the **⋮** menu, then **Add to Home screen** (or **Install app**).

## What the phone layout shows

Below 768 pixels wide, Lithium switches to its phone layout (a narrow desktop window does too):

- **Tabs along the bottom:** **Home**, **Search**, **Music** (your music libraries and playlists), **Video** (movies, shows, Discover and the calendar) and **You** (your profile, settings, requests, offline, your other apps and the servers you manage). A page you open from a tab stays under it, with **Back** at the top.
- **Music:** a slim bar above the tabs, and a full-screen player with lyrics and a sleep timer. Swipe the bar to skip. See [Listening to music](/docs/music/).
- **Settings:** a list of sections; each opens as its own page.

### Server settings stay on the computer

On a phone, the servers you manage show their **Status**, **Requests** and **Downloads**: approve a request or check a download from the couch. Their other pages (libraries, indexers, users, backups and the rest) say they're made for a bigger screen; open them on a computer or a TV. Widen the window and they appear.

## Away from home

The phone reaches your server at the address you open. Away from home, that address must work from the internet:

- **A VPN to your home** (Tailscale, WireGuard): nothing to open on your router; use the server's home address.
- **Your own domain** behind a reverse proxy with HTTPS: see [Behind a reverse proxy](/docs/networking/#behind-a-reverse-proxy).

The apps will use [remote access](/docs/away-from-home/) instead, with no setup; they don't yet.
