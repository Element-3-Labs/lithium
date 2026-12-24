# Design

## Context

See proposal.md. Here is what shapes the approach:
- **Web apps:** music plays in pooled `<audio>` elements (`lib/audioPool.ts`). The equalizer (`lib/equalizer.ts`) already routes an element through Web Audio when its curve isn't flat: source → preamp → 10 filters → `level` gain → destination. The routing is permanent (one `MediaElementSource` per element). It's skipped on iPhone/iPad and for Safari's own HLS (`.m3u8`), which gives Web Audio silence. `MediaPlayer` already picks hls.js over native HLS when the equalizer could route.
- **Volume on routed elements:** WebKit ignores an element's own `volume` once it's routed, so volume goes through the `level` gain (`setLevel`). The crossfade (`lib/fader.ts`) still writes `element.volume`, so in Safari and the Mac app a routed song doesn't fade. That happens today with the equalizer on, and routing more songs would make it happen more often.
- **iPhone/iPad app:** music plays in `NativeAudioPlugin` (Swift), one `AVPlayer` per `Song` (`apps/ios/ios/App/App/SceneDelegate.swift`). Web Audio isn't usable there.
- **Apple TV:** music plays through react-native-video 6.20 (`AVPlayer`). Its `RNVAVPlayerPlugin` API hands a plugin each `AVPlayer` it creates (`onInstanceCreated`).
- **Android TV / Fire TV:** music plays in ExoPlayer's own screen, which has no cover (out of scope, see proposal).

## Goals / Non-Goals

**Goals:**
- One motion model, shared by every app, so the membrane feels the same everywhere.
- Listening never alters the signal or the volume path.
- Nothing listens, routes or taps unless the switch is on and the full player shows a music track.

**Non-Goals:**
- Beat or tempo detection: the membrane follows the bass envelope, like a real cone.

## Decisions

### The motion model lives in `@lithium/core` (`membrane.ts`)
`createMembrane()` returns `step(level, dt, playing) → scale` and `reset()`.
- **Input:** the RMS of the signal low-passed at about 150 Hz, sampled once per animation frame (web) or per tap buffer, delivered at about 60/s (native).
- **Adaptive gain:** a peak follower (instant rise, a slow fall over about 4 s, with a floor so silence doesn't amplify noise). `drive = clamp(level / peak, 0, 1)`. Quiet and loud masters then move alike.
- **Spring:** semi-implicit Euler on `x'' = k(drive − x) − c·x'`, k = 600, ζ = 0.55 (c = 2ζ√k), with `dt` clamped to 1/30 s. It's underdamped, so a kick overshoots slightly and settles, like a cone. That smoothing is what removes the frame-to-frame flicker of a raw level.
- **Envelope:** `amount` moves towards 1 (playing, on) or 0 (paused, off, no level) at about 1/0.3 s. `scale = 1 + 0.06 · x · amount`. Every transition therefore eases, and a paused cover glides back to 1.

*Alternatives:* a CSS transition on the scale lags and fights per-frame updates. A plain one-pole smoother looks mushy and has no membrane "kick". FFT peak picking is jittery and costs more.

### Web: a listen-only branch on the existing chain
- `route(element)` holds the routing code from `applyCurve`, unchanged, with every existing guard. `applyCurve` calls it as before, for a non-flat curve only.
- Each chain gets `lowpass (150 Hz, Q 0.7) → AnalyserNode (fftSize 1024)`, fed from the last filter (before `level`, so the volume doesn't change the reading), and **not connected to the destination**. It's built only when `listenBass(element)` is first called. `bassLevel(element)` reads the time-domain RMS, or returns null when unrouted.
- `listenBass(element)` routes a flat chain when needed. A flat chain is identity: preamp 1, filters at 0 dB.
- `NowPlaying` gets the playing element only for `kind === 'track'`. A rAF loop runs while the player is open, the switch is on and a source exists. It writes `style.transform` to the playing cover directly, with no React state per frame. `prefers-reduced-motion` isn't an override, because the switch is an explicit opt-in that's off by default.
- `MediaPlayer` adds `!membrane.get()` to the native-HLS condition, as for the equalizer.

### Volume of routed elements goes through the chain everywhere
- `equalizer.ts` gains `volumeOf(element)` (the `level` gain when routed, else `element.volume`) and `setVolume(element, v)` (`setLevel` plus `element.volume = 1` when routed, else `element.volume = v`).
- `fader.ts` uses both, so a crossfade fades in WebKit whether the equalizer or the membrane did the routing. This fixes the existing equalizer case as well.
- `route()` keeps copying the element's current volume into `level`, so routing mid-song keeps the loudness.

### Native taps read and never write
- **iPhone app:** `NativeAudioPlugin.startBass({ id })` sets an `AVMutableAudioMix` with an `MTAudioProcessingTap` on that song's `AVPlayerItem`. In `process`, it calls `MTAudioProcessingTapGetSourceAudio` (which fills the buffers that play) and then only reads them: a one-pole lowpass (150 Hz) and the RMS of the buffer. The level is posted to the main thread at most every 16 ms, as `notifyListeners("bass", { id, level })`. `stopBass()` sets `audioMix = nil`.
- **Apple TV:** a local Expo module, `modules/bass-tap`, registers an `RNVAVPlayerPlugin`. It KVO-observes each player's `currentItem` and attaches the same tap while JS observes (`startObserving` and `stopObserving` for `onBass`).
- The tap code (about 60 lines) is duplicated across the two native projects, which share no Swift target. Each copy has a comment naming the other.
- On HLS items, AVFoundation doesn't call the tap. There's no level, so `amount` stays 0 and the cover stays still. A `shortcut:` comment records this.

*Alternatives:* `AVAudioEngine` would replace the player, which is a playback risk. Android's `Visualizer` needs the microphone permission.

### Settings
A per-device boolean, `lithium-membrane`, in localStorage (web, like `navSound`) and in the Apple TV's own storage (like its `navSound`). It's off by default.

## Risks / Trade-offs

- [A routed element stays routed (a Web Audio rule)] → This is identical to the equalizer today. Volume and crossfade now go through the chain, and the HLS choice already looks at `attached(element)`.
- [Routing a song mid-play on WebKit could click] → The chain starts flat and the level gain is copied from the element's volume. The e2e test checks that playback continues without a gap.
- [Turning the switch on while a song plays through Safari's own HLS] → `route` refuses, so no switch shows for that song. The next song uses hls.js.
- [Setting an audioMix mid-play on AVPlayer] → This is a supported API. It's attached only on opt-in and removed when the player closes or the switch goes off.
- [Battery: rAF + analyser] → These run only while the full player is open with the switch on.

## Migration Plan

Nothing to migrate: the switch is new and off by default. Rollback is a revert.
