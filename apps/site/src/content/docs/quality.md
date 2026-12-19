---
title: Quality profiles and release rules
description: "How Lithium decides which release is good enough to download, and when to replace a file with a better one."
group: Getting new media
order: 2
---

The same movie is often listed many times: small and large files, different sources, different languages. A **quality profile** tells Lithium which of them you'd accept, which you prefer, and when a file is good enough to stop looking. In the app, profiles live in **Settings → Release rules**.

## The quality ladder

Every release gets a quality, read from its name. Qualities sit on a ladder, lowest first. For video, the resolution counts first (480p, 720p, 1080p, 2160p, also called 4K), then the source: a TV recording, a web download, a Blu-ray, and a remux (an untouched copy of the disc) at the top. Music has its own ladder, from MP3 to 24-bit FLAC.

A profile says:

- **Allowed qualities**: the steps you accept. Anything else is refused.
- **Stop upgrading at**: once a file reaches this quality, Lithium stops looking for a better one.

Lithium comes with ready-made profiles: **Any HD**, **1080p** and **4K** for video, **Music: Any** and **Music: Lossless** for music. You can edit them, or press **New profile** to make your own. A profile can be removed once no library uses it.

## Which profile applies

Each library has one profile for its new downloads: edit the library and look under **Downloads**, at **Release rules for new downloads**. Music libraries start with **Music: Any**; other libraries with the first profile in the list, **Any HD** unless you removed it.

Any title on your [wanted list](/docs/wanted/) can use another one: on its page, change **Quality** from **Library default** to the profile you want. That choice applies to this title only.

## Release rules

Besides qualities, a profile can refuse or prefer releases. Every rule must pass for Lithium to grab a release on its own; you can still grab any release by hand.

- **Audio languages**: check the languages you want. With none checked, any language is accepted. A release with no language in its name is taken to be in English, and releases marked as having several languages always count.
- **Size**: the smallest and largest file, in GB, for a movie, for one episode and for an album. Each is optional. A season pack is judged per episode: its size divided by the episodes it holds.
- **Fewest seeders**: refuse releases that too few people share, since they download slowly or never finish. The default is 1.
- **Grab on its own from a confidence of**: see [Confidence](#confidence) below. The default is 70.
- **Preferred words**: words that make a release rank higher, one per line, written as "word = points", for example "Atmos = 30". They never make a release acceptable on their own; they only help pick between releases that fit.
- **Rejected words**: words that refuse a release outright, separated by commas, for example "Hardcoded" for burned-in subtitles.
- **Required words**: at least one of them must be in the name, for example "MULTi, VOSTFR". Leave it empty to need none.
- **Preferred release groups** and **Blocked release groups**: the group is the name at the end of a release, after the last dash. A preferred group ranks higher; a blocked one is refused.
- **Blocked codecs** and **Blocked HDR**: refuse H.264, HEVC, AV1, VC-1, MPEG-2 or Xvid, and Dolby Vision (with or without an HDR10 fallback), HDR10+ or HLG, for screens that can't play them.
- **Wait for a better release** (hours, 0 by default): once a release that fits appears, Lithium waits this long for one at **Stop upgrading at** before grabbing the best it found. A release at that quality is grabbed at once, and **Search now** never waits.
- **Skip releases older than** (days): refuse releases published longer ago, when the source gives a date.

When two releases are otherwise equal, the source with the higher place in **Settings → Indexers** (the lower **Priority** number) wins.

## Confidence

Each release found for a wanted title gets a **confidence**, from 0 to 100: how sure Lithium is that it's that movie, show or album. It adds up:

- **Title**, up to 45: the same title 45, the original or another country's title (from TMDB) 40, a title spelled close 10.
- **Year**, up to 35: for a movie, the same year 35, one year off 25, missing or different 0. Shows usually carry no year: none, or the year they started, counts 35. For an album, the artist counts here.
- **Size**, up to 10: whether the size is usual for the quality and the running time (110 minutes a movie, 45 an episode).
- **Season and episode**, up to 10: the episode or season exists for the show; a movie or album names no episode.

The same title with its year (or one off) always reaches 70, whatever its size. A different year, a missing year or a title only spelled close stays below it. Lower the minimum to take those too.

## "Fits the profile"

When you look at releases on a wanted title's page, each one gets a verdict and its confidence, with what it's made of ("title matches · year matches · size fits"). **Fits the profile** means it passes every rule, and shows the quality Lithium read from its name. Otherwise you see the reasons, in plain words:

- "Not an allowed quality"
- "Not in an accepted language"
- "Too small for a movie (0.4 GB, at least 1 GB)" or "Too large for an episode"
- "Not sure it's this title (confidence 54, needs 70)"
- "Fewer than … seeders", with your minimum
- "Contains a rejected word" or "Missing a required word"
- "Release group … is blocked", "AV1 is blocked"
- "Released 400 days ago (at most 180)"
- "Waiting for a better release: 3 h 20 min left"
- "Not an upgrade over" the quality you already have
- "The file already meets the profile's cutoff": your file has reached **Stop upgrading at**

When it picks on its own, Lithium only takes releases that fit. Among those, quality counts most; preferred words and groups, a corrected re-release (a "proper" or "repack"), more seeders and the source's priority add to a release's score.

## Upgrades

When you have a file below **Stop upgrading at**, the title shows **Looking for better quality**, and Lithium keeps checking for a higher step on the ladder. A corrected re-release of the same quality also counts as an upgrade.

When the better version is downloaded, it goes into your library, and the older copy is removed. That's the library option **Remove the older version after an upgrade**, on by default. Lithium only removes versions it downloaded itself and that nobody changed since. Your own files are always kept.

To stop upgrades for one movie, set **Get it** to **Not now** on its page.

## Common questions

**Why did Lithium skip a release that looks fine to me?**
Open the title's page: every release lists the rules it broke. You can still press **Grab** on it by hand.

**Should I pick 4K?**
Only if your screens and disk space are up to it. 4K files are several times larger. **Any HD** works well for most homes.

**Why does a release of the right movie say "Not sure it's this title"?**
Its name differs from the title Lithium knows, or its year does. Check the confidence reasons. If it is the right one, grab it by hand, or lower the minimum confidence.

**I changed a profile. Does Lithium re-download everything?**
No. New rules apply to future searches. Titles below the new **Stop upgrading at** are upgraded as better releases appear.

**Can I test my rules before waiting for a download?**
Yes. In **Settings → Indexers**, **Try a search** can judge results with any profile. See [Indexers and sites](/docs/indexers/).
