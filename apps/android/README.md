# android

The Lithium app for Android TV, Google TV and Fire TV (one APK): [Capacitor](https://capacitorjs.com) around the web UI (`apps/web`).

- **TV app.** It appears in the TV launcher (Leanback, with a banner), needs no touchscreen, and allows plain HTTP to servers at home.
- **Same UI.** The web UI detects the Android app, starts in TV mode, asks for the server's address and signs in with a device token. The remote's Back goes back in the UI, and leaves the app from the first screen.
- **Native playback.** `NativePlayerPlugin` (Java) reports what the device decodes (`MediaCodecList`, HDR, screen size), so the server can send HEVC, HDR, Dolby and DTS untouched. Playback runs in a full-screen Media3/ExoPlayer activity that buffers up to a minute ahead, reports progress every 10 s, and returns the position on Back or at the end.

## Build

```sh
pnpm --filter android build      # web build → cap sync → android/app/build/outputs/apk/debug/app-debug.apk
pnpm --filter android open       # Android Studio
```

This needs the Android SDK (`android/local.properties`: `sdk.dir=…`) and JDK 21. Android Studio's bundled JDK works: `JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"`.

**Tested so far:** the debug APK builds. **Not tested yet:** running on an Android TV emulator or device.
