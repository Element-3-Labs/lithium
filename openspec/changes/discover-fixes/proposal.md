# Proposal

## Why

After Discover's second round, people found six problems: round pictures (cast, avatars) left blank when a photo can't load, a request dialog whose button still read "Add", trailers that open YouTube's player (blocked outright by the desktop app's content policy), music pages that say "This isn't available" when MusicBrainz is only busy, album previews that rarely play because iTunes matching took the wrong album, and the mouse's back and forward buttons doing nothing in the desktop app on macOS.

## What Changes

- Round pictures (cast, crew, people pages, user avatars) always fall back to the person's initial when their photo can't load; an artist that isn't here shows their newest album's cover.
- The request dialog's button reads "Send my request".
- Trailers play in the app's own player: YouTube's IFrame Player API without YouTube's controls, driven by the app's controls (play, seek, volume, full screen, close, keyboard), with "Watch on YouTube" when it can't play. The desktop app's content policy allows YouTube's player.
- MusicBrainz calls back off longer when it's busy (2, 4, 8, 16 s); a page whose details can't be reached says so, with "Try again", instead of "This isn't available". Malformed ids are not found without asking.
- An album's tracks come from its iTunes album (with their previews) when iTunes sells it, matched by title and artist in any script; MusicBrainz's track list is the fallback, without previews. A wrong album is no longer used.
- The desktop app catches the mouse's back and forward buttons natively on macOS, and follows ⌘[ / ⌘] (macOS) and Alt+← / Alt+→ (Windows, Linux).

## Capabilities

### New Capabilities

### Modified Capabilities
- `discover`: not-here view (artist picture, unreachable state, request button), trailers and previews, back navigation.
- `web-ui`: round pictures fall back to the initial.

## Impact

- `apps/web`: `lib/image.tsx`, `components/{CastRow,UserAvatar,NotHere,RequestDialog,TrailerPlayer,player/Controls}.tsx`, `pages/people/[server]/[id].tsx`, `lib/discover/{itunes,musicbrainz}.ts`, `main.tsx`, tests.
- `apps/desktop`: `src-tauri/src/main.rs` (AppKit event monitor), `Cargo.toml` (`objc2-app-kit`, `block2`, macOS only), `tauri.conf.json` (CSP).
