# ios

The Lithium app for iPhone and iPad (iOS 16 or later): [Capacitor](https://capacitorjs.com) 9 around the web UI (`apps/web`), with the phone layout (tabs along the bottom, the full-screen music player). It is not in the App Store: build it onto your own device from Xcode.

- **Same UI.** The web UI detects the iOS app (`platform: 'ios'`, never TV mode), asks for the server's address and signs in with a device token. Settings → Devices names it "iPhone" or "iPad".
- **Servers at home.** `Info.plist` allows plain HTTP to local addresses and `.local` names (`NSAllowsLocalNetworking`) and, in the web view, to a server reached by a public IP (`NSAllowsArbitraryLoadsInWebContent`). iOS asks once for local network access (`NSLocalNetworkUsageDescription`).
- **Background music.** The app plays songs itself (`NativeAudioPlugin` in `SceneDelegate.swift`, AVPlayer), behind the web player's audio element (`lib/nativeAudio.ts`): with `UIBackgroundModes: audio`, iOS keeps an app running locked or out of sight only while its own process plays, and the web view's sound is another process's. While a song plays the plugin also keeps the page awake, for the queue, and fills the lock screen and Control Center. Videos play in the web view. `apps/web/tests/e2e/iphone-background.mjs` checks it in the simulator, from iOS's log.
- **Video.** The web player: full screen, Picture in Picture and AirPlay come from WebKit (Capacitor's web view plays inline and allows AirPlay; Picture in Picture is on by default).
- App id `computer.lithium.app` (the Apple TV app is `computer.lithium.client`, a different app). Icon: the logo on the ground colour; the launch screen is the ground colour.

## Build

This needs Xcode 27 (Capacitor 9's requirement; Xcode 26.5 still builds it for now) with the iOS platform (Xcode → Settings → Components, or `xcodebuild -downloadPlatform iOS`). Capacitor builds from source, from `node_modules`: run `pnpm install` and `cap sync ios` (the build script does) before Xcode resolves packages. The app keeps UIKit's lifecycle (`AppDelegate`, `SceneDelegate`) rather than Capacitor 9's SwiftUI template, for CarPlay's window (`openspec/changes/capacitor-9/design.md`).

```sh
pnpm --filter ios sync     # web build → cap sync ios
pnpm --filter ios build    # sync, then an unsigned build for the iOS simulator (apps/ios/build)
pnpm --filter ios open     # Xcode
```

## Run on an iPhone or iPad

1. `pnpm --filter ios sync`, then `pnpm --filter ios open`.
2. In Xcode, select the **App** target → **Signing & Capabilities**: tick **Automatically manage signing** and pick your **Team** (a free Apple account works; it needs a unique bundle id, so change `computer.lithium.app` to your own if Xcode says it is taken).
3. On the device: **Settings → Privacy & Security → Developer Mode** on (it restarts), and trust this Mac when you plug it in.
4. CarPlay's entitlement is granted to Lithium's team only: with your own team, remove **CarPlay** from **Signing & Capabilities** (or empty `CODE_SIGN_ENTITLEMENTS`), or signing fails. Everything else works.
5. Pick the device next to the scheme and press **Run**. The first time, trust the developer on the device: **Settings → General → VPN & Device Management**.
6. In the app, connect to your server by its address on your network, e.g. `http://192.168.1.20:8730`, and allow local network access when asked.

## CarPlay

Lithium is a CarPlay audio app: tabs for Recently played, Playlists, Artists (then their albums) and Radios, then Now Playing with Shuffle, Favorites, the equalizer's presets, Repeat, Up Next, and the playing artist's albums (their name). The lists come from the web app (`apps/web/src/lib/car.ts`) through `CarPlugin`; `CarPlaySceneDelegate` shows them (both in `SceneDelegate.swift`). Now Playing and the car's buttons come from `NativeAudioPlugin`, like the lock screen.

- **One page, two windows.** iOS suspends a web view out of sight and won't start its music, so `PageWindow` moves the app's page to a window nobody sees while CarPlay is on and the phone is locked, on another app, or never opened Lithium. Opening Lithium on the phone takes it back.
- **The entitlement.** CarPlay needs `com.apple.developer.carplay-audio`, which Apple grants per team: granted to ours on 2026-12-20. `App/CarPlay.entitlements` signs every build (`CODE_SIGN_ENTITLEMENTS`); automatic signing with the App Store Connect key (`-allowProvisioningUpdates`) puts it in the provisioning profile.
- **Try it in the simulator.** Build with `CODE_SIGN_IDENTITY=-` (an unsigned build has no entitlement, so no icon on the car's screen), install it, then Simulator → I/O → External Displays → CarPlay. `xcrun simctl io <udid> screenshot --display=CarPlay car.png` captures the car's screen. For another screen size: `defaults write com.apple.iphonesimulator CarPlayExtraOptions -bool YES`, then pick CarPlay again.
- **Tried on 2026-12-16** in the iOS 26.5 and 17.5 simulators: opened from the car with the app closed, with the phone on another app, and back on the phone; lists, covers, an album and a playlist, next, pause, Shuffle, songs following each other. In 17.5 only: Repeat, Favorites, a preset picked mid-song, a song picked from Up Next, the artist's albums. Now Playing showed no cover there: iOS's own media process refuses the picture WebKit gives it ("Failed to determine dimensions"). Not tried: a real iPhone or car.

### Requesting the entitlement

At <https://developer.apple.com/contact/carplay/>, signed in with the team's Apple account:

- **App type:** Audio
- **App name:** Lithium
- **Bundle ID:** `computer.lithium.app`
- **Description:**
  > Lithium is a self-hosted media server and player. People run the server at home, on their own computer or NAS, with their own music library, and the Lithium app plays it. In CarPlay, Lithium shows the person's own music: recently played albums, their playlists, their artists and albums, and their radios (endless music built from their library, and internet radio stations they added). Picking one plays it, with the standard Now Playing screen and controls. Lithium plays only audio in CarPlay and never shows video or text to read while driving.

## App Review

[store/review-notes.md](store/review-notes.md): the notes and the demo server for the reviewer, and the privacy answers. `PrivacyInfo.xcprivacy` declares the same ones: change both together.

## Tested

On 2026-12-27, on Capacitor 9 (version 0.9.11, built on a Mac with Xcode 26.5; CI builds with Xcode 27), in the iOS 26.5 simulator:

- The e2e scripts `iphone-background`, `iphone-music` and `iphone-membrane` pass.
- A shared link (`https://lithium.stream/open#…`) opens its page, with the app open and with it closed. `lithium://` links don't open the iPhone app: it has never registered that scheme.
- CarPlay: Lithium opened from the car, the artists with their covers, an album played, Next, Pause and Play, also with the phone on another app. Now Playing showed the right song. While the Mac was overloaded, the car's screen stayed at 0:00 with a Play button for several seconds, though iOS's log had the song playing; it kept up once the load dropped.

On CI, built with Xcode 27, `iphone-background` used to fail on some runs. GitHub's Macs have 7 GB of memory, and a new simulator fills it with widgets, wallpapers, Siri, Health…; the script waited 5 minutes for that to settle, which made it worse, and the app's page then took minutes to load. It now starts at once, on a plain iPhone. Starting the simulator without those services works on iOS 26.5, but on iOS 27.2 it stopped answering. One failure was the app's: the web view's database of offline copies sometimes never opens, and Play waited for it for ever ("nothing plays", Track 1 at 0:00). A song now waits 2 s for it at most (`lib/offline/player.ts`).

Not checked: a real iPhone, a real car.

On 2026-12-10: `cap add ios` and `cap sync ios` succeed, and the e2e script `apps/web/tests/e2e/phone-apps.mjs` passes (the web UI with a fake iOS shell in Chrome's phone emulation: tab bar, no TV mode, signing in, "iPhone" in Settings → Devices).

**Not tested yet:** an Xcode build. This Mac's Xcode 26.5 lacks the iOS 26.5 platform ("iOS 26.5 is not installed"), so `xcodebuild -sdk iphonesimulator` finds no destination; CI (`lithium-tv-apps.yml`, job `ios`, on macOS 26) builds it. Not run in the simulator or on a device: signing in over the network, music with the phone locked and its lock-screen controls, AirPlay and Picture in Picture (task 4.3 of `openspec/changes/phone-apps`).
