## Why
The equalizer didn't apply on an iPhone or iPad, though its settings said it did. And the car's player had only Shuffle, when CarPlay offers more.

## What Changes
- On an iPhone or iPad the server converts songs through the person's equalizer, as for the Apple TV. iOS stops Web Audio when the screen locks, so the page can't do it.
- The car's player gets Repeat, Favorites, Up Next and the playing artist's albums, on CarPlay and Android Auto. CarPlay also gets the equalizer's presets; Android Auto, whose player can't open a list, a button that turns it on or off.
- The lock screen and CarPlay no longer show the music as paused while it plays: the next song, loaded ahead, waits muted.
- The equalizer's settings fit a phone's width.

## Impact
- Web: `MediaPlayer`, `QueuePlayer`, `lib/equalizer.ts`, `lib/nextUp.ts`, `lib/car.ts`, `lib/onePlaying.ts`, `lib/audioPool.ts`. Core: `equalizer.ts`, `car.ts`. iOS: `SceneDelegate.swift`. Android: `CarPlugin.java`, `MediaSessionPlugin.java`. The server is unchanged: it already took a curve.
- Not covered: songs kept offline on an iPhone or iPad (no server to convert them); the Android TV app's own player.
