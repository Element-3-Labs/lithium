## Why
On Apple TV, finding a title means scrolling the shelves. People want to say what they're looking for. tvOS keeps the Siri button and the remote's microphone to itself. But holding Siri while a text field is focused dictates into that field.

## What Changes
- A **Search** screen in the Apple TV app. Its field opens focused, so holding Siri dictates into it. Results come in rows of posters (Movies & shows, Episodes, Albums & tracks), and the remote picks one.
- **Holding Play/Pause** anywhere outside the player opens Search. Home has a "Search (hold ⏯)" button.
- The item page names music children: an artist lists **Albums** as posters, an album lists **Tracks**.

## Capabilities
### Modified Capabilities
- `tv-apps`: Apple TV search, by voice or by typing.

## Impact
`apps/appletv` only: the new `src/app/search.tsx` and `src/lib/search.ts`, plus `_layout.tsx`, `index.tsx` and `item/[id].tsx`. It uses the existing `/api/v1/search/everything`. No server change.
