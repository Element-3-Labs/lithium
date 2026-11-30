# Proposal

## Why

Each episode takes its still image from TVmaze: one download and one colour-palette extraction per episode, one after another. A TV library spends its time on this. The library status shows "Finding artwork for 7,812 items" while the shows are long done, and thousands of small stills fill the image store. A frame from the episode itself is a better picture, and the season already gives the right colours (FR-10).

## What Changes

- Episodes no longer take images from providers. Matching an episode sets its text only (title, overview, air date), so a TV library finishes matching in seconds.
- An episode's picture is a frame from its own video, about 20% in, made by FFmpeg the first time someone asks for it. It is kept in the server's image cache and resized like other artwork. At most two frames are made at once.
- If no frame can be made (no video, FFmpeg fails), the episode shows its show's backdrop. A file that failed is not retried until it changes.
- A picture the owner keeps next to the episode still wins.
- Episodes use their season's colours, or the show's when the season has none.
- Episode stills downloaded earlier are removed once: cached copies, and copies Lithium wrote next to the media. The owner's files are left alone.
- The library status reads "Matching N items" instead of "Finding artwork for N items".

## Non-goals

- Choosing the frame by hand, or smarter frame picking (scene detection, skipping black frames).
- Frames for movies or "other" videos.
- HDR tone mapping of the frame.

## Capabilities

### New Capabilities
- None.

### Modified Capabilities
- `metadata`: adds the "Episode pictures" requirement.

## Impact

- `metadata/mod.rs` (episode matching drops images), `metadata/storage.rs` (episodes never keep provider artwork).
- `api/items.rs` (episode `poster_url` and colours, the frame in the image route).
- A migration that clears episode provider images.
- `apps/web` library status wording.
