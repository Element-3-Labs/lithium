# Proposal

## Why

Images cost more data than they need. No client looks at the screen's density, so small slots ask for images far bigger than they draw (a 48 px player cover gets 160 px, a 20 px icon four 320 px covers). Avatars and Media Session artwork are sent at full size (album covers up to 2 MB), while grid tiles and backdrops come out blurry on Retina screens. Everything is JPEG at quality 85.

## What Changes

- **Sized for the screen:** every client asks for the drawn size × the screen's density, capped at 2x. Fixed slots pass their size; tiles and backdrops measure their box.
- **Smaller buckets:** resized widths gain 48 and 96 px.
- **WebP:** a resized image is sent as WebP (made with FFmpeg) to clients whose `Accept` includes `image/webp`, JPEG to the others. Responses vary on `Accept`.
- **Avatars and person photos** are resized and negotiated like item artwork (`?width=`).
- **Media Session** gets 96, 256 and 512 px artwork, labelled with their real sizes.
- **Provider images** (TMDB) pick the provider size nearest the drawn size × density.
- **Apple TV** uses the screen's pixel ratio (capped at 2) instead of a fixed ×2.

## Non-goals

- AVIF, and density above 2x.
- Changing stored artwork (still JPEG, see `artwork-storage`).
