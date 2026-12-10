# ios

The Lithium app for iPhone and iPad: [Capacitor](https://capacitorjs.com) around the web UI (`apps/web`), with the phone layout (tabs along the bottom, the full-screen music player). It is not in the App Store: build it onto your own device from Xcode.

- **Same UI.** The web UI detects the iOS app (`platform: 'ios'`, never TV mode), asks for the server's address and signs in with a device token. Settings → Devices names it "iPhone" or "iPad".
- **Servers at home.** `Info.plist` allows plain HTTP to local addresses and `.local` names (`NSAllowsLocalNetworking`) and, in the web view, to a server reached by a public IP (`NSAllowsArbitraryLoadsInWebContent`). iOS asks once for local network access (`NSLocalNetworkUsageDescription`).
- **Background music.** `UIBackgroundModes: audio`, and `AppDelegate` sets the audio session to `.playback`, so music goes on with the phone locked (and with the silent switch on). WebKit shows `navigator.mediaSession` (from `lib/mediaSession.ts`) on the lock screen and in Control Center: no native code.
- **Video.** The web player: full screen, Picture in Picture and AirPlay come from WebKit (Capacitor's web view plays inline and allows AirPlay; Picture in Picture is on by default).
- App id `computer.lithium.app` (the Apple TV app is `computer.lithium.client`, a different app). Icon: the logo on the ground colour; the launch screen is the ground colour.

## Build

This needs Xcode 26 with the iOS platform (Xcode → Settings → Components, or `xcodebuild -downloadPlatform iOS`).

```sh
pnpm --filter ios sync     # web build → cap sync ios
pnpm --filter ios build    # sync, then an unsigned build for the iOS simulator (apps/ios/build)
pnpm --filter ios open     # Xcode
```

## Run on an iPhone or iPad

1. `pnpm --filter ios sync`, then `pnpm --filter ios open`.
2. In Xcode, select the **App** target → **Signing & Capabilities**: tick **Automatically manage signing** and pick your **Team** (a free Apple account works; it needs a unique bundle id, so change `computer.lithium.app` to your own if Xcode says it is taken).
3. On the device: **Settings → Privacy & Security → Developer Mode** on (it restarts), and trust this Mac when you plug it in.
4. Pick the device next to the scheme and press **Run**. The first time, trust the developer on the device: **Settings → General → VPN & Device Management**.
5. In the app, connect to your server by its address on your network, e.g. `http://192.168.1.20:8730`, and allow local network access when asked.

## Tested

On 2026-12-10: `cap add ios` and `cap sync ios` succeed, and the e2e script `apps/web/tests/e2e/phone-apps.mjs` passes (the web UI with a fake iOS shell in Chrome's phone emulation: tab bar, no TV mode, signing in, "iPhone" in Settings → Devices).

**Not tested yet:** an Xcode build. This Mac's Xcode 26.5 lacks the iOS 26.5 platform ("iOS 26.5 is not installed"), so `xcodebuild -sdk iphonesimulator` finds no destination; CI (`lithium-tv-apps.yml`, job `ios`, on macOS 26) builds it. Not run in the simulator or on a device: signing in over the network, music with the phone locked and its lock-screen controls, AirPlay and Picture in Picture (task 4.3 of `openspec/changes/phone-apps`). If the lock screen shows no controls on a device, a small native Now Playing plugin is the fallback (the change's design, decision 5).
