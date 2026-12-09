---
title: Listening history
description: "Send what you play to ListenBrainz or Last.fm, show what's playing now, love tracks, and bring your past plays into Lithium."
group: Watching
order: 7
---

If you keep your listening history on [ListenBrainz](https://listenbrainz.org) or [Last.fm](https://www.last.fm), Lithium can add to it. Every track you play to the end goes to your account, and your years of plays there can come into Lithium once.

Each person links their own account. Open **Settings → Music apps**, then **Listening history**.

## Linking ListenBrainz

1. In ListenBrainz, open your settings and copy your **user token**.
2. In Lithium, paste it under **ListenBrainz**, in **User token**, and choose **Link**.

Lithium checks the token with ListenBrainz, then shows **Linked as** and your account name.

## Linking Last.fm

1. Under **Last.fm**, choose **Connect Last.fm**.
2. Choose **open Last.fm**, and approve Lithium there.
3. Come back to Lithium. It shows **Linked as** and your account name as soon as you've approved it.

Last.fm needs an API key on your server first. Without one, the card says so. An admin adds it once, for everyone (below).

## What goes to your account

- **Plays.** A track you play to the end is sent once. That counts the Lithium apps, what you cast to a screen or a speaker, [music apps](/docs/music-apps/) using your music app password, and what you play offline, sent when you're back online.
- **Now playing.** Your account shows the track you're listening to as it starts.
- **Loves.** A track you add to your **Favorites** is loved on Last.fm, and stops being loved when you remove it. ListenBrainz gets plays only.

When a service doesn't answer, Lithium keeps the plays and tries again later, waiting longer each time. The card shows when the last play was sent, and the last error when one fails.

Plays brought in from elsewhere, like a Plex sync or an import, are never sent.

The switch beside each service stops sending without unlinking it. **Unlink** forgets the account.

## Bringing your past plays in

Choose **Import past plays** on a linked service. Lithium reads your history there and adds it to your play counts and your history, so **Rediscover** and your [radios](/docs/radio/#radios) know what you've played over the years. From Last.fm, your loved tracks join your **Favorites** too.

The import runs on the server, and the card says when it's done: how many plays were added, and how many are of tracks that aren't in your libraries. Lithium matches each play to a track of yours by its MusicBrainz id, else by artist, album and title.

Running it again adds nothing twice, and nothing imported is sent back to the service.

## For admins: the Last.fm key

Last.fm lets an app in only with an API key of its own. To let people link Last.fm:

1. [Make a Last.fm API account](https://www.last.fm/api/account/create). Any name will do.
2. In your server's **Settings → Posters and info**, under **Listening history (Last.fm)**, paste its **API key** and **shared secret**, then **Save**.

The key stays on your server and is never shown again. A new key asks everyone who linked Last.fm to link it again. ListenBrainz needs nothing from you.

## Common questions

**Do songs I skip count?**
No. Only tracks played to the end are sent.

**Does Lithium send my history anywhere else?**
No. Plays go only to the services you link, from your server, and only while they're linked.
