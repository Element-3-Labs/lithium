---
title: Profiles and users
description: "How the people at home each get their own profile, and how the server keeps its accounts."
group: The big picture
order: 2
---

Each person at home has their own profile: their own progress, history and lists. Two ideas work together here: the server's **users**, the accounts that sign in, and their **profiles**, one for each member of the family.

## Users: the accounts on a server

Every server keeps its own list of people who can use it. A server's owner or admins see it under **Users** in that server's pages (open your name at the bottom of the sidebar, then the server under **Servers you manage**).

Each person there either:

- **Watches**: sees only the libraries you pick for them;
- **Manages**: sees everything, and can manage the server, its libraries and people. These are the admins.

The **owner** is the person who set up the server. Their account can't be removed.

From **Users** you can:

- **Add a person**: you choose their username and password.
- **Invite someone**: you get a link to send, and they choose their own username and password. The link works once, for 1 day, 1 week or 30 days. Unused links show under **Waiting to join**, where **Revoke** stops them.
- **Edit** someone: their libraries, an age limit, [requests](/docs/requests/), downloads, and a PIN.
- **Remove** someone: they're signed out everywhere and their watch history on that server is deleted, with their profiles. Your media isn't touched.

Anyone but the owner can also delete their own account: **Settings → Account → Delete account**, with their password. Their profiles, history, playlists and requests on that server go with it.

Each account's profiles show under it, as **Profile of** that person. They follow their account: you change the account, and its profiles never get more than it has.

## Profiles: your family on your account

You sign in to your servers; the rest of your family doesn't need an account. Each of them gets a **profile** of yours, in **Settings → Profiles**, or in the last step of setup (**Who watches here?**). Any account can have profiles, not only the owner's.

**Add a profile** asks for a name, an optional PIN, an age limit, whether they can ask for titles, and the libraries they see on each of your servers. Only libraries you see yourself can be given, and an age limit is never above yours. Removing a profile deletes its history on every server, so it asks for your password. A PIN on your own profile keeps others from changing your family's profiles.

Then, on each device:

- you sign in once, with **Connect to a server**;
- after that, everyone picks themselves on **Who's watching?** (your name at the bottom of the sidebar, then **Switch profile**).

Profiles follow you to every server you sign in to: add a server, and your profiles come with your data. Their libraries are chosen on each server, in **Settings → Profiles**.

## PINs

Every profile can have a PIN, yours included: 4 to 8 digits, asked when someone picks that profile. Without one, anyone on the device can pick it. Set yours in **Settings → Account → Sign-in**, so a profile can't open your account without it. After too many wrong tries, Lithium makes you wait a few minutes.

A profile can't sign in on its own, link a device, or make API tokens: it's always opened from your account's devices.

## Age limits

A profile with an age limit, such as "Up to 12", only shows movies and shows suitable for that age. Titles rated above it are hidden everywhere: lists, search, Continue watching, playback. So are titles with no known rating, so nothing slips through.

Music and other video libraries aren't filtered by age: there, a profile sees what its library access allows.

## What each person sees

Each profile has its own:

- progress and **Continue watching**;
- watch history, and recommendations based on it;
- **Favorites**, **Later** and playlists;
- languages, for descriptions, subtitles and speaking to Lithium.

What someone watches counts toward **Top watched** on Home, and what they listen to toward **Top listened** (albums), with their photo. Anyone can turn that off in **Settings → Account → Privacy** (**Show what I watch to others**); their plays then count without their name.

## Common questions

**What's the difference between a profile and a user?**
A user is an account that signs in to a server. A profile belongs to a user: it has its own history and settings, but no password, and it's opened from that user's devices.

**Someone forgot their PIN. What do I do?**
Open **Settings → Profiles**, choose **Edit** next to them, and type a new PIN or choose **Remove the PIN**.

**I used a household before. What happened to it?**
It became your profiles: each person of the household is now a profile of the person who set it up, with their history, PIN, age limit and libraries.

**Can a friend outside my home use my libraries?**
Yes: invite them from **Users**, and they get an account on your server with the libraries you choose. They need an address for your server that works from where they are, and they can make profiles of their own.
