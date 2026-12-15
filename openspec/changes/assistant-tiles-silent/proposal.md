## Why
- **Titles as text.** Small models (Qwen 3.5 4B, say) often answer in plain text instead of calling `answer`. Their titles then show as a markdown list (`**28 Days Later** (2002) - …`) with no tiles: nothing to press or play.
- **Missing albums.** The `get_title` tool promised "seasons or tracks" but returned the item alone, so the model told an owner with Muse albums that they had none.
- **Speaking.** The app speaks: voice commands that can't act, and assistant answers asked by voice. The owner wants an app that never speaks.

## What Changes
- **Titles from text.** When an answer has no tiles, the server takes the titles its tools found that the reply names, in the order named, and shows them as tiles. A title inside a longer one counts once, as the longer title.
- **Clean reply.** List lines that name a title shown as a tile leave the reply, with the heading over them. Markdown emphasis and headings are stripped.
- **What a title holds.** `get_title` returns what a title holds: an artist's albums, an album's tracks, a show's seasons, a season's episodes. Its credits and children reach the model, each child compacted like other items. Every item keeps its scores, so "the best rated" sorts by rating and a title without scores is said to have no rating, not called the best.
- **Prompt.** The instructions tell the model to read an artist or show with `get_title` before saying it holds nothing, and that titles go in sections, and the reply is one or two sentences of plain text.
- **Silent apps.** No app speaks anymore:
  - voice command replies and assistant answers show on screen only;
  - "Answer aloud on this device" goes;
  - the Android app's text-to-speech goes;
  - the server's `said` line and the request's `spoken` flag go (older apps that send it are ignored).
- **Tile focus ring.** The assistant's tile rows leave room for a focused tile's ring (web and Apple TV).

## Impact
- Server: `api/assistant.rs`.
- Web:
  - `lib/assistant.ts`, `lib/voice.ts`, `CommandPalette.tsx`;
  - the settings: Languages, `DeviceControls`;
  - `AssistantPanel.tsx`, `lib/androidVoice.ts`;
  - `lib/speak.ts` removed.
- Core: `saidAloud` removed.
- Android: `SpeechPlugin` (recognition only).
- Apple TV: `Assistant.tsx` (row spacing), `lib/assistant.ts`.
- Site: the navigation page and the catalog no longer promise spoken replies.
