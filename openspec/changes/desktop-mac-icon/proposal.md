## Why
On macOS 26, the Lithium and Lithium Server apps show their icon shrunk inside a light grey plate: macOS 26 does that to every icon not made in its own format (Icon Composer). The desktop app's mark also sits small in its tile.

## What Changes
- Both Mac apps ship an Icon Composer icon (`icons/Icon.icon`): a full dark grey (`#141518`) tile. Tauri compiles it into `Assets.car` with Xcode 26's `actool`; macOS 26 then shows it full size, with no plate.
- The desktop app's mark is larger (86% of the icon's height in the new icon; the same proportion in the old `.icns`).
- The old `.icns`, for macOS before 26, is redrawn the same way (desktop); the server keeps its current `.icns`.
- The dev app bundle (`dev-bundle.sh`) compiles `Icon.icon` too when Xcode 26 is installed.
- The release workflow selects Xcode 26 on its macOS runners; without it, it warns and the apps ship only the old icon.

## Impact
- `apps/desktop/src-tauri/icons/` (`Icon.icon`, `icon.icns`), `apps/server-app/src-tauri/icons/Icon.icon`, both `tauri.conf.json`, `dev-bundle.sh`, `.github/workflows/lithium-release.yml`.
