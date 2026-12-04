# Proposal

## Why
A video kept offline gets one audio track and no subtitles, and the 1080p/720p choices re-encode the picture. People want the movie as good as on the server, in their languages, with their subtitles, on a device without a network.

## What Changes
- **Before keeping a video** (movie, episode, season, show), a dialog asks for:
  - the audio languages (several allowed);
  - subtitles: none, forced only, or chosen languages;
  - the quality: the same as the server, or 720p to save space.

  It's pre-filled from the person's last choice on that device (else their audio and subtitle settings) and shows the size. For a show, the choice applies to every episode it keeps, new ones too.
- **"Same quality" copies:**
  - the picture is copied as is (only rewrapped into MP4);
  - every chosen audio track is kept, copied when the device plays it, else converted to AAC;
  - the original file is downloaded untouched when the device plays it as it is and nothing is left out.
- **Subtitles** are kept as WebVTT files next to the video and play offline. Image subtitles (PGS, DVD) can't be text: choosing one burns it into the picture, which re-encodes the video, and the dialog says so.
- **Offline playback** offers the kept audio languages and subtitles in the player.
- **"Change languages…"** on a kept video edits its choice; only what changed downloads again.

## Capabilities

### New Capabilities
- None.

### Modified Capabilities
- `offline`: video choices, same-quality copies, subtitles kept offline.

## Non-goals
- Choices for playlists (they use the last choice).
- Switching audio languages offline where the web view can't (Android's): the first chosen language plays there.
