## Why
Until a poster or backdrop has loaded, its place is an empty box. On a slow connection, a friend's server or a first visit, a page of titles is a grid of grey squares that pop in one by one.

## What Changes
- The server makes a [ThumbHash](https://evanw.github.io/thumbhash/) (about 25 bytes: a blurred picture, its colours and proportions) of each title's poster and backdrop: in the background with the other pictures, or the first time a picture is served when the server doesn't keep it (a video's frame, a library that stores no artwork). Existing libraries get theirs after the update.
- The hash travels in the picture's own URL (`…/images/poster?v=…&h=…`), so every list, page, player and queue has it with no other request.
- Every app draws it in the picture's place until the picture has loaded.

## Non-goals
- Pictures without a hash keep their empty box: a provider's (Discover, search results not in a library), people's photos and avatars, the drawn covers of music without artwork, and the radio mosaics, which are built from album ids alone.
- No setting: there is nothing to choose.

## Impact
- Server: migration (two columns, triggers), `library/pictures.rs`, `api/items.rs`; crate `thumbhash`.
- `packages/core` (reads the hash from the URL), `apps/web` (`lib/image.tsx`, `FocusBackdrop.tsx`; npm `thumbhash`) and every app built on it, `apps/appletv` (`AuthImage.tsx`, drawn by expo-image).
- Website: the catalog and the library page. e2e: `thumbhash.mjs`.
