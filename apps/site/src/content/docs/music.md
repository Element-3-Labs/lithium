---
title: Listening to music
description: "The music bar and the full-screen player, the queue, radios, speakers, keys and gestures, the sleep timer, lyrics, crossfade, the equalizer, and your status on Discord."
group: Watching
order: 5
builtOn: [ffmpeg, lofty, image, notify]
---

Music plays in a bar along the bottom of the app, so you can keep browsing while it plays. The same queue holds songs and videos, and it's kept when Lithium closes.

## The music bar and the full player

The bar shows the song, previous, play and next, the timeline, shuffle, repeat, the queue and the volume. Its artist and album names open their pages.

Tap the **cover or the title** to open the **full player**. It fills the screen on a phone, a tablet or a computer, over the album's colours: a large cover, the timeline, and every control. From there:

- **About this song** (ⓘ): the file's format and quality, whether it plays as is or converted, its genres, the equalizer it uses, and how often you've played it.
- **Lyrics**, from the song's files or found online (see below).
- **Sleep timer** (the moon).
- **Play on**: send what's playing to another of your apps (see [Casting and remote control](/docs/casting/)).
- The artist and album names open their pages.

Close it with the chevron at the top, **Escape**, or your phone's **Back**: you're back on the page you were on.

On a phone, picking a song opens the full player straight away; elsewhere it plays in the bar, and the full player opens when you ask for it.

On a phone the bar keeps only the cover, the names, play and next, with a thin line along its top showing how far the song is. Everything else is in the full player.

## Keys and gestures

| Key | What it does |
|---|---|
| **Space** | Play or pause, from any page (not while typing in a field) |
| **N** | Open the full player |
| **Q** | Open the queue |
| Media keys, headphones | Play, pause, next and previous; turn them off in **Settings → Playback → Media keys** |

On a touch screen:

- **The music bar:** swipe left or right to skip, swipe up to open the full player.
- **The full player's cover:** swipe left or right to skip, down to close, up to open the queue.

Every gesture has a button that does the same.

## The queue

**Play** on an album, an artist or a playlist starts a queue, and Lithium goes on with the rest of it. **Play next** and **Add to queue** in any item's menu add to it: **Play next** right after the song playing, **Add to queue** after your other additions. Either way, what you add plays before the rest of the album, artist or radio. The queue (**Q**, or its button) opens at the song playing, with the two before it above. Your additions are under **Next in queue**, and the rest under **Then, from …**. There:

- Pick any song to play from there.
- Reorder by dragging, with **Alt+↑ / Alt+↓**, or from a song's menu.
- Remove songs, one or several at a time, or clear what's after the current one.
- Save it as a playlist.

**Shuffle** mixes the whole queue; turning it off puts the original order back. **Repeat** cycles through off, the whole queue, and this song.

## Radios and Start radio

