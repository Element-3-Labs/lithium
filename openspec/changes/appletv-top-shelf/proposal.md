# Proposal

## Why
On the Apple TV's Home Screen, the app in the top row shows a Top Shelf when it's highlighted. Lithium shows only its static banner there, so nothing tells the person what's new on their servers until they open the app.

## What Changes
- A Top Shelf extension for the Apple TV app: when Lithium is highlighted, the Home Screen shows "Recently added", the newest movies and shows of the servers in use, as posters.
- Video only: music never appears there.
- Selecting a poster opens its title page in the app; Play plays it.
- The app saves the list and its posters in a folder it shares with the extension (an app group): at launch, when the servers in use change, and when it goes to the background. Signed out of every server, the shelf is emptied and tvOS shows the static banner again.
- The extension makes no network calls and holds no token.

## Impact
- `apps/appletv`: a config plugin adds the extension target at prebuild (`plugins/withTopShelf.js`, `targets/top-shelf`), a local module saves the shelf (`modules/top-shelf`), `lib/topShelf.ts` picks the titles.
- The app ID and a new extension ID (`computer.lithium.client.topshelf`) need the app group `group.computer.lithium.client`; Xcode's automatic signing registers it.
- Website: the apps page and the features catalog.
- Other TVs: Android TV and Google TV have home-screen channels, Tizen and webOS their own previews; not part of this change.
