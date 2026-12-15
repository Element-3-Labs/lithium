## Why
Music in the car is a main use of a music server's phone app. Plexamp has CarPlay and Android Auto; Lithium's phone apps had only the lock screen.

## What Changes
- The iPhone app is a CarPlay audio app and the Android phone app an Android Auto media app. The car's screen lists Recently played (albums played lately), Playlists (Later left out), Artists (each opening its albums) and Radios (Made for you, the library's radios and stations); a pick plays through the app's queue, and the car shows Now Playing with its controls (the media session the lock screen already uses).
- The lists come from the web app (`lib/car.ts`, with `@lithium/core` `car.ts`), from the active server, through a small `Car` plugin on each side: `CarPlugin` and `CarBrowserService` (Android), `CarPlugin` and `CarPlaySceneDelegate` (iOS). Only the car hosts may browse on Android.
- CarPlay needs Apple's `com.apple.developer.carplay-audio` entitlement: until it is granted, it is used for simulator builds only, and `apps/ios/README.md` holds the request text.
- Other apps (desktop, TVs, Apple TV) have no car: unchanged.

## Impact
- Web: `lib/car.ts`, `main.tsx`, the `Shell` type. Core: `car.ts`.
- Android: `CarPlugin.java`, `CarBrowserService.java`, `MediaSessionPlugin.java` (one shared session, play from an id), the manifest and `automotive_app_desc.xml`.
- iOS: `SceneDelegate.swift`, `Info.plist` (the CarPlay scene), `CarPlay.entitlements`, the project's simulator entitlements.
- Not covered: the lists need the app to have started once since the phone did (the page answers them); artwork shows on CarPlay only from servers that serve images without signing in, and not on Android Auto (it needs a content provider).
