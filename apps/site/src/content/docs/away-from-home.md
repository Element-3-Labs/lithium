---
title: Using Lithium away from home
description: "How your server can be reached from outside your home, which devices are signed in, and what leaves your network."
group: The big picture
order: 4
---

Outside your home, your router normally blocks anyone from reaching your server. Lithium's **remote access** gets through without changing anything on the router: no port forwarding, no VPN, and no account with Lithium.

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

Today, remote access is what lets a [friend's server](/docs/friends-servers/) reach yours. Your own apps connect to your server by its address, so away from home they need an address that works from where you are.

With **Advanced** settings on, you can use a relay of your own. The **Server** settings also offer a **Public name**: a domain you own, so people find your server by name instead of by key. Both are optional; see [Networking & remote access](/docs/networking/#remote-access).

## Your devices

**Settings → Devices** shows **Your devices**: everywhere you're signed in, with when each was last used. The device you're on is marked **(this one)**.

- **Sign out** next to a device signs it out of that server.
- **Sign out all other devices** signs out everything but the device you're on.

Sign out anything you don't recognize. Devices unused for 90 days are signed out on their own. The list is per server: when you use several, pick one with the buttons at the top of the page.

## When it doesn't connect

Go through these in order:

1. **Is the server on?** Its computer must be awake. If the server runs in the desktop app, the app must be open.
2. **Is remote access on, and Reachable?** Look at **Status** in the server's **Server** settings, from a device at home.
3. **Is there an error under the switch?** Turning remote access off and on again restarts it.
4. **Does the device have internet?** Try another network, such as your phone's.
5. **For a friend's server**, look at **Settings → Shared with me** on their side. **Can't be reached right now** means one of the steps above. **Access removed by its owner** means they need a new invite.

## What leaves your network

While remote access is on, your server talks to:

- **the relays** and the address lookup service run by n0, the makers of the connection technology Lithium uses (or your own relay, if you set one). They help the two sides find each other, and pass encrypted traffic they can't read;
- **your router**, asked to open the way for direct connections;
- **friends' servers** you share with.

There is no Lithium-run service in between, and no account anywhere. For everything else the server talks to, see [What leaves your network](/docs/networking/#what-leaves-your-network).

## Common questions

**Do I need to open a port on my router?**
No. Remote access finds its way through on its own.

**Is it safe to leave remote access on?**
Connections are encrypted, and the server asks for the same sign-in as at home. Knowing your server's key isn't enough to see anything.

**What happens if I lose my server's key?**
It's kept in the data folder. If you rebuild the server without it, friends' servers no longer recognize yours. Back up the data folder, as [How Lithium fits together](/docs/how-it-fits/#backing-it-up) explains.
