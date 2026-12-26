# android

The Lithium app for Android TV, Google TV, Fire TV, and Android phones and tablets (one APK): [Capacitor](https://capacitorjs.com) 9 around the web UI (`apps/web`). It runs on Android 8.0 (API 26) and newer, and Fire OS 7 and newer.

- **TV app.** It appears in the TV launcher (Leanback, with a banner), needs no touchscreen, and allows plain HTTP to servers at home.
- **Phones and tablets.** `MainActivity` tells the web UI what it runs on (`window.lithiumShell = { platform: 'android', tv, form }`, before any page script): a TV (its UI mode is television, or it has the leanback feature) starts in TV mode; a phone or tablet (smallest width 600 dp or more) gets the touch layout with tabs along the bottom, and rotates.
- **Same UI.** The web UI detects the Android app, starts in TV mode on a TV, asks for the server's address and signs in with a device token. The remote's Back goes back to the page visited before and never leaves Home; holding it (0.8 s) quits the app. On a phone, Back on Home puts the app in the background.
- **Background music.** On a phone or tablet, music plays in the web view; `MediaSessionPlugin` mirrors what plays (from `lib/mediaSession.ts`) to a media session with a `MediaStyle` notification and lock-screen controls (artwork, title, artist, play/pause, previous, next, seek), and runs a `mediaPlayback` foreground service so music goes on with the screen off. The buttons act through the same handlers as the browser's media keys. Android 13+ asks for notifications the first time music plays; refused, music still plays. On a TV, music plays in ExoPlayer as before.
- **Local network (Android 17+).** Android asks before an app reaches devices at home. Lithium asks the first time it needs to: when it looks for servers on the network, or reaches a server at a home address (`10.x`, `192.168.x`, `.local`…). Its own explanation comes first, then Android's dialog. Refused, local servers and Nearby say why and offer to ask again, or to open Android's settings once Android no longer asks (`LocalNetworkPlugin`, `apps/web/src/lib/localNetwork.ts`). Servers on the internet never need it. Nearby devices (`NearbyPlugin`) announce and look only once it is allowed. Below Android 17 nothing asks.
- **Native playback.** `NativePlayerPlugin` (Java) reports what the device decodes (`MediaCodecList`, HDR, screen size), so the server can send HEVC, HDR, Dolby and DTS untouched. Playback runs in a full-screen Media3/ExoPlayer activity that buffers up to a minute ahead, reports progress every 10 s, and returns the position on Back or at the end.

## Build

```sh
pnpm --filter android build      # web build → cap sync → android/app/build/outputs/apk/debug/app-debug.apk
pnpm --filter android open       # Android Studio
```

This needs the Android SDK with the Android 17 platform (API 37; `android/local.properties`: `sdk.dir=…`) and JDK 21. Release builds run R8: a class loaded by name goes in `app/proguard-rules.pro`. Android Studio's bundled JDK works: `JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"`.

## Run on a phone

Turn on **Developer options** and **USB debugging** on the phone, plug it in, then:

```sh
pnpm --filter android build
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

Or press **Run** in Android Studio with the phone selected. The app asks for the server's address: use the Mac's or the NAS's address on your network (`http://192.168.1.20:8730`; from the emulator, `10.0.2.2` is the Mac).

## Android Auto

On a phone, Lithium is an Android Auto media app: Recently played, Playlists, Artists (then their albums) and Radios. `CarBrowserService` gives the car the lists, which the web app answers (`apps/web/src/lib/car.ts`) through `CarPlugin`; a pick plays through the shared media session (`MediaSessionPlugin`), whose controls the car shows. Only the car hosts (Android Auto, Android Automotive and the Desktop Head Unit) may browse. After the phone restarts, the car asks to open Lithium on the phone once. Try it with the Desktop Head Unit (SDK Manager → Android Auto Desktop Head Unit, then Android Auto's developer settings → Start head unit server).

## Tested

On 2026-12-10, with the debug APK and a local server (the e2e fixture), driving the web view through its DevTools:

- **Phone emulator** (Medium Phone, API 36): `window.lithiumShell` is `{ platform: 'android', tv: false, form: 'phone' }`; the welcome screen is not in TV mode; connecting by address and signing in lands on Home with the tab bar; Settings → Devices names it "Android phone". An album plays in the web view; the media session shows the song, and the notification (channel "playback", `MediaStyle`) is posted by the `mediaPlayback` foreground service. With the screen off for 45 s the album played through all four tracks, the session following each. Media buttons sent to the session (`cmd media_session dispatch pause|play|next|previous`, the path the notification's and lock screen's buttons take on Android 13+) paused, resumed and skipped the web player, screen off. A film opens in the ExoPlayer activity, in landscape, with its touch controls.
- **Android TV emulator** (API 34): `window.lithiumShell` is `{ platform: 'android', tv: true, form: 'tv' }` and the app starts in TV mode.

On 2026-12-26, after the move to Capacitor 9 (Gradle 9.8.2, AGP 9.4.1, target API 37), with the same setup and `tests/e2e/android.mjs`:

- **Phone emulator, Android 17** (API 37): first launch asks nothing and nothing is announced (`dumpsys servicediscovery`); "Find servers on this network" shows the explanation, then Android's dialog ("Allow Lithium to find, connect to, and determine the relative position of nearby devices?"). Refused: the refused text, and connecting to `10.0.2.2` says "Lithium isn't allowed to use this network." Allowed: `_lithium-app._tcp` is announced and both types browsed at once, and connecting and signing in reach Home. Revoked: Home says "Lithium isn't allowed to reach … on this network"; allowed in Android's settings while the app ran, the notice went on return. Refused twice: the state is `blocked`, and "Open Android settings" opens Lithium's page there. The release build (R8 on) loads every plugin.
- **Android TV emulator** (API 34) and **phone emulator** (API 36): `android.mjs` passes, the local network is `granted` with no dialog, and Nearby announces at launch as before. On the phone, the status bar's icons stay light over the dark UI (edge-to-edge).

**Not tested yet:** a real phone or tablet; a tablet's layout (`form: 'tablet'`); the notification's own buttons on Android 12 and older (drawn from `PendingIntent`s, not the session); the notification permission prompt's refusal; Chromecast from a phone (needs a Cast device on the network); a Fire TV; the local network permission on a real Android 17 TV (a TV without the dialog reports `blocked`, and the button opens settings).
