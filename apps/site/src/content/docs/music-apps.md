---
title: Music apps
description: "Play your Lithium music in apps made for Subsonic servers, like Symfonium, Feishin, Tempo or Amperfy: an app password, the server's address, and what works."
group: Watching
order: 6
---

Many music apps were made for Subsonic and Navidrome servers: **Symfonium** and **Tempo** on Android, **Amperfy**, **play:Sub** and **Substreamer** on iPhone, **Feishin** and **Sonixd** on computers, **DSub** and others. Lithium speaks their language, the Subsonic API (version 1.16.1, with OpenSubsonic), so you can use the one you like with your Lithium music.

## Connecting an app

1. In Lithium, open **Settings → Music apps** and choose **Make a password**. Copy it: it's shown only once.
2. In the app, add a **Subsonic** server (some apps call it Navidrome, or OpenSubsonic).
3. Enter the details the page shows:
   - **Server address**: your server's address, like `{{server}}`.
   - **Username**: your Lithium username.
   - **Password**: the app password, never your Lithium password.

The app sees what you see in Lithium: the music libraries you have access to, and nothing more. The settings page shows when an app last used the password.

Lost the password, or want to shut an app out? **Make a new password** replaces the old one, and **Turn off** stops every app until you make another.

## Where it works

These apps need a plain web address for your server. They work:

- **at home**, on the same network as the server;
- **away**, through your own address for the server, if you've set one up (a reverse proxy, or a VPN to your home).

Lithium's remote access, which the Lithium apps use away from home, doesn't reach them.

## What works

- **Browsing**: artists, albums, songs, genres, folders, and the album lists (recently added, most played, recently played, random, by year, by genre, starred, best rated).
- **Search**, including the full sync some apps make by searching for everything.
- **Playing**: the original file, with seeking; or converted when the app asks for a lower bitrate or another format (on mobile data, for example): to MP3 or Opus when the server's FFmpeg can make them, else to AAC. The FFmpeg Lithium installs by itself makes AAC.
- **Covers** and **lyrics**, synced when the song has a timed `.lrc` file.
- **Stars**: what you star goes in your **Favorites** in Lithium, and the other way round. Starring an album or an artist stars all its songs.
- **Ratings** (1 to 5 stars), **plays** (they count in your history and Home), **playlists** (yours and the ones shared with you; smart playlists are read-only), and the **play queue** some apps save to carry on from another device.
- **Downloads** to the app, when your server and your account allow them.

Not supported: podcasts, internet radio, sharing links, jukebox mode, chat, videos, bookmarks and managing people. Disc numbers, ReplayGain and multiple artists per song aren't sent yet.
