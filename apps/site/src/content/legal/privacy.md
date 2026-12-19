---
title: Privacy policy
description: What the Lithium apps and this website collect, why, and how to have it removed.
updated: 2026-12-19
---

This policy covers the Lithium apps (iPhone, iPad, Apple TV, Android, desktop and TVs), Lithium Server and this website.

## The apps and the server

Lithium Server is software you, or someone you know, run on their own computer. The apps connect to that server. The apps have no analytics, no advertising and no tracking, and **send us nothing**, unless you send a feature request or an issue report (below).

**Usage count.** So we know how many Lithium servers run and how many devices use them, each server sends one anonymous count a day, unless its owner turns it off. It contains only: the server's version; its operating system (macOS, Linux, Windows or other); how it was installed (desktop app, server app, Docker, archive or by hand); whether it's its first count this week and this month; and how many devices used it in the last 24 hours, by kind (TV, desktop, phone, tablet, browser, other), with the same for the last 30 days in the first count of each month. It contains no identifier of any kind (no server id, name, address or key), nothing about the people who use the server, and nothing about its titles or libraries. It goes to lithium.stream, which adds the country the request came from, then stores it with [PostHog](https://posthog.com/privacy), on its servers in the European Union, as an event tied to no person, under a new random code each time. Your IP address is used only to limit how many counts one address can send in an hour (as a one-way code deleted within the hour); it is never passed to PostHog or kept. The server's owner sees the exact count in the server's **Server** settings, under **Usage count**, and turns it off there; `LITHIUM_USAGE=off` turns it off too.

**Your account** is on the server you sign in to, not with us: your name, username, password (kept only as a one-way hash), email if you add one, photo, what you watched and played, playlists and requests. The people who manage that server can see your account and what was played on it. On your device, the app keeps your servers' addresses, your sign-in and your settings.

**Delete your account** at any time in the app: **Settings → Account → Delete account**. It deletes your account, your profiles, your history, your playlists and your requests from that server. A line with your username can stay in that server's activity log for up to 90 days. If you own the server, your account goes when you delete the server's data folder. We keep no copy, as we never had one.

**Microphone.** The app listens only while you press the microphone. Your device turns what you say into text, with its maker's speech recognition (Apple's on an iPhone, iPad, Apple TV or Mac), which may process the sound on its own servers. Lithium doesn't keep the sound.

**AI assistant.** It works only if you or the server's owner set up an AI model. Before your first question, the app asks your permission and names the model. If you allow it, the server sends that model your questions, what you're looking at or playing, the titles it looks up in your libraries, and, for recaps and picks for the household, what you and your profiles watched or played. A model of an outside company (such as Anthropic, OpenAI, Google or Mistral) receives them under that company's own policy; a model the server runs itself sends nothing out. Withdraw your permission in **Settings → AI assistant**.

**Other services.** To show posters, descriptions, release dates, trailers and lyrics, the server and the apps ask services such as TMDB, MusicBrainz, ListenBrainz and YouTube about a title. Those services see the title asked for and the IP address it's asked from, not your account. Services you connect yourself, such as Last.fm, receive what that connection is for.

## What this website collects

**Browsing.** The site has no advertising. Our host, Cloudflare, processes technical data such as your IP address to deliver pages and protect against abuse, and keeps it only briefly. See [Cloudflare's privacy policy](https://www.cloudflare.com/privacypolicy/).

**Visit counts, only if you accept.** If you choose **Accept** in the cookie banner, the site counts visits with [PostHog](https://posthog.com/privacy), on its servers in the European Union, to learn what people read and download. They are on this website only, never in the Lithium apps or server (the server's usage count, above, is separate and identifies no one), and are never used to advertise to you or sold. It records:

- the pages you open, the page you came from, and how far you scroll;
- which downloads, donation steps, feedback forms and links to other sites you click (a donation's amount, never your name; the docs' server platform, never the address or token you type);
- your country, browser, operating system and screen size.

It records no recording of your screen and nothing you type. Your IP address is used to tell the country, then discarded. A random identifier in your browser's local storage tells your visits apart; it isn't linked to your name, email or donations. If you choose **Decline**, nothing is counted, and choosing Decline later deletes the identifier (see the [cookie policy](/cookies/)).

**Donations.** Donations are made on [GitHub Sponsors](https://github.com/sponsors/Element-3-Labs), with your GitHub account. GitHub takes the payment: we never see your card details, and this website has no database. GitHub tells us the GitHub account that sponsored, the amount, and your email address only if you choose to share it; see the [GitHub Privacy Statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement).

**Feature requests and issue reports.** When you send one, what you wrote and, only if you give it, your email address are emailed to the team. Unless you untick "Post it on GitHub", it is also published as an issue on Lithium's public [GitHub repository](https://github.com/Element-3-Labs/lithium/issues) (see below). The website keeps no copy and doesn’t record your IP address. The website’s form is protected by [Cloudflare Turnstile](https://www.cloudflare.com/turnstile-privacy-policy/), which checks you’re a person; it loads only when you open the form. You can also send one from inside the Lithium app: the app contacts lithium.stream only when you press Send. There is no robot check there; instead, a few messages an hour are accepted from one IP address, counted under a one-way code of the address that is deleted within the hour. When you declare an issue from the app, a diagnostic report is attached unless you switch it off; "See what’s sent" shows it, exactly as it will be sent, before you send. It contains the app’s version, device, platform, language, screen and the page you were on; what was playing and how it played (the title, the player, direct play or conversion, tracks and player errors); what your device can decode; the pages you opened and the buttons you pressed recently (their names, never what you typed); recent errors and failed requests; and each server’s version, operating system and FFmpeg version. If you manage the server, it also includes the server’s activity, remote-access status, storage space and its recent warnings and errors. It never contains passwords, access tokens or what you typed into other fields. It is emailed with your message and kept like it. If the issue is posted on GitHub, the report is also stored privately on lithium.stream for 90 days, then deleted, so the team (and the assistant software it uses to work through issues) can read it from the issue's reference; reading it needs the team's secret key, and it is never published.

## What is public

If your sponsorship is **public**, your GitHub name, avatar and profile link appear on GitHub's page of Lithium's sponsors on the supporters board of the [donate page](/donate/), and now and then on the home page, which thanks one public supporter at random. The board ranks supporters by what they've given in all, one-time and monthly together, but never shows an amount. Avatars there load from GitHub's servers. If you make it **private**, your name is never shown: the board only counts you among the private supporters, and only you, GitHub and us know about it.

**Feedback posted on GitHub.** A feature request or an issue report you leave ticked "Post it on GitHub" becomes a public GitHub issue that anyone can read: its title and text, and for an issue report the platform and app version (and, when the app's diagnostic report is sent, the app and server versions it names). Your email address, the rest of the diagnostic report and your IP address are never put on GitHub. The issue is posted under the Lithium team's account, not yours, and GitHub keeps it as its [privacy statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement) describes. Ask us and we'll edit or delete it.

## How long we keep it

GitHub keeps donation records as its privacy statement describes; we keep the payout records accounting law requires. Feedback emails are kept in the team’s mailbox for as long as they’re useful, then deleted. Feedback posted on GitHub stays there until we close and delete it, or you ask us to.

## Your rights

You can make your sponsorship private, or cancel it, at any time in your GitHub account; GitHub keeps your payment details. For anything else, write to the address in the [legal notice](/legal/). We answer within 30 days.

## Changes

If this policy changes, the date at the top changes with it.
