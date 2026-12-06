---
title: Streaming libraries
description: "Libraries of movies and shows you watch straight from the sources you added, without keeping the files."
group: Watching
order: 4
---

A normal library shows files you have. A streaming library shows movies or TV shows that the sources you added can provide. Nothing is downloaded until someone presses play, and what was fetched is cleared later on its own.

It needs at least one indexer, a source of releases you add yourself (see [Indexers](/docs/indexers/)). Lithium ships with none and doesn't know what yours offer.

## Creating one

When adding a library, **Where do the titles come from?** offers **Folders** or **Your indexers (streaming)**, once an indexer is turned on. The **Titles** section then sets what it lists:

- **Popular, trending and upcoming titles**, taken from the movie and TV databases every day.
- **Titles new on your indexers**: releases on their feeds add the movie or show they are for.
- **Indexers**: **All indexers**, including the ones you add later, or **Only these**.
- **Languages offered**: the audio languages it lists, such as French and English. With none checked, it lists every language.

You confirm that you're responsible for what is streamed from your indexers and for respecting the law where you live. Later, **Release rules** in the library's settings picks its quality profile, see [Quality](/docs/quality/).

## How a title gets found

Lithium searches your indexers for each title in the background, only those that **Allow streaming** (see [Indexers](/docs/indexers/#streaming)). A title shows up once an indexer has a release your quality rules accept. Titles without one stay hidden and are checked again later.

On posters, a **Stream** badge means the title can play. **Checking…** means the first search is still running.

You can add a title yourself: open a movie or show that isn't in your libraries yet, from search or Discover, and press **Stream now**. Lithium searches at once. If nothing is found, it says **No release to stream right now** and looks again later. The page's menu has **Add to …** for each streaming library.

## Languages

When a library offers several languages, its page has one button per language. Turn one off and the titles available only in that language leave your lists, search and Home. This is your own choice: everyone in your household picks their own.

Until you choose, you see the languages you speak (your audio and spoken languages in **Settings → Languages**), or all of them if you speak none. At least one stays on.

**Play** then picks a release in your languages, in your own language first. A MULTi release counts for every language.

## Playing

On a title that only lives in a streaming library, press **Stream from…**. The menu lists each streaming copy with its quality and seeders (people sharing it).

The player then shows what it's doing: **Finding a source…**, **Connecting to peers…**, **Buffering…**. You start watching while the rest downloads. Only the file you play is fetched, not the whole release. If a release doesn't start within about a minute, Lithium tries the next best one, up to three.

Then it plays like any other video, converted when your device needs it (see [Playing as is, or converting](/docs/playback/)). Where you stop is saved as usual. If you also have your own copy in a normal library, **Play** uses yours, and **Stream from…** stays as a second choice.

## What's kept and what isn't

What was fetched to play is a temporary cache, not part of your collection:

- It is removed after a few days without anyone playing it (3 by default), or sooner when all streams together pass a size limit (50 GB by default), least recently played first.
- It stays while someone is playing it, and until your sharing rules for downloads are met (see [Downloads](/docs/downloads/)).

To keep a title for good, an admin picks **Keep a copy…** in its menu, then a library with folders and, for an episode, **This episode** or **The whole season**. Lithium downloads it in full into that library. It stays in the streaming library too.

## How it differs from a normal library

- No folders and no files on disk to manage.
- Titles appear when a release exists, not when you have the file.
- Starting takes longer: it has to find peers first.
- You can't cast a streamed title to another screen or keep it offline. Keep a copy first.

## Common questions

**Why is a title I added not showing?**
No indexer had a release your quality rules accept. Lithium checks again later. Server owners can list hidden titles with the library's **Not available** button.

**Why does a French release count as English?**
A release whose name gives no language counts as the original, English. If your indexer is a French tracker, set **Language of untagged releases** to French on it (see [Indexers](/docs/indexers/#languages)).

**Does streaming fill my disk?**
No more than the cache limit. Old streams are removed on their own.

**Who can add titles with Stream now?**
Anyone who can see a streaming library. Only admins can **Keep a copy…**.
