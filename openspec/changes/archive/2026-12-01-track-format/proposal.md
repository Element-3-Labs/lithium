## Why
A music track list shows each song's length but not its quality, so a lossless album can't be told from a lossy one.

## What Changes
- Item responses carry `audio_codec` (the newest file's first audio stream codec) and `bitrate` (its overall bitrate, bits per second), as probed, beside `length`.
- Album track rows show the format and bitrate before the length, e.g. "FLAC · 1,411 kbps", hidden below the `sm` width; whatever is unknown is left out. Discover preview rows are unchanged.

## Capabilities
### Modified Capabilities
- `library-browsing`: file details in item responses.
- `web-ui`: album track rows show format and bitrate.

## Impact
`crates/lithium-server/src/api/items.rs` (two columns read from the stored probe, no migration), the generated api-client, `components/title/TrackList.tsx`, `pages/title/[ref].tsx`.
