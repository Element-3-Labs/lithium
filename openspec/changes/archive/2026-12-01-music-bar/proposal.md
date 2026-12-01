## Why
On an album, a track's title and its Play button were two separate stops for the focus, and the title opened a page for the song that adds nothing. Music also opened the full-screen player, which hides the album, and it showed "watched" marks and actions that make no sense for songs.

## What Changes
- An album's track rows are one control each: number, title and length; it plays the track, or pauses it when it's the one playing. The album gets a Play button.
- Music plays in a bar along the bottom of every page (not the full-screen player): cover, title, album, previous, play/pause, next, seek bar, volume, close. The album plays on to its end, and it keeps playing while the person moves between pages.
- Songs have no page of their own: a song's address opens its album, and song tiles open their album.
- No "watched" for music: no Mark watched, no watched or unwatched marks on artists, albums and songs, no Unwatched filter in a music library ("Recently played" instead of "Recently watched"). Songs start over and aren't in Continue watching.
- Items carry `length`, the probed length of their newest file, so a track list shows each track's length without asking per track.

## Capabilities
### New Capabilities
None.

### Modified Capabilities
- `web-ui`: music bar, album track rows, no song pages, no "watched" for music.
- `playback-state`: songs aren't in Continue watching.
- `library-browsing`: items carry their file's length.

## Impact
Web: `lib/music.ts` (the queue store), `components/MusicBar.tsx`, `components/MediaPlayer.tsx` (the bar layout for audio), `pages/title/[ref].tsx`, `components/PosterTile.tsx`, `layouts/Default.tsx`, the library page. Server: `api/items.rs` (`length`), `api/playback.rs` (Continue watching). The api-client is regenerated.
