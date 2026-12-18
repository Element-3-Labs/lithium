---
title: Downloads and seeding
description: "How Lithium's built-in torrent client fetches files, shares them back, and files them in your library."
group: Getting new media
order: 4
builtOn: [librqbit, igdNext]
---

Lithium has its own torrent client, built on the open-source [librqbit](https://github.com/ikatson/rqbit) engine, so there's nothing else to install. Everything it fetches shows on the **Downloads** page: what your [wanted list](/docs/wanted/) grabs, and torrents you add with **Add a torrent** or drop anywhere in the app.

## Torrents in plain words

A torrent doesn't come from one server. It comes in small pieces from other people who have the same file, called **peers**. Peers that have the whole file are **seeds**. While you download, you also send pieces to others, and once you have everything you keep sharing for a while: that's **seeding**. Sharing back is what keeps torrents alive, and some private sources require it.

## The Downloads page

The bar at the top shows total speeds, free disk space, the port status and the **Limit speed** switch.

Each download shows its state:

- **Looking for peers**: it's starting and searching for people to download from.
- **Waiting**: it waits its turn, for example "2nd in line", because only so many run at once (**Downloads at once** in **Download settings**).
- **Downloading**: with its progress, speeds, time left, peers and seeds.
- **Seeding**: finished, and sharing back, with how much it has shared and its ratio.
- **Paused**, **Done** (finished and done sharing) or **Failed**, with the reason.

"No peers for" a while means nobody has shared it lately. The filters above the list include **Not in a library**.

A video can play before it finishes: press play on its row.

## Seed goals and ratio

The **ratio** is how much you've shared compared with the file's size: a ratio of 1 means you've sent as much as you downloaded.

In **Download settings**, **Keep sharing after a download finishes** sets the goal: **Until shared once** (the default, a ratio of 1), **For a day**, **Always**, or **Custom** for your own ratio or number of minutes. Reaching either is enough. While a download seeds, its row shows what's left, such as "Shares ratio 0.40 or 3 h more". Then it stops sharing and shows **Done**.

A private source can set its own goal on its indexer; then both its ratio and its hours must be met. See [Indexers and sites](/docs/indexers/).

## Where the files go

A download with a library shows "Goes to" with the library and folder, and **Change** to pick another. The files button on its row (the folder icon) lists where each file will be stored in the library. Until a peer sends the torrent's details, its files aren't known, so the list is marked as a guess: the folder is right, and the names come from the release.

When a download finishes, Lithium adds it to the library on its own and the row says "Added to". The files are linked or copied, so the original stays in place and seeding goes on. Lithium never overwrites a file already there.

The downloads folder only keeps what's still downloading or sharing. Once a download is done sharing and in a library, Lithium deletes its files from the downloads folder: the library has its own (the same file when both are on one drive, a copy otherwise). It does so only when every file it added to the library is still there. The row stays, marked "done sharing, removed from the downloads folder". A download that shares **Always**, or that isn't in a library yet, keeps its files.

Files that no download owns, left by downloads removed while keeping their files, are cleaned too. Those that are in a library (the same file, or an identical copy) are deleted on their own. Lithium can't tell what the others are, so the Downloads page lists them: **Review…** shows each one with its size, all checked, and **Delete** removes the ones you kept checked. Lithium's own folders and anything inside a library folder are never touched.

Downloads are always renamed with Lithium's naming patterns, the same for every library. You can change them in **Download settings → File names**.

If an import fails, the row says "Not added to" with the reason, and offers **Try again** or **Choose a library…**.

## Removing downloads

**Remove…**, in a download's menu, stops it downloading and sharing. Check **Also delete the downloaded files** to free the space. What's already in your library stays.

**Remove completed** clears every finished download from the list and deletes its files from the downloads folder. If some still seed, Lithium warns you first: they stop now, even before their seed goal. Your libraries keep their copies, and a file a library holds right in the downloads folder is never deleted. To do this on its own, turn on **Remove finished downloads** in **Download settings**: a download then leaves the list once it's in a library and done sharing.

## Limit speed

The **Limit speed** switch caps downloads and uploads at the limits set in **Download settings**. **On a weekly schedule** lets you paint the hours of the week as **Full speed**, **Limited** or **No transfer**, for example to keep evenings smooth for streaming.

## Port open

Peers reach you through a port, a numbered door on your router, which Lithium asks your router to open. The bar shows **Port open**, **Router refused the port**, **No router to open the port** or **Port not opened**. Press it to see why and how to fix it: usually, turn on UPnP in your router's settings, or forward the port by hand. Downloads still work with the port closed, just more slowly. More in [Networking](/docs/networking/).

## Common questions

**Why is a download stuck at Looking for peers?**
Nobody is sharing it right now. Lithium keeps trying. For wanted titles, removing it lets the next search pick another release.

**Do I have to keep seeding?**
Only until the goal you chose. **Until shared once** is a fair default.

**Does removing a download delete it from my library?**
No. Library files are separate copies or links, and they stay.

