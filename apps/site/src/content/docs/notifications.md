---
title: Notifications
description: "Hear about requests, new episodes and downloads on Telegram, Discord, Slack, WhatsApp, email, ntfy, a webhook or this device, with posters. Each person chooses what, from which libraries and genres, and where; the server can post to channels of its own."
group: The big picture
order: 5
builtOn: [lettre, whatsappRust]
---

Lithium can tell you when something happens, even with every app closed: what you asked for has arrived, a new episode of your show is in, someone shared a playlist with you. Each person chooses what they hear about and where it goes. Open **Settings → Notifications**.

## What you get

**What you get** lists every notification, each with a switch. **For you**:

| Notification | When |
|---|---|
| **Request accepted or declined** | An admin answered what you asked for. |
| **Request available** | What you asked for has arrived. |
| **New episode** | A new episode of a show you watched lately or asked for. |
| **New in libraries** | New titles after a scan, one summary per library. |
| **Shared with you** | Someone shared a playlist with you. |

Admins also get **For admins**: **New request**, **Download done**, **Download failed**, **Server problem** (a scan or sync failed, a share went offline, or storage is almost full) and **Update available**.

The switch at the top turns them all off without losing your choices.

## New titles

**New titles** chooses what **New in libraries** and **New episode** tell you about:

- **Libraries**: **Every library**, or turn that off and keep only some.
- **Genres to skip**: tap a genre to leave it out, like Horror. Tap it again to bring it back.
- **What counts as new**: **Movies**, **New shows**, **New seasons** (of shows already in the library), **Specials** (season 0: extras, behind the scenes), **Albums** and **Videos**. All are on except **Specials**.

Each list is your own: it holds only titles you may see, so a kids profile never hears about a film above its age limit.

Lithium tells new titles once nothing new has come into their library for 10 minutes, so a show downloaded in several parts makes one notification, not one per part. It also waits for their details (their genres and age rating), for up to 30 minutes, and never more than 6 hours in all. A new show's or season's episodes are part of its line, not a separate "new episodes" notification, and the server's channels don't get **Request available** for a title they're about to hear is new. New music comes by album, like "Discovery (Daft Punk)". **Download done** names what came, like "The Wire, S1 E2: The Detail", and a show's episodes downloaded together make one notification, like "The Wire, S1 E1–E3", once none has come in for 10 minutes. A movie is told as soon as it's in. A library's first scan sends one line, like "Movies is ready: 2,000 titles", instead of listing them all, and a title already announced in the last 30 days, say after its files moved, isn't announced again.

## Where they go

Under **Where they go**, press **Add a channel** and pick one. Each channel gets the notifications turned on above, unless you choose otherwise for it.

| Channel | What to enter |
|---|---|
| **This device** | Nothing. Your system shows them while Lithium runs here. |
| **Telegram** | A **Bot token** and a **Chat id**. Create a bot with @BotFather and copy its token. Send your bot a message, then get your chat id from @userinfobot. |
| **Discord** | A **Webhook URL**: in a channel's settings, Integrations, Webhooks, New Webhook, then Copy Webhook URL. |
| **Slack** | A **Webhook URL**: create a Slack app with Incoming Webhooks turned on, add a webhook to a channel, and copy its URL. |
| **WhatsApp** | **Your number**, in international format (`+41 79 123 45 67`). Messages come from the number an admin linked to the server, so it can be chosen only once one is. |
| **Email** | **Your address**. Mail goes through the server's email, which an admin sets up first. |
| **ntfy** | A **Topic**: pick a name that's hard to guess, and subscribe to it in the ntfy app. You can also use your own ntfy server and an access token. |
| **Webhook** | A **URL**. Lithium posts JSON to it: `{key, title, body, link}`. Home Assistant, n8n and others take it. |

To choose otherwise for one channel, press **Settings** on the channel and set any notification to **On** or **Off**; **As above** follows the switches in **What you get**. For example: everything on this device, but only **Request available** on Telegram. Under **New titles**, the channel can also choose its own libraries, genres and what counts as new, part by part, or keep **As above**.

Each channel has a **Test** button, and says when it last sent something. When a delivery fails, it shows **Last try failed** with the reason.

Tokens and webhook URLs are kept on your server and never shown again.

## The server's own channels

The server can post too, for everyone who follows it: new titles in a public Telegram channel, downloads and problems in an admins' Discord. People keep their own channels as they are.

An admin opens the server's **Settings → Server → Notifications**, and under **Channels** presses **Add a channel**. The kinds are the same as above, except **This device**. A channel's **Settings** choose:

