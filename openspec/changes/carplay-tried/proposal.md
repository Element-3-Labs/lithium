## Why
CarPlay was written (`car-audio`) but never run. In the simulator the app quit as soon as the car opened it: its CarPlay screen got the phone's scene delegate.

## What Changes
- CarPlay opens, also when Lithium isn't open on the iPhone or the phone is locked: the app's page moves to a window of the car's, since iOS suspends a page out of sight and won't start its music.
- The four lists are tabs. Covers load from servers that ask for a sign-in (the token goes to that server only). A failure says why, with "Try again"; a pick that can't play says so.
- Now Playing opens once the sound starts, follows every song (iOS took songs sharing a cover for one), and has a Shuffle button. Android Auto has Shuffle too.

## Impact
- iOS: `AppDelegate.swift`, `SceneDelegate.swift`. Android: `CarPlugin.java`, `MediaSessionPlugin.java`, two icons. Web: `lib/car.ts`, `lib/mediaSession.ts`.
- Other apps have no car: unchanged.
- Not covered: an equalizer button (the equalizer doesn't apply on iPhone and iPad); Android Auto still needs the app to have been opened.
