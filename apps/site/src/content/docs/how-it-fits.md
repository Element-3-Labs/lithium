---
title: How Lithium fits together
description: "One server keeps your media, and every app you watch on talks to it."
group: The big picture
order: 1
builtOn: [ffmpeg, librqbit, iroh, sqlite, react]
---

Lithium has two parts: a **server** that holds your media, and **apps** that play it. You need one server. You can use as many apps as you like.

## The server does the work

The server is a program that runs on a computer that stays on, a NAS, or the computer you use every day. It:

- looks through your folders and finds the posters, summaries and cast for each title;
- streams to every app, sending files as they are when the app can play them, and converting them on the fly when it can't (see [Playing as is or converting](/docs/playback/));
- follows the movies, shows and albums you want, and downloads them (see [Wanted and monitoring](/docs/wanted/));
- keeps everyone's accounts, watch history and settings.

Your media stays where it is. The server reads your folders; it never moves your files into its own.

## The apps play

An app shows your libraries and plays what you pick. It asks the server for everything, so what you see is the same on every screen: your progress, your playlists, your Favorites.

- **The desktop app** (macOS, Windows, Linux) can run a server of its own, or connect to one you already have.
- **Any browser** on your home network can open Lithium: type the server's address. The server serves the web app itself, so there's nothing to install.
- **TV apps** for Android TV, Google TV, Fire TV, Apple TV, Samsung, LG and Xbox are coming. They work with the remote alone.

## The desktop app: a server of its own, or someone else's

The first time you open the desktop app, it asks **Where is your media?**

- **Start on this computer**: Lithium runs a server here, in the background, while the app is open. You tell it your name and pick the folders with your media. There's no account or password to make. When you quit the app, the server stops too.
- **Connect to my home server**: you already run a Lithium server, on a NAS or another computer. The app connects to it.
- **From another device**: another device of yours shows a code, and its servers come here, already signed in.

At first, a server started on this computer can only be reached from this computer. To let your TV or another computer find it, choose **Put Lithium on your other devices** in the setup checklist on Home.

On your home network, apps find Lithium servers by themselves, with no address to type. For outside your home, see [Using Lithium away from home](/docs/away-from-home/).

## The data folder

Everything the server keeps lives in one place, its **data folder**: the database (accounts, libraries, watch history, settings), the server's identity key, a key that protects network share passwords, and the posters and subtitles it saved. The desktop app keeps its server's data folder inside its own app data. [Install & run](/docs/install/#the-data-folder) says where, for each system.

### Backing it up

Copy the data folder to another disk now and then. If you keep only part of it, keep the database and the two keys together: without the identity key, the server gets a new key for remote access, and without the other one, network share passwords must be typed again. Posters can be fetched again. [Install & run](/docs/install/#backups) has the details.

Your media isn't in the data folder. Back it up the way you already do.

## Common questions

**Do I need the desktop app to use Lithium?**
No. If your server runs on a NAS or another computer, any browser on your network can use it. The desktop app is handy when the computer you use is also where your media lives.

**Can I have more than one server?**
Yes, and one device can use several. See [Several servers](/docs/friends-servers/).

**What happens when the server's computer is off?**
The apps can't reach it, so nothing plays, except titles you saved for offline (see [Offline](/docs/offline/)).

**Is my media uploaded anywhere?**
No. Lithium has no account and no cloud of its own. Your media stays on your server. [Networking](/docs/networking/#what-leaves-your-network) lists everything the server talks to.
