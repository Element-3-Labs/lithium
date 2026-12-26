## Why

On the Apple TV, playback is the main feature, and it showed the loading spinner several times in an evening on the home network. Claudy's logs show the Apple TV's player (AVPlayer) keeping only 40–90 seconds loaded ahead, though the app asks for 10 minutes: AVPlayer treats `preferredForwardBufferDuration` as a hint and stops loading early. Every film on that server comes from a NAS over SMB, then through the server; any pause on that path longer than what's loaded shows the spinner. The web player already keeps 10 minutes ahead (hls.js); the Apple TV, the iPhone app (Safari's own HLS, the same AVPlayer) and Android TV (ExoPlayer, 60 s) don't (FR-8 streaming, G-x TV-first).

## What Changes

- The Apple TV app plays converted streams (HLS) through a small read-ahead cache on the device: a local HTTP server on 127.0.0.1 that AVPlayer reads from, which loads the stream's segments from the server in order, up to 10 minutes (and at most 1 GB) past what AVPlayer asks for, and keeps them on the device's cache folder. A segment already there comes at once; one that isn't comes straight from the server, as today.
- The iPhone app's video player does the same, with the same cache (a Capacitor plugin, the same Swift).
- Android TV's player loads up to 10 minutes ahead, within 200 MB of memory (was 60 s).
- Each wait report (`logs-on-disk`) also says how much the cache held, so a spinner shows whether the cache ran dry.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `tv-apps`: Apple TV and Android TV keep up to 10 minutes loaded ahead.
- `streaming`: the iPhone app's video keeps up to 10 minutes loaded ahead.

## Non-goals

- Files played as they are (direct play: an MP4 the Apple TV reads itself): AVPlayer reads them by byte ranges; a range cache is a change of its own. Most library files (MKV) are converted (remuxed) and go through the cache.
- Downloads for offline viewing: they exist already.
- Changing the server's segments or playlists.

## Impact

- `apps/appletv/modules/read-ahead/` (new Expo module, Swift), `src/player/Player.tsx`, `src/lib/readAhead.ts`.
- `apps/ios/ios/App/App/` (the same Swift in a Capacitor plugin), `apps/web/src/lib/readAhead.ts`, `MediaPlayer.tsx` (the native-HLS URL on the iPhone app).
- `apps/android/.../PlayerActivity.java` (buffer sizes).
- Website: the Apple TV and streaming pages say it plays through network hiccups.
