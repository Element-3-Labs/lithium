---
title: Indexers and sites
description: "Where Lithium looks for releases, how to add the sources you use, and why some sites can't be added."
group: Getting new media
order: 3
---

An **indexer** is a place that lists releases: downloadable files, each with a name, a size and a link. When you want a movie, Lithium asks your indexers what they have, judges each release against your [release rules](/docs/quality/), and downloads the best one. Indexers live in **Settings → Indexers**.

## Why Lithium comes with none

Lithium ships with no indexers and no site list. You decide where it looks, by adding the sources you have the right to use: public-domain and Creative Commons archives, or services you subscribe to. Until you add one, Wanted can't find anything.

## Two kinds of indexer

**Add a feed** connects a feed: a standard address that answers searches. Indexer manager apps give each of their sources a feed. Choose **Torznab (torrents)** or **Newznab**, paste the **Feed URL** and the **API key** the tool shows you, and press **Add and test**. Newznab feeds can be searched, but Lithium can't download their releases yet.

**Add a site** reads a website directly, without another tool in between. Lithium doesn't know any site by itself. It follows a **definition**: a small file that describes how to search one site and read its results. These are the same definition files indexer manager apps use.

In the list, a switch turns an indexer off without removing it.

## The definitions sources

Before you can add a site, Lithium needs to know where your definitions are. The first time you press **Add a site**, it asks for a source: a link to a folder of definitions (a GitHub folder works), or a folder on the server.

**Site definitions**, on the Indexers page, lists your sources. Add as many as you like, and use **Edit** to change a link or **Remove** to take one away. Each shows how many sites it gave and when it was checked, or why it couldn't be read; its last list is kept. Lithium checks them for changes every day, or now with **Refresh now**.

When several sources define the same site, the first one in the list is used. Sites you added stay when you change or remove a source.

## Adding a site

Press **Add a site**, then type a name or a language in **Find a site**. Each site shows its type and language:

- **Public**: anyone can search it. Usually nothing else to fill in.
- **Semi-private** and **Private**: they need an account. Lithium asks for what the definition needs, such as a username and password, or a cookie copied from your browser. Lithium signs in for you.

An indexer's settings also let you set how long to keep sharing what you download from it, for private sources that ask members to share back. Both the ratio and the hours must be met before sharing stops. See [Downloads and seeding](/docs/downloads/).

## "Can't be added"

Some sites in the list show **Can't be added**, followed by a reason. It means the site's definition uses something Lithium's reader can't do yet. Common reasons, in plain words:

- **A captcha at sign-in**: the site asks you to solve a picture puzzle to sign in, which Lithium can't do for you. Add such a site through an indexer manager app instead, as a feed.
- **Sign-in inputs read from the page**: the sign-in form changes each visit in a way Lithium can't follow.
- **An unsupported filter, selector, template term or regular expression**: the definition uses a reading rule Lithium doesn't understand yet.
- **No download, magnet or infohash field**, **no site link**, **no search path**: the definition is incomplete.

Lithium judges every definition again each time it starts, so a site can become addable after an update.

## Testing

Adding a feed or a site tests it right away: a site signs in, if it has a sign-in, then must answer an empty search. You see "*Name* works." or the problem. **Test**, next to each indexer, checks again later.

Lithium asks a site one request at a time, spaced by the delay its definition asks for (one second when it names none), so a busy wanted list doesn't trip its limits.

When a site fails, limits its traffic or shows a "checking your browser" page, Lithium rests it for a while and says when its own searches resume: the wanted list and the check for new releases wait, even after a restart. Your searches, from Try a search or a title's Search now, still go through. You can also set a **Challenge solver** for browser-check pages, and how many times an hour Lithium may search each indexer on its own.

## Languages

Release names usually say their language: FRENCH, VFF, MULTi, GERMAN. A name that says none counts as the original, taken as English. VOSTFR and other subtitled releases count as the original audio, with subtitles.

- **Language of untagged releases**: what a release with no language counts as on this indexer. On a French tracker, choose French.
- **Only keep releases in**: only releases in these languages are kept from this indexer. MULTi releases always are. Lithium doesn't search it for a library that wants none of them.

## Streaming

Many private trackers forbid streaming: playing a torrent while it downloads fetches its pieces out of order, and they ban accounts that do it. Each indexer has **Allow streaming**. It starts on for feeds and public sites, and off for private sites.

When it's off:

- [streaming libraries](/docs/streaming-libraries/) don't search this indexer, and titles they found on it look again elsewhere;
- a download from it can't play until it has finished downloading.

## Sharing

Each indexer can have its own sharing rules for its downloads. Until you change them, they follow the Downloads settings.

- **Keep sharing its downloads after they finish**: Same as Downloads settings, Until shared once, For a day, Always, or Custom. Custom sets a share ratio and a number of hours (0 is no limit), and whether **both are needed** before sharing stops or **either is enough**. Private trackers usually ask for both.
- **Finished downloads**: once they're in a library and done sharing, they leave the list or stay in it. Their files are in the library either way.
- **Upload limit**: a cap in KB/s for its downloads, on top of the Downloads settings' limits. When you change it, and after the server restarts, Lithium starts that indexer's unfinished and seeding downloads again with the cap. It checks their files first, which takes a moment for large ones.

Each download shows the indexer it came from on the Downloads page.

## Try a search

At the bottom of the page, **Try a search** searches every enabled indexer at once. Pick a profile next to it to see which results it would accept and why the others are refused. You can grab a result from there too.

## Common questions

**Do I need an indexer manager app?**
No. They help only for sites Lithium can't add itself.

**Why does Lithium find nothing?**
Check that at least one indexer is turned on and shows no error, then use **Try a search** with a simple title.

**Is my password safe?**
Lithium never shows a saved password, cookie or key again; you can only type a new one or remove it. A cookie given to a feed is sent only to that feed, never to the sites its results link to.
