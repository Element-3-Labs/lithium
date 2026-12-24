# Proposal

## Why

The full-screen music player shows a large, static album cover. An opt-in "membrane" mode makes the cover push out on the bass and spring back, like a subwoofer cone, so the player feels alive while music plays. It is purely visual and must never change what is heard.

## What Changes

- A switch, "React to the music", at the bottom right of the cover in the full-screen music player: shown on hover, on keyboard/D-pad focus, and always on touch screens. Off by default, remembered per device.
- When on, the cover scales with the song's bass (about 20–150 Hz), through a damped spring: a quick push, a slight overshoot and a soft settle, never a jitter. Turning it on or off, pausing and resuming ease in and out instead of snapping.
- Music only: tracks, not videos or other audio files.
- Live analysis on each device:
  - web-based apps (browser, Mac/Windows/Linux desktop, Android phones and tablets, Tizen, webOS, Xbox): a Web Audio branch that only listens;
  - the iPhone/iPad app: a read-only audio tap on its native player;
  - the Apple TV app: a read-only audio tap on its player, with a focusable toggle on the cover.
- Playback stays exactly as it is: the equalizer, volume leveling, volume, crossfade and streaming keep working unchanged, with the option on or off.

## Capabilities

### New Capabilities

### Modified Capabilities
- `web-ui`: a new requirement, "Full-screen player membrane cover".
- `tv-apps`: a new requirement, "Apple TV full-screen player membrane cover", so the Apple TV app keeps matching the web full player.

## Non-goals

- Android TV and Fire TV: music plays there in the native ExoPlayer screen, which shows no album cover, so there is no cover to animate.
- Songs the iPhone app or Apple TV stream as a conversion (HLS): their native players don't let an audio tap hear those, so the cover stays still for them.
- Controlling another device's playback (remote control): nothing plays here to listen to, so the switch doesn't show.
- Any other visualizer (bars, colours, the blurred backdrop).
- Syncing the setting across devices.

## Impact

- `packages/core`: a new shared motion model (bass level → cover scale), with unit tests.
- `apps/web`: the audio graph (`lib/equalizer.ts`) gains a listen-only branch; `MediaPlayer.tsx` (it chooses hls.js over Safari's own HLS while the option is on, as it already does with the equalizer); `player/NowPlaying.tsx` (the switch and the animation); `lib/nativeAudio.ts` (bass events from the iPhone app).
- `apps/ios`: `NativeAudioPlugin` gains a read-only audio tap.
- `apps/appletv`: a new local Expo module that taps react-native-video's player through its plugin API; the music `NowPlaying` animates its cover.
- `apps/site`: a catalog entry and a point on the music page.
- E2E: a new `apps/web/tests/e2e/now-playing-membrane.mjs`.
- No server, API or dependency changes.