**Start radio**, in the menu of an artist, an album or a song, plays music like it without end: that artist, artists like them, and songs of the same genres and years. Radio libraries also hold radios made from rules, and **Made for you** radios for each listener. See [Radio](/docs/radio/#radios).

## On your speakers

The music bar's cast button sends the queue to a Sonos or another speaker on your network, or to a smart TV. The remote bar then drives it: previous, next, and any song of the queue. See [Music on speakers](/docs/casting/#music-on-speakers).

## Sleep timer

In the full player, the moon button stops the music:

- **In 15, 30, 45 or 60 minutes.** The music fades out over the last 10 seconds, then pauses.
- **At the end of this song**, or **of this album.** The queue moves on to the next song and waits there, paused.

The button shows what's left. Choose **Turn off** to cancel. The timer is for the device it was set on, and a restart forgets it.

## Lyrics

Lithium reads lyrics from your files first. For each song it looks for, in order:

1. **A `.lrc` file** with the song's name, beside it: `03 Sea Glass.lrc` next to `03 Sea Glass.flac`.
2. **A `.txt` file** with the song's name.
3. **Lyrics in the song's tags** (ID3 `USLT`, Vorbis `LYRICS`, MP4 `©lyr`), as most taggers write them.

A `.lrc` file has a time before each line, so the full player can follow the song:

```
[ar:Aurora Lines]
[ti:Sea Glass]
[00:12.40]The tide comes in without a sound
[00:17.90]and leaves the glass behind
[01:02.15][02:10.30]We keep what the water gives
```

Lines can carry several times (a repeated chorus); `[ar:…]`-style lines about the file are skipped. Text without times shows as plain lyrics that scroll.

With synced lyrics, the line being sung lights up and stays in view; tap a line to play from there. Nothing to rescan: Lithium reads the lyrics when you open them, so a `.lrc` added today shows up at once.

When a song has none of its own, opening **Lyrics** asks your server to find them on [LRCLIB](https://lrclib.net/), a free lyrics library, preferring synced ones. Only the song's title, artist, album and length are sent. The server keeps what it finds where the library keeps artwork: beside the song as a `.lrc` or `.txt` file when artwork is saved next to your media files (never over a file of yours), else in its data folder. When LRCLIB has nothing, the player says **No lyrics found for this song**.

## Between songs: crossfade and gapless albums

**Settings → Playback → Crossfade between songs** blends the end of a song into the next, from 0 (off) to 12 seconds. **Not within an album**, on by default, keeps an album's songs following each other without a gap, as recorded: live albums and concept albums play as one. The next song is always made ready before the current one ends. Both follow you to every device.

## The equalizer

**Settings → Playback → Equalizer**: ten bands and a preamp, with presets from Rock to Classical, or your own curves. Rules pick a curve by genre ("Hip hop → Bass boost"), from your files' tags and MusicBrainz. The equalizer follows you to every device and every server you use. On the iPhone, the iPad and the Apple TV, the server plays songs through your curve as it converts them (in AAC, so a lossless file loses a little when a curve is on). It converts only what plays, in a few seconds, and deletes the converted copy afterwards: your files don't change and your library takes no more space. A new preset is heard after a short pause. It doesn't apply when casting, in the Android TV app, nor to songs kept offline on an iPhone or iPad. **About this song** in the full player says which curve a song uses, and why. The setup checklist on Home has a **Try the equalizer by genre** step: it opens these settings, and is done once the equalizer is on with **Use the genre presets**.

## Covers

Songs show their album's cover. An album or artist with no picture at all, in its files or from MusicBrainz, gets a drawn cover with its name, so no tile is ever blank. In the full player, the Lithium logo takes its place instead: it drifts about the middle, as if caged, and stops when you pause. Every drum throws it against a wall, with a flash of light: faint in the quiet parts, strong in the main one. Turn off **React to the music**, at the bottom right, and it only drifts. To see it for every song, choose **Caged logo** at the bottom left of the cover; **Covers** goes back. Each device keeps its own choice.

Choose **Queue** in the same place to see the queue instead of the cover: the playing song is large, the one before it above, the next ones under it, and the list slides to each new song. Press a song to play it (the ones before it stay in the queue), or the playing one to pause. To reorder or remove songs, open the queue with its button. In the Android TV app, music plays without a cover, so there is no such choice.

With **Audio spectrum**, the seekbar moves to the middle of the screen and its line runs on to the edge, bending with the music in the song's colour. It crackles like an electric current; turn off **Glow**, at the bottom right, for a plain line. Songs converted while they stream on an iPhone or Apple TV, and music on another device you control, get a slow wave instead: the app can't hear those.

With **Night drive**, a car drives along an endless neon road behind the whole player, in the album's colours. The road is built from the song's drums: blocks come up ahead, and the car changes lane right on the beat to avoid them. Where the song is strong, a ramp comes up now and then: the car jumps, hangs in the air, then slams down on a hard bass drum in a spray of sparks. As the song goes on, it also speeds up over arrows of light just before a chorus (never where the song is calm), slips between closing doors and overtakes slower cars. It drives slowly in calm songs and fast in nervous ones, where its tail slides out as it changes lane, brakes between two songs while the colours change, and rolls to a stop when you pause. The title is painted over it in brush letters, edged in the album's colour like the controls. Live radio needs a few seconds before its beat is clear, and for music on another device you control, the car just cruises. It needs a browser or TV that can draw 3D (WebGL 2), and isn't on the Apple TV yet. The car is a modified [Duke '69](https://sketchfab.com/3d-models/duke-69-low-poly-model-46fed79f600c4fc69e060991f9e3e4f9) by Daniel Zhabotinsky; the city is made of modified buildings from [Cyberpunk City #1](https://sketchfab.com/3d-models/cyberpunk-city-1-14d2eaa145ee42938e004115871adf6c) by born2012, and [Asian Themed Low Poly Night City Buildings](https://sketchfab.com/3d-models/asian-themed-low-poly-night-city-buildings-9f0343aff4814b758dc6e905aba5b5e0) and [Low Poly Night City Building Skyline](https://sketchfab.com/3d-models/low-poly-night-city-building-skyline-b0035b8713b048bb8ddf311ee67c28c8) by 99.Miles (all [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)).

With **Waves**, the cover and the controls stay as they are, and a dark sea of dots replaces the blurred picture behind them, as if you flew over it. Its colours are the album's in front and the opposite ones at the horizon. Every bass drum raises a wave which rolls away, every snare sends a wave of light, and voices and cymbals stir the water. You glide over calm songs and speed over quick ones, and it comes to rest when you pause. Songs your device can't listen to, as with **Audio spectrum**, get a calm sea. It isn't on the Apple TV yet, nor on devices without a graphics card.

With **Vinyl**, the cover becomes the round label of a record whose grooves fill the screen. It turns while the music plays, and slows to a stop when you pause. You hear it too, on computers, phones and the Apple TV: the song slows down with the record, and gathers speed when you play it again. On an iPhone, an iPad or an Apple TV, a song your server converts (for the equalizer or volume leveling, for example) pauses at once instead. It works on every device that shows covers, the Apple TV too.

With **Night drive** and **Waves**, the button at the bottom right of the screen hides the cover, the title and every control, to watch the scene alone while the music plays. The button fades out too after a few seconds: move the mouse, tap the screen or press a key to see it. Press it again to bring them back; they're also back the next time you open the player.

To use your own logo instead of Lithium's, open the server's **Settings → Server → Player logo** and pick a JPEG, PNG or WebP picture (up to 10 MB). A transparent background looks best. Everyone who plays music from this server sees it; **Use Lithium’s** goes back.

## The album's colours

While music plays, the whole app takes the colours of the album's cover, and keeps them from one song to the next. A song has its album's colours and cover. Pointing at or focusing an album or a song tints the page with its colours too, as a movie's poster does. A movie or album page you open shows its own colours while it's open. Turn this off in **Settings → Appearance → Colors from the artwork**. TV mode keeps its usual colours.

## Your status on Discord

In the desktop app, **Settings → Playback → Discord** shows the song playing as your Discord status, "Listening to", the way Spotify does: the song, its artist and album, and how far it is. Turn on **Show what I listen to on Discord**. It's off at first, and set for each computer.

It works while Discord runs on the same computer. Videos never show. Pausing, stopping or quitting Lithium clears the status. The switch appears only in the desktop app.

## Your listening history

Link [ListenBrainz or Last.fm](/docs/listening-history/) and every song you play to the end goes to your account there, with what's playing now. Your past plays can come into Lithium too.

## Other music apps

Prefer an app made for Subsonic or Jellyfin servers, like Symfonium, Finamp, Feishin, Amperfy or Music Assistant? It can play your Lithium music too: see [Music apps](/docs/music-apps/).
