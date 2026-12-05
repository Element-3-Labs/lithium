---
title: Several servers and friends' servers
description: "Use more than one server on a device, and share libraries with friends who run their own."
group: The big picture
order: 3
---

One device can use several Lithium servers, say a NAS and the desktop app's own server. And friends who run their own server can get access to some of your libraries.

## Several servers on one device

**Settings → Servers** lists every server this device uses. Each has its own sign-in: your account lives on the server, not on the device. Each shows how things stand:

- **Signed in as** *your name*: all is well.
- **Signed out**: choose **Sign in again**.
- **Can't be reached right now**: the server or its computer is off, or this device can't reach it from where it is.

The libraries of every server you're signed in to show side by side in the sidebar. Your progress and lists stay on the server each title comes from.

To add a server, choose **Add a server**: pick it from the servers found on your network, or type its address (shown in that server's settings, under **Server**).

A [household](/docs/household/) can span several servers you own or manage: sign in to the server here first, then add it under **Servers** in **Settings → Household**.

### Signing in and out

- **Sign out of this server** (in **Settings → Servers**) signs this device out of one server. The server stays listed.
- **Remove from this device** takes a server off the list, and its libraries stop showing here. Nothing changes on the server; you can add it again with its address.
- **Sign out** in **Settings → Account** signs this device out of all your servers at once. They stay listed, so you can sign in again.

### Setting up another device

Open **Settings → Servers → Link a device**: it shows an address and a code. On the new device, choose **From another device** and type them. The code works once, for 10 minutes. The new device gets its own sign-in on each server, which you can remove in [Your devices](/docs/away-from-home/#your-devices).

## Sharing with a friend who has their own server

A friend invite gives a friend access to the libraries you choose, from their own server. They don't make an account on yours and don't get a password for it.

On your side:

1. In your server's **Users**, choose **Invite someone**, pick **Watch** and the libraries they'll see, then **Create link**.
2. Copy the second link, under **Or, for a friend with their own Lithium server**, and send it to them. It starts with `lithium://join/`.

On their side:

1. They open **Settings → Shared with me**, paste the link under **Accept an invite**, and choose **Join**.
2. Their server contacts yours directly and encrypted, and both prove who they are. Your server then shows in their list as **Connected**.

The link works once, and stops working after the time you chose. Your server needs **Remote access** turned on for their server to reach it (see [Using Lithium away from home](/docs/away-from-home/)).

## What each side sees

- **You** see your friend in **Users**, marked **from** *their server's name*. A friend can only watch, never manage. **Edit** changes their libraries; they can't download media unless you allow it there.
- **Your friend** sees only the libraries you chose. They have their own progress and history on your server, separate from your household's.
- Your household stays private. Your friend doesn't see your people, and you don't see theirs.

To stop sharing, choose **Remove** next to them in **Users**: their access ends at once. On their side, **Remove** in **Shared with me** forgets your server; getting access back takes a new invite.

The Lithium apps don't list a friend's libraries yet: for now, **Shared with me** sets up and checks the access.

## Common questions

**Does my friend need a Lithium account?**
No. There are no Lithium accounts. Their own server vouches for them.

**Can a friend without a server watch my libraries?**
Send them the first link from **Invite someone** instead. It opens your server's address in a browser, where they create an account on your server. That address must be one they can reach from where they are.

**Why does a friend's server show "Can't be reached right now"?**
Their server or its computer is off, or its remote access is off. It shows **Connected** again once it answers.
