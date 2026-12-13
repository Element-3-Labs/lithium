# Proposal: volume-leveling

## Why

A music library gathered over years isn't even in volume: some albums are mastered much louder than others, so a shuffled queue jumps between too quiet and too loud. The owner wants this handled by the server, for an even listen on every device, without retagging files.

## What Changes

- **The server measures every song** with ffmpeg's EBU R128 meter (integrated loudness and true peak), in a background job ("Measuring loudness" on the Jobs page) that waits while anything plays. An album's loudness follows from its songs'.
- **Each song gets its gains** (ReplayGain 2.0, −18 LUFS reference, kept so the peak stays under −1 dBTP, a boost capped at +20 dB): `track_gain` and `album_gain` on items, and OpenSubsonic `replayGain` for Subsonic apps.
- **Apps apply the gain where they can; the server converts it in where they can't.** A playback request takes `gain_db`; a non-zero one converts the song with that volume change.
  - Web, desktop and Android phone: the gain joins the Web Audio chain's preamp.
  - iPhone and iPad (no Web Audio when locked): `gain_db`.
  - Android TV: a cut is ExoPlayer's volume; a boost is `gain_db`.
  - Apple TV: the same split, by its own player (handed to the Apple TV app's owner).
- **A per-person choice**, Settings → Playback → Volume leveling: Auto (default: album gain while an album plays in order, the song's own otherwise), Each song, Each album, Off. Kept with the person's equalizer, so every device follows it.

## Capabilities

### New Capabilities
- `volume-leveling`: loudness measuring, the gains, how they're applied, and the person's choice.

## Impact

- Migration `0088_loudness.sql` (columns on `media_files` and `items`), a new background job.
- API: `Item.track_gain`, `Item.album_gain`, `PlaybackRequest.gain_db`, `Equalizer.leveling`; generated client.
- `packages/core`: `levelGain`, `gainSplit`.
- Web player, Settings → Playback, Android TV's native player.