- **Which notifications** it carries. **For everyone**: **New in libraries**, **New episode** (one post per show) and **Request available** (the title, never who asked), all on for a new channel. **For admins**: **New request**, **Download done**, **Download failed**, **Server problem** and **Update available**, off until you switch them on.
- **Which libraries** it is told about: **Every library**, or turn that off and keep only some (to leave out a private library).
- **Genres to skip** and **What counts as new**, as for a person.

Personal notifications (**Request accepted or declined**, **Shared with you**) never reach a server channel. Each channel has a **Test** button and a switch to turn it off, and shows its last error.

### A public Telegram channel

1. In Telegram, create a bot with @BotFather and copy its token.
2. Create a public channel (for example `@myserver_news`), open its administrators and add your bot, allowed to post messages.
3. In Lithium, add a **Telegram** channel to the server: the **Bot token**, and the channel's name as **Chat id**: `@myserver_news`.
4. Press **Test**: the message shows in the channel.

For a private channel, use its numeric id (it starts with `-100`) instead of the `@name`.

### A WhatsApp group

1. Link a number to the server first (below), and add that number to the group in WhatsApp.
2. In Lithium, add a **WhatsApp** channel to the server and pick the group under **Group**: the channel takes its name.
3. Press **Test**: the message shows in the group, sent by the linked number.

## WhatsApp for the server

WhatsApp has no free way for a server to send messages, so Lithium links a phone number the way WhatsApp Web does, and sends from it. Use a **spare number**, not your own: Lithium talks to WhatsApp through an unofficial client, and WhatsApp may block a number it takes for a bot.

An admin opens the server's **Notifications** settings, and under **WhatsApp**:

- presses **Link with a QR code**, then on the phone with that number opens WhatsApp, **Settings**, **Linked devices**, **Link a device**, and scans the code; or
- enters the number and presses **Get a code**, then on the phone picks **Link a device**, **Link with phone number instead**, and types the code shown.

The card then shows **Linked to** and the number. The link stays when the server restarts (it lives in `whatsapp.db` in the data folder; backups don't keep it, so link again after a restore). **Unlink** logs the server out and forgets it; WhatsApp channels then fail with "No WhatsApp number is linked" until a number is linked again. Removing Lithium from **Linked devices** on the phone unlinks it too.

Messages carry the poster, with the text as its caption, like on Telegram.

## What a notification looks like

Each notification starts with an emoji for its kind: 🍿 new movies, 📺 new episodes or shows, 🎵 new music, 🎉 request available, 📬 request accepted, 🚫 request declined, 🙋 new request, ✅ download done, ⚠️ download failed, 🔗 shared with you, 🆕 update available, 🩺 server problem.

A notification about new titles says the most it can in its title: **1 new Friends episode** with **S03E10**, **2 new Friends episodes** with **S03E10, S03E11**, **1 new System of a Down album**, **2 new movies** with their names. Only a mix of kinds says **3 new in Movies**. A new show that comes with one episode is told as that episode, and an episode is told once, even when its file is replaced later.

Notifications about titles carry their artwork: the poster of one title, or a preview of the first four posters side by side when a scan added several. Each channel shows it as it can:

- **Telegram** and **WhatsApp**: the picture, with the text as its caption.
- **Discord** and **ntfy**: the picture, attached.
- **Email**: the picture, above the text.
- **Slack**: text only. Slack's webhooks don't take pictures.
- **Webhook**: the same JSON as always, without a picture.

When a picture can't be sent, the text still goes. **Test** sends 🔔 with a preview of your latest titles, so you see how it looks.

## Email for the server

Before anyone can add **Email**, an admin opens the server's **Notifications** settings and fills in **Mail server**: the SMTP server, **Sent from**, the security and port, and a username and password when the mail server needs them. **Send a test** checks that mail arrives. Notification emails show the Lithium logo and the notification as a heading, with a plain-text version for mail apps that prefer it.

## Pop-ups on this device

**Pop-ups on this device** is a separate switch. When it's on, your system shows what starts playing and what you cast here. Your notifications reach this device only once you add **This device** as a channel.

## Common questions

**I added Telegram but nothing arrives.**
Press **Test**. Telegram only delivers to a chat that has messaged the bot first, so send your bot a message, then check the chat id.

**WhatsApp is greyed out.**
The server has no WhatsApp number linked yet: an admin links one in the server's **Notifications** settings.

**My webhook to a local address is refused.**
Only admins can send to addresses on the server's own network, like `192.168.1.20` or `localhost`. Ask an admin to add it as a server channel, or use an address outside your network.

**Can other people see my channels?**
No. Each person's channels and choices are their own, admins included. Only the server's own channels are shared, and only admins manage them.
