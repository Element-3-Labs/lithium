---
title: "Connections: Plex, Jellyfin, Navidrome and the *arr apps"
description: "Bring your watch history from Plex, your music favorites, plays and playlists from Jellyfin and Navidrome, and the titles Sonarr, Radarr and Lidarr follow, into Lithium."
group: Looking after the library
order: 5
---

If you used Plex, Jellyfin, Navidrome, Sonarr, Radarr or Lidarr before, you don't have to start over. Lithium can bring in what they know. It only reads from them: it never changes anything in those apps.

Open your server's **Settings**, then **Connections**. Each app has a card that says whether it's connected.

## Plex

From Plex, Lithium brings each person's watched titles, where they stopped, their play history, their playlists and their ratings. Plex collections become shared playlists.

To connect:

1. On the Plex card, choose **Sign in with Plex**.
2. Approve Lithium at Plex: open the link, or enter the code shown at plex.tv/link.
3. Lithium waits, then shows "Connected to …".

Then choose what comes over:

- **People**: for each person of your Plex Home, choose their Lithium account, or **Don't sync** to leave them out.
- **What comes over**: turn each part on or off: "Watched and where each person stopped", "Play history, with its dates", "Playlists and collections", and "Ratings".
- **Playlists**: none are chosen at first. Tick the ones you want, or use **All**.
- Copied playlists keep Plex's order. Each sync puts their songs and videos back in Plex's order, so a playlist reordered in Plex is reordered in Lithium too. Songs you add in Lithium stay, after Plex's.

Lithium syncs every hour, and **Sync now** runs it at once. The card says when it last synced and what changed.

Plex only brings information, not files. Your media must be in a Lithium library too. Each person only gets the titles of the libraries they can see; the card counts the others. Lithium recognizes the same title in both apps, and lists the ones it can't find under **Not in Lithium**. When a title was watched in both, the most recent state wins.

### Your own Plex

Anyone with an account can bring their own Plex, without an admin: for example from a friend's Plex server shared with them. It comes over to their account only.

1. Open **Settings**, then **Watch history**, and on the Plex card choose **Sign in with Plex**. On a TV, scan the QR code or go to plex.tv/link, and enter the code shown.
2. Choose the Plex server: your own, or one shared with you (marked "shared").
3. Choose what comes over: watched titles and where you stopped, play history, your playlists (tick the ones you want) and your ratings. Then **Import now**.

It imports again every hour, until you choose **Disconnect**; what came over stays. Plex gives dated play history only to a server's owner, so from a shared server your watched titles come with their last date only. Library collections stay with the admin's connection. Admins don't see your Plex sign-in.

## Jellyfin and Navidrome

From Jellyfin or Navidrome, Lithium brings each person's music, once: their favorites, ratings, play counts and when they last played each song, and their music playlists.

To connect, open the **Jellyfin** or **Navidrome** card and fill in:

- **Address**: where the server runs, as you open it in your browser, like `http://192.168.1.10:8096` for Jellyfin or `http://192.168.1.10:4533` for Navidrome.
- **API key**, for Jellyfin only: in Jellyfin, under **Dashboard → API Keys**.

Choose **Connect Jellyfin** (or Navidrome). **Test** checks that it answers.

Then say whose music comes over:

- **Jellyfin**: each Jellyfin user is matched to the Lithium person with the same name. Change any of them, or pick **Don't import** to leave someone out.
- **Navidrome**: Navidrome shows a person's music only to their own sign-in. For each person to import, enter their **Navidrome username** and **Password**, and **Save**: Navidrome checks them. Leave the others empty. The password is stored encrypted, and never shown again.

Choose **Import**. It runs in the background, and the card shows what was added, and lists the songs Lithium doesn't have under **Not in Lithium**.

How it's merged:

- Songs are matched by their MusicBrainz id, else by artist, album and title. Your music must be in a Lithium library too.
- Favorites join each person's **Favorites**. A favorite removed in Lithium after an import stays removed.
- A rating comes over only where the person hasn't rated the song in Lithium.
- A song's play count keeps the higher of the two, and the newest last-played date wins.
- Playlists are copied once. From Navidrome, only the playlists the person owns come over.

