---
title: Several servers
description: "Use more than one server on a device, share your libraries with a friend, and link your server with a friend's."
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

## Linking your server with a friend's

When a friend runs Lithium too, link your two servers. Your friend's films, shows and music then appear in your own libraries, for the people you choose. Nobody needs an invite or a second server in their app. It's all set up by the two admins, in **Server → Settings → Linked servers**. One code links both ways: each of you picks what the other sees.

### Making the code

1. Choose **Make a code**.
2. Pick the libraries their server sees.
3. Pick how many **streams at once** it can play, and the **quality of each stream**. These spare your upload and your computer.
4. Choose **Make a link code**, and send the code to your friend's admin. It works once, for a week.

Each linked server is listed with what it plays now and its recent titles, never who watches. **Change** its libraries and limits, or **Unlink** it: its people stop seeing your titles, and yours stop seeing theirs.

**They can download files to their server** is off: turn it on to let their admins copy the original files of the libraries they see. What they downloaded stays theirs, even once unlinked. Titles they downloaded are marked **(downloaded)** in the link's recent titles.

Give your server an HTTPS address under **Direct address** (optional), and your friend's apps stream from it directly. Without one, streams go through their own server.

### Using a friend's code

1. Paste the code your friend sent in **Link code from the other server**.
2. Pick the libraries of yours their server sees, with the same limits, and choose **Link**.

### Choosing where their titles show

For each of their libraries, choose where it shows: in one of your libraries of the same kind (their "Films" in your "Movies"), in a new library, or **not shown**.

Their titles then appear in that library, with your own posters and info. A film you both have shows once: the best copy plays, and the title's **⋯** menu offers **Play from** each server. The people who see that library see them, within their age limits. Their progress and watch history stay on your server.

When your friend's server is off, its titles say **not reachable now**, and your own copies still play. When your friend has as many streams playing as they allow, a play says so.

### Downloading from a friend's server

When your friend's admin allows it, admins see **Download to** *your server* on each title your friend has and you lack: a film, a show, a season, an episode, an artist, an album or a song. It's also in the titles' menus. It appears once your server has checked the link: choose **Check now** in **Linked servers** to see it at once.

1. Choose **Download to** *your server*. You see how many files come, their size, and where they go.
2. Choose **Download**. If the title is in a library made for the link, first choose one of your own libraries of that kind.

Only what you lack comes. Files take the same names and folders as your other downloads, with their subtitles, lyrics and cover. Follow them in **Server → Downloads**, under **From linked servers**, where you can pause, retry or cancel. If your friend's server goes off, the download waits and goes on where it stopped.

The title then plays from your server. It keeps its place in favorites and playlists, and stays if you unlink.

Link only with people you trust: your files play on their side.

## Common questions

**How do I share my libraries with a friend?**
In your server's **Users**, choose **Invite someone**, pick the libraries they'll see, then **Create link** and send it. It opens your server's address in a browser, where they create an account on your server. That address must be one they can reach from where they are. See [Profiles and users](/docs/profiles/).

**Can a friend who runs their own Lithium server use it to watch mine?**
Yes: [link your servers](#linking-your-server-with-a-friends). Their people then see your shared libraries inside their own.
