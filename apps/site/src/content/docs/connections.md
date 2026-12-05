---
title: "Connections: Plex and the *arr apps"
description: "Bring your watch history from Plex, and the titles Sonarr, Radarr and Lidarr follow, into Lithium."
group: Looking after the library
order: 4
---

If you used Plex, Sonarr, Radarr or Lidarr before, you don't have to start over. Lithium can bring in what they know. It only reads from them: it never changes anything in those apps.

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

Lithium syncs every hour, and **Sync now** runs it at once. The card says when it last synced and what changed.

Plex only brings information, not files. Your media must be in a Lithium library too. Lithium recognizes the same title in both apps, and lists the ones it can't find under **Not in Lithium**. When a title was watched in both, the most recent state wins.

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

## What changes, and what doesn't

- Nothing is ever written to Plex, Sonarr, Radarr or Lidarr. Keep using them as long as you like.
- Sonarr, Radarr and Lidarr are imported once, when you choose Import. Titles they add later don't come over on their own; import again to bring them.
- Removing a connection keeps everything it brought into Lithium.

## Common questions

**Can I keep running Sonarr and Radarr next to Lithium?**
Yes. Lithium never changes them. But if both keep looking for the same titles, they may both download them.

**Why does a title say "add that folder as a library"?**
The app has files for it in a folder Lithium doesn't know. Add that folder to a library, then import again.

**Will my friends' Plex accounts come over?**
Only the people of your Plex Home, and only those you match to a Lithium account.
