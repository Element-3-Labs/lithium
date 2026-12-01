## 1. Pictures
- [x] 1.1 `ServerImg` renders nothing once its image fails; cast row, people page and user avatars keep the initial under the photo
- [x] 1.2 Not-here cast falls back to the initial on error; an artist's picture is their newest album's cover

## 2. Requests
- [x] 2.1 The request dialog's button reads "Send my request"; e2e tests follow

## 3. Trailers
- [x] 3.1 `TrailerPlayer`: YouTube IFrame Player API without YouTube's controls, driven by the player's `Controls` (Info and Settings made optional), keys, "Watch on YouTube" on error
- [x] 3.2 Desktop CSP allows `https://www.youtube.com` scripts and YouTube frames

## 4. Music details
- [x] 4.1 MusicBrainz backs off 2, 4, 8, 16 s on `503` and holds back other calls; malformed ids are not found without asking
- [x] 4.2 "Can't be reached" view with "Try again"
- [x] 4.3 Tracks from the matched iTunes album with previews; MusicBrainz tracks as fallback; matching by title and artist in any script, never another album
- [x] 4.4 Unit tests: matching, parsing songs, back-off, malformed ids

## 5. Back and forward
- [x] 5.1 macOS: AppKit local monitor for other-mouse-up buttons 3 and 4 runs `history.back()` / `history.forward()` in the focused window
- [x] 5.2 ⌘[ ⌘] (macOS) and Alt+← Alt+→ (Windows, Linux) outside fields; the page's mouse handler only on Linux

## 6. Checks
- [x] 6.1 `pnpm typecheck && pnpm test`, desktop `cargo fmt --check && cargo clippy -- -D warnings`, web build, e2e discover and requests in Chrome and WebKit
