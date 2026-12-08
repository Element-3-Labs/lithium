---
title: Your data on every server
description: "Your settings, what you watched, Favorites, Later and playlists, kept on every server you use."
group: The big picture
order: 6
---

When you use [several servers](/docs/friends-servers/), each one keeps a full copy of your own data. If one server breaks, is off for a while, or you add a new one, nothing of yours is lost: the others still have it, and it comes back.

## What is copied

- **Your settings**: languages and subtitles, Advanced, your photo, notification switches, the equalizer, the sidebar, what Home shows, crossfade, subtitle size, and how ratings show.
- **What you watched**: where you stopped, what you finished, and how often you played it.
- **Favorites and Later**.
- **Your playlists**, the ones you fill yourself.

Not copied: your devices and API tokens, where notifications go (their passwords stay on each server), smart playlists (their rules name one server's libraries), requests, and anything only an admin sets for you, such as your libraries or an age limit.

## How it works

Your Lithium app does the copying. While it runs, it reads what changed on each server you're signed in to and gives every other server what it hasn't got yet. It does so when it starts, a few seconds after you change something, and when a server that was off answers again, or that you [turned off](/docs/friends-servers/#turning-a-server-off-for-a-while) on this device is turned back on. Servers never talk to each other for this.

When the same thing changed on two servers, the most recent change wins, one setting or one title at a time. Say a server was off for a year: when it's back, it takes everything that changed elsewhere since, and anything it had that's newer goes to the others.

A title is recognised across servers by its TMDB, TVDB, IMDb or MusicBrainz id. If a server doesn't have a title yet, what you did with it waits there: once the title is added and matched, it shows your progress and lists right away. Titles no service knows, like home videos, stay on their own server.

## Seeing where things stand

**Settings → Servers** shows, under each server, **Your data: up to date**, or when it was last copied there.

Each server uses its own clock. If a server's clock is far off, its changes can win or lose against the others when they shouldn't: keep your servers' clocks set automatically, as computers usually are.
