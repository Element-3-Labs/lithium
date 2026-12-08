---
title: Several servers
description: "Use more than one server on a device, and share your libraries with a friend."
group: The big picture
order: 3
builtOn: [iroh, dalek]
---

One device can use several Lithium servers, say a NAS and the desktop app's own server.

## Several servers on one device

**Settings → Servers** lists every server this device uses. Each has its own sign-in: your account lives on the server, not on the device. Each shows how things stand:

- **Signed in as** *your name*: all is well.
- **Signed out**: choose **Sign in again**.
- **Can't be reached right now**: the server or its computer is off, or this device can't reach it from where it is.

Under each signed-in server, **Your data: up to date** says your settings and lists are copied there.

The libraries of every server you're signed in to show side by side in the sidebar. Each server keeps a copy of your settings, progress and lists: see [Your data on every server](/docs/your-data/).

To add a server, choose **Add a server**: pick it from the servers found on your network, or type its address (shown in that server's settings, under **Server**).

Your [profiles](/docs/profiles/) follow you to every server you sign in to: once a server is added, choose which of its libraries each profile sees in **Settings → Profiles**.

### Signing in and out

- **Sign out of this server** (in **Settings → Servers**) signs this device out of one server. The server stays listed.
- **Remove from this device** takes a server off the list, and its libraries stop showing here. Nothing changes on the server; you can add it again with its address.
- **Sign out** in **Settings → Account** signs this device out of all your servers at once. They stay listed, so you can sign in again.

### Turning a server off for a while

Each server in **Settings → Servers** has a switch. Turn it off and the server stays signed in, but nothing from it shows on this device: its libraries, search results and profiles. Your data isn't copied to it either. Turn it back on and everything returns, without signing in again. The last server in use can't be turned off.

### Setting up another device

Open **Settings → Servers → Link a device**: it shows an address and a code. On the new device, choose **From another device** and type them. The code works once, for 10 minutes. The new device gets its own sign-in on each server, which you can remove in [Your devices](/docs/away-from-home/#your-devices).

## Common questions

**How do I share my libraries with a friend?**
In your server's **Users**, choose **Invite someone**, pick the libraries they'll see, then **Create link** and send it. It opens your server's address in a browser, where they create an account on your server. That address must be one they can reach from where they are. See [Profiles and users](/docs/profiles/).

**Can a friend who runs their own Lithium server use it to watch mine?**
Not yet. Linking friends' servers is coming.
