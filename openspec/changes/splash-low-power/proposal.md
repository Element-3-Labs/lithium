## Why
On an iPhone in Low Power Mode the splash shows the logo, goes blank, shows the logo again for 1 s and fades: iOS refuses to play the video by itself, and removes the launch screen before the page has drawn.

## What Changes
- Where the system refuses to play the video, the same animation plays as an animated image (`splash.webp`).
- The iPhone app keeps its launch screen over the page until the page has drawn the first frame.

## Impact
- `apps/web/public/splash.js`, `splash.webp`, `apps/web/index.html` (every web-based app); `apps/ios/ios/App/App/SceneDelegate.swift`.
