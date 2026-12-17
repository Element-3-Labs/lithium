## Why
On iPhone and iPad, music fades out some 30 s after the app leaves the screen or the phone locks, the next song doesn't start until it's unlocked, and the lock screen shows Play for a playing song, or no player (issues #3 to #7). iOS keeps an app running out of sight only while the app's own process plays sound. Lithium's songs played in its web view, whose sound comes from another process, so iOS suspended the app and the page with its queue.

## What Changes
- The iPhone and iPad app plays songs, radio stations and previews itself (AVPlayer). The web UI's player and queue stay as they are, on an audio element whose sound is the app's.
- The page is kept awake while a song plays, so the queue goes on.
- The lock screen, Control Center, headphones and CarPlay's player are filled and answered by the app. Play and Pause act at once, without waiting for the page.
- A call or unplugged headphones pause the song in the app too; after a call it goes on when iOS says so.

## Design
- `lib/nativeAudio.ts` (`playInApp`) gives a real `<audio>` element the app's state and events, so `MediaPlayer`, `nextUp`, `audioPool` and `onePlaying` need no second path. Every event says which song and command it knew of; older ones are dropped.
- Ruled out: activating the audio session in the app's process while the web view plays. Measured in the simulator, iOS suspends the app all the same.
- The page is held awake by a call from the app it answers only once the music is over: WebKit doesn't put a page to sleep while it answers.
- Videos still play in the web view.

## Impact
- `apps/ios` (`NativeAudioPlugin` in `SceneDelegate.swift`, `Info.plist`: media over plain http, as the web view already had), `apps/web/src/lib`, `QueuePlayer.tsx`.
- Other apps are unchanged: Android keeps its web view playing with a foreground service, Apple TV plays natively already. Safari on iPhone keeps the web view's path.