Import again whenever you like: it adds only what's new. Imported plays are never sent to [ListenBrainz or Last.fm](/docs/listening-history/).

## Sonarr, Radarr and Lidarr

Sonarr follows shows, Radarr movies and Lidarr music artists. Lithium can import what they follow once, and then look for new releases itself.

To connect one, open its card and fill in:

- **Address**: where the app runs, as you open it in your browser.
- **API key**: in that app, under Settings → General.

Choose **Connect Sonarr** (or Radarr, or Lidarr). **Test** checks that it answers.

## Importing their titles

Choose **Import…**. Lithium asks the app what it follows and shows a list:

- titles already in one of your libraries "will be monitored": Lithium keeps an eye out for their new episodes or releases;
- titles not in a library "join Wanted": Lithium will look for them and download them.

**Only missing** is on at first: it shows only the titles you don't have yet. Turn it off to also see the ones your libraries have. **Select all** and **Select none** tick or clear the whole list, and each title has its own box.

New titles need a library. Next to each one, choose which. Or set them all at once with **Put new titles in**:

- **Best match for each** puts each title in the library whose titles look most like it, by genre and studio;
- or pick one library for all of them.

If you have several libraries of that kind and an AI model (see [Matches and AI matches](/docs/matches/)), **Let an AI model choose** asks it to place each title from the libraries' names and titles.

Turn on **Search for them now** to start looking for the new titles right away. Otherwise they are only added to Wanted for now (artists from Lidarr are always searched). Choose **Import** to finish. Each title gets the Lithium quality profile with the same name as in the app, when one exists. See [Wanted](/docs/wanted/) and [Quality](/docs/quality/).

## Replace Lithium's data with the service's

Importing only ever adds, and Lithium's own newer state wins. To make the other app the truth again, open its card and choose **Override from …**, for example **Override from Plex (Claudy)…** for a Plex server named Claudy. Only admins can.

A window shows what will be erased for each linked person. Type the connection's name to confirm, then choose **Erase and import**. **Keep Lithium's** closes it without changing anything.

What each override does:

- **Plex**: for each person linked to Plex, Lithium erases their watched titles and where they stopped, their play history, their ratings, and the playlists and collections copied from Plex. Only the parts turned on under **What comes over** are erased. Then Plex syncs again in full.
- **Jellyfin** and **Navidrome**: for each linked person, Lithium erases their songs' play counts and last-played dates, their song ratings, the songs in their **Favorites**, and the playlists copied from that server. Then it imports them again. Their listening history stays, since these servers don't bring it.
- **Sonarr** and **Radarr**: the wanted shows (Sonarr) or movies (Radarr) are replaced by every title the app follows, each in the library that suits it best. Nothing is searched now.
- **Lidarr**: the artists Lithium follows are replaced by the ones Lidarr follows (their albums are searched, as with any import).

Good to know:

- Lithium doesn't record where a play or rating came from, so the person's state of those kinds is erased even if it was made in Lithium.
- A person's own Lithium playlists stay. People not linked to the app keep everything. Files and downloads always stay.
- The other servers a person uses forget the erased state too, and nothing is sent to ListenBrainz or Last.fm.
- It can't be undone, but Lithium first copies its database to the `before-override` folder of its data folder. The 3 newest copies are kept.
- While it runs, the card says "Overriding now…", and then shows what came back.

## What changes, and what doesn't

- Nothing is ever written to Plex, Jellyfin, Navidrome, Sonarr, Radarr or Lidarr. Keep using them as long as you like.
- Jellyfin, Navidrome, Sonarr, Radarr and Lidarr are imported once, when you choose Import. What they add later doesn't come over on their own; import again to bring it.
- Removing a connection keeps everything it brought into Lithium.

## Common questions

**Can I keep running Sonarr and Radarr next to Lithium?**
Yes. Lithium never changes them. But if both keep looking for the same titles, they may both download them.

**Why does a title say "add that folder as a library"?**
The app has files for it in a folder Lithium doesn't know. Add that folder to a library, then import again.

**Will my friends' Plex accounts come over?**
With the admin's connection, only the people of your Plex Home that you match to a Lithium account. Anyone else can bring their own Plex from **Settings → Watch history**.
