## Decisions
- **The library page is the reference look.** The blocks are lifted out of `pages/title/[ref].tsx` as they were, and NotHere feeds them from `Detail`.
  - **Library show page:** it keeps its season tiles (library behaviour unchanged).
  - **`SeasonList`:** used for a library season's episodes and for Discover's seasons, adding pills when there are several.
- **Previews are ordinary queue entries.** A preview gets a stand-in item:
  - a negative id hashed from its URL, so the same preview is recognised;
  - `kind: 'track'`, its length, no server;
  - plus `preview: { url, ref }`.

  So the panel, the menus, persistence and "is this the current row?" all work unchanged. (`shortcut:` comment: a real preview type would replace the stand-in.)
- **`PreviewBar`** plays the preview with a plain `<audio>` in the music bar's layout, and sets the queue's play/pause handle on every render, as MediaPlayer does (the queue clears it when the entry changes).
- **Cover sizes:** `entryImage` uses provider covers as they are, and sizes only server artwork.
