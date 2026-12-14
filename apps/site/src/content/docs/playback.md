---
title: Playing as is, or converting
description: "Why a file sometimes plays exactly as it is and sometimes gets converted by the server, and what that changes."
group: Watching
order: 2
builtOn: [ffmpeg, openh264, hlsjs, hyper]
---

Video files come in many formats, and your TV, laptop and web browser don't all play the same ones. When you press play, the app tells the server what it can handle, and the server picks the simplest way to get the file to your screen with the most quality. The server reads and converts files with [FFmpeg](https://ffmpeg.org/); web browsers play its streams with [hls.js](https://github.com/video-dev/hls.js).

## The three ways a file plays

- **Direct play.** The device plays the file exactly as it is. You get the full picture and sound, and the server barely works.
- **Direct stream.** The picture suits the device, but the file's packaging doesn't. The server repackages it on the fly without touching the picture. Sometimes the sound is converted too. It costs the server little.
- **Converting.** The device can't play the picture, so the server converts it live. This is the only case where the server works hard.

The server only converts what it must. It doesn't lower the resolution, drop HDR or make lossless sound lossy unless the screen needs it.

## Why a file gets converted

- The device can't decode the video format.
- The screen doesn't show HDR, so the picture is converted to standard range.
- The picture is bigger than the device can show, like a 4K file on a 1080p device.
- The device can't play the sound format, or has fewer speakers than the file has channels (only the sound is converted).
- You picked a lower quality in the player.
- You turned on subtitles that are pictures rather than text. They are drawn into the picture.

## What converting changes

- **Starting time.** Direct play starts almost at once. Converting takes a few more seconds.
- **The server's work.** Converting video is heavy. A computer whose graphics chip can encode video does it much faster, and the server uses one on its own when it finds one. See [Configuration](/docs/configuration/).
- **Quality.** Converted video is close to the original, but not identical.

## Choosing quality

In the player, press **Settings**. Under **Quality**, choose **Original**, **20 Mb/s**, **8 Mb/s**, **4 Mb/s**, **2 Mb/s** or **1 Mb/s**.

**Original** is the default and the best choice at home. When the connection can't keep up with it, the player lowers the quality on its own, one step at a time, until playback is smooth, and raises it again once the connection allows. A quality you pick yourself stays as you picked it. A lower quality always means converting. The video carries on from where you were.

## When the connection drops

The player loads about ten minutes of video ahead (less on TVs and phones, to fit their memory), and holds the current and next song whole. If the connection drops, in a tunnel or when the server restarts, it keeps playing what it has and shows **Reconnecting…**. As soon as the server answers again, it carries on where it was, as many times as needed. It shows a message only after five minutes without the server, or plays the copy you [kept offline](/docs/offline/) if there is one.

Where you stopped is saved even while the server is out of reach, and sent as soon as it answers.

## Audio and subtitles

The player's **Settings** panel also has:

- **Audio**: the file's audio tracks, when there are several. A track other than the main one makes the server repackage the file, without converting the picture.
- **Subtitles**: **Off**, or one of the tracks. Forced tracks are marked "forced".
- **Find subtitles…**: search for more subtitles and download them.
- **Subtitle size**: how big subtitles look, on every device you use.

### When subtitles are early or late

A downloaded subtitle is often made for another release of the film, so it can show too early or too late. The first time you choose a subtitle file, the server matches it to the voices: the player says **Syncing subtitles to the voices…** at its top right, then how much it moved them. It listens to only a few minutes of the film, so this takes seconds. Subtitles inside the video file are made for it and aren't synced unless you ask.

To fix it yourself, open **Settings** while the subtitles show. Under **Subtitle timing**:

- **−0.1 s** and **+0.1 s** show the subtitles earlier or later. The change shows within a second.
- **Sync to voices** matches them to the voices again.
- **Reset** puts them back as the file has them.

The timing is saved for this file, for everyone on the server. On Android TV, the app's own player uses the saved timing but has no buttons to change it.

Text subtitles are shown by the device, so you can switch them freely. Picture subtitles have to be drawn into the video by the server: turning them on or off converts the video and restarts it from where you were.

Your usual languages are in **Settings**, under **Languages**: **Audio**, and **Subtitles** (**Off**, **Only for foreign dialogue and signs**, or **Always**). The player starts with these.

## What Stream info shows

Press **Stream info** at the top of the player:

- **Playback**: **Direct play**, **Direct stream** or **Converting**.
- **Why**: the reasons in plain words, like "This screen doesn't show HDR, so the picture is converted to standard range."
- **Quality**, and the **Server** it comes from.
- The file itself: **Container**, **Video**, **HDR**, **Audio**, **Bitrate** and **Size**.

If you run the server, its **Overview** page shows what's playing now, who is watching, and how each title plays.

## Common questions

**Is converting bad?**
No. It's what lets any screen play any file. It just takes more of the server's effort and a few more seconds to start.

**Several people watch at once and it stutters. What can I do?**
Each conversion keeps the server busy. Watch on devices that play the files as they are, or run the server on a computer whose graphics chip can encode video.
