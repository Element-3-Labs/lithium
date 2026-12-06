---
title: Wanted and monitoring
description: "Tell Lithium what you'd like to have, and it looks for it, downloads it and files it in your library."
group: Getting new media
order: 1
---

**Wanted** is the list of movies, shows and albums Lithium looks for on your behalf. When one of the [indexers](/docs/indexers/) you added lists a release that fits your [release rules](/docs/quality/), Lithium downloads it and adds it to the right library. Only the server's owners and admins see Wanted.

## Putting something on the list

There are two ways in:

- **From Wanted.** Open **Wanted**, pick **Movies**, **Shows** or **Music**, and press **Add a movie** (or a show, or an album). Search by title, pick the right one, and choose its **Library** and **Quality**. Leave **Start looking right away** checked to search at once.
- **From your library.** On the page of a movie, show, album or artist you already have, turn on **Monitored**. For a movie, Lithium then looks for better quality. For a show, it also gets new episodes. For an artist, their new albums join Wanted.

Each title shows its state: **Missing**, **Downloading**, **Available**, or **Looking for better quality** when your file is below the quality you asked for. People in your household can ask for titles too: see [Requests](/docs/requests/).

## What to get

On a title's page, **Get it** says what Lithium should do:

- **Yes, and upgrade it** (movies): get it, then replace it when a better version appears. For an album, the choice is just **Yes**.
- **Not now**: keep it on the list, but don't look for it. The list shows it as **Not wanted for now**.

For a show, the choice is called **Episodes to get**: **All episodes**, **Only new episodes**, or **None**. You can also check or uncheck single episodes in the season lists.

**Quality** is **Library default** unless you pick another profile for this title only.

## When Lithium searches by itself

- **Every 15 minutes**, it reads the newest releases from your indexers and checks them against everything you want. To change how often, turn on **Advanced** and open **Looking for releases** in the server's **Downloads** settings.
- **When you add a title** (with **Start looking right away**) or turn on **Monitored**, it searches for that title once.
- **Once a day**, it refreshes show episode lists, so new episodes are picked up, and checks monitored artists for new albums.

**Search all missing**, at the top of Wanted, runs a full search for every title you want, in the background.

When it picks by itself, Lithium never takes a release it already tried. If a download fails, the next search picks another one.

## A title's page

While something downloads, its page (or the episode's row) shows a live line: progress, or **Looking for peers** before it starts, speeds, time left, peers and seeds.

For a movie or an album, the **Releases** list loads as soon as you open the page. Each shows its size, seeders, indexer, and a verdict: **Fits the profile**, with its quality, or the reasons it doesn't, such as "Not an allowed quality" or "Too large for its runtime". Releases that fit come first. You can press **Grab** on any of them, even one that doesn't fit. A release that is already downloading shows **In Downloads** instead. Releases from Newznab feeds are listed but can’t be downloaded yet.

**Grab the best match** searches now and starts the best release that fits:

- **Added to Downloads**: a release was picked. Press **Open Downloads** to follow it.
- **Nothing to grab right now**: no release fits the quality yet, or nothing is missing. Lithium keeps looking on its own.
- An error: often an indexer that didn't answer. Check **Settings → Indexers**.

The button is off while **Get it** is set to **Not now**.

## Episodes and season packs

Each episode has a **Releases** button for its own list. Each season has **Find season packs**, for releases that hold the whole season.

When it searches by itself, Lithium tries a season pack first when at least three aired episodes of a season are all missing. If no pack fits, it searches episode by episode. Upgrades always go episode by episode.

## Monitored artists

On the **Music** tab, **Monitored artists** lists the artists you follow, with **every album** or **new albums**. Their new albums join Wanted. Press the cross next to an artist to stop following them; albums already wanted stay.

## When a title leaves the list

A title leaves Wanted on its own once there's nothing left to get:

- a movie or an album, when its file is in the library at your profile's quality cutoff or above. One still looking for better quality stays until an upgrade reaches it;
- a show, once it has ended and every monitored episode is in the library at the cutoff. A running show stays, to get new episodes.

Lithium checks after each import and once a day. As when you remove a title yourself, its files and downloads stay.

## Removing a title

Press **Remove from wanted**, then **Remove**. Lithium stops looking for it. Files in your library and downloads in progress are kept.

## Common questions

**Why is a title still Missing?**
No release from your indexers fits its release rules yet. Open its page and look at the reasons next to each release. Loosening the rules, or adding another indexer, often helps.

**Does Lithium download something the moment I add it?**
Only if a fitting release exists and **Start looking right away** is checked. Otherwise it keeps checking the newest releases, every 15 minutes unless you changed it.

**Where do downloads go?**
To the library you chose, renamed and filed. See [Downloads and seeding](/docs/downloads/).
