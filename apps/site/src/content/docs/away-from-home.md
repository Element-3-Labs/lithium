---
title: Using Lithium away from home
description: "How your server can be reached from outside your home, which devices are signed in, and what leaves your network."
group: The big picture
order: 4
builtOn: [iroh]
---

Outside your home, your router normally blocks anyone from reaching your server. Lithium's **remote access** gets through without changing anything on the router: no port forwarding, no VPN, and no account with Lithium. It's built on [iroh](https://www.iroh.computer/), an open-source networking library made by [n0](https://n0.computer/).

## Remote access

Remote access is on unless you turn it off. To check it, open your server's settings and go to **Server**, then **Remote access**. The switch is called **Reach this server from anywhere**.

How it works, in short:

- **Your server is known by its key.** Every server has a unique key, a long string of letters and digits made the first time it starts. Other servers find yours by that key, so it doesn't matter when your home's internet address changes.
- **Direct when possible.** The two sides look for a direct path through both routers, and ask your router to open the way when it allows that.
- **A relay when not.** Some networks don't allow a direct path. Then the traffic goes through a relay, a computer on the internet that passes it along. Everything is encrypted from end to end, so the relay can't read it.

Under the switch, **Status** tells you where things stand:

- **Reachable**: it works.
- **Reachable on the local network; looking for a relay**: it's still connecting. If it stays this way, check the server's internet connection.
- **Starting…**: it has just been turned on.

The apps don't use remote access yet; they will. For now, they connect to your server by its address, so away from home they need an address that works from where you are: a VPN to your home, or your own domain [behind a reverse proxy](/docs/networking/#behind-a-reverse-proxy). On a phone, see [Lithium on your phone](/docs/phone/).

In the same **Remote access** card, you can use a relay of your own: iroh's [relay guide](https://docs.iroh.computer/concepts/relays) explains how to run one. It also takes a **Public name**: a domain you own, so people find your server by name instead of by key. Both are optional; see [Networking & remote access](/docs/networking/#remote-access).

## Your devices

**Settings → Devices** shows **Your devices**: everywhere you're signed in, with when each was last used. The device you're on is marked **(this one)**.

- **Sign out** next to a device signs it out of that server.
- **Sign out all other devices** signs out everything but the device you're on.

Sign out anything you don't recognize. Devices unused for 90 days are signed out on their own. The list is per server: when you use several, pick one with the buttons at the top of the page.

## Sharing a link

On a title, an artist, an album, a person, a playlist or a collection, **Copy link** in the page's **⋯** menu copies a link to it, such as `https://lithium.stream/open#https://media.example.com/title/…`. On a TV, **Share link…** shows it as a QR code to scan with a phone.

- It opens in the Lithium app when it's installed (iPhone, iPad, Android, desktop), else in the browser, at your server's address.
- The option shows only when your device reaches the server at an address that works from outside your home, such as your own domain. With a home address (`192.168.…`, `den.local`), there's none.
- Everything after `#` stays in the browser: lithium.stream never sees your server's address or the page. It sends no analytics.
- Whoever opens it needs an account on your server, or an [invite](/docs/networking/#invites); someone not signed in signs in first, then lands on the page.

## When it doesn't connect

Go through these in order:

1. **Is the server on?** Its computer must be awake. If the server runs in the desktop app, the app must be open.
2. **Is remote access on, and Reachable?** Look at **Status** in the server's **Server** settings, from a device at home.
3. **Is there an error under the switch?** Turning remote access off and on again restarts it.
4. **Does the device have internet?** Try another network, such as your phone's.

## What leaves your network

While remote access is on, your server talks to:

- **the relays** and the address lookup service run by [n0](https://n0.computer/), the makers of [iroh](https://www.iroh.computer/) (or your own relay, if you set one). See [how iroh's relays work](https://docs.iroh.computer/concepts/relays). They help the two sides find each other, and pass encrypted traffic they can't read;
- **your router**, asked to open the way for direct connections.

There is no Lithium-run service in between, and no account anywhere. For everything else the server talks to, see [What leaves your network](/docs/networking/#what-leaves-your-network).

## Common questions

**Do I need to open a port on my router?**
Not for remote access: it finds its way through on its own. But until the apps use it, they need an address for your server that works from where you are.

**Is it safe to leave remote access on?**
Connections are encrypted, and the server asks for the same sign-in as at home. Knowing your server's key isn't enough to see anything.

**What happens if I lose my server's key?**
It's kept in the data folder. If you rebuild the server without it, the server gets a new key. Back up the data folder, as [How Lithium fits together](/docs/how-it-fits/#backing-it-up) explains.
