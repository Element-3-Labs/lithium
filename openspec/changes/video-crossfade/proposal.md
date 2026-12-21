# Proposal

## Why
Music video clips played one after another (an "Other videos" library's Play or Shuffle) fall silent between clips: each video plays to its end, then the next one loads and starts. Songs can crossfade; videos can't.

## What Changes
- **Crossfade between videos** (Settings → Playback, Off by default, 1 to 12 s, synced with the person's other settings): over a video's last seconds its sound falls while the next queued video's sound rises; the first video's picture stays to its end, then the next one shows, as far in as its sound.
- Web (desktop app, browsers): the outgoing video element moves to a layer above the player for its last seconds (`fadeOutVideo`), while the queue moves on under it.
- Apple TV: the next video's screen replaces the player, so a layer above every screen plays the outgoing video's last seconds from the same stream (`videoFade.tsx`).
- Where two videos can't play at once, the setting says so and videos switch as before: TVs' shells and browsers (Tizen, webOS, Android TV), Android (videos play in ExoPlayer), iPhone and iPad (no volume).

## Capabilities

### New Capabilities
- None.

### Modified Capabilities
- `playback-state`: a crossfade between the queue's videos.

## Non-goals
- A crossfade of the picture: it switches at the end, as asked.
