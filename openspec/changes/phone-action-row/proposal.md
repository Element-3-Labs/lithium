## Why
On a phone, a playlist's buttons wrapped unevenly, a title's stacked one per line, and the "Offline" pill left a playlist's song titles no room at all.

## What Changes
- Playlists, titles and titles not here yet share one button row: on phones 3 buttons at most, filling the width, the "⋯" at the right of the last one's line.
- In lists on phones, the Offline, Stream and Watched marks are icons; a playlist's row has them and the length under the title.
- This replaces the `phone-title-actions` change (removed): its "each on its own line", and its "More" text.

## Impact
- `components/title/ActionRow.tsx`, `TitleHeader`, `NotHere`, `TileBadge`, `TrackList`, the playlist page. Apple TV isn't touched (phones only).
