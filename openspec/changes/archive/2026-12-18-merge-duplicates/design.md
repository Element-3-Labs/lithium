## Context

A scan finds each file's chain of items (show › season › episode, artist › album › track) by `match_key`, unique per parent. Shows were keyed by the text before the episode marker, artists by the normalized tag. A known file is never re-imported, so changing the key rules alone would leave existing duplicates, and every new file would land under the new key next to the old row.

## Goals / Non-Goals

**Goals:** one row per show and per artist for new scans; existing duplicates merged with everything attached; no wrong merge on real libraries (checked on a copy of a real server's database: 24 shows and 42 artists merged, each checked by hand).

**Non-Goals:** splitting a show whose files a scan would now place under two shows (it stays whole, under the show its first file gives); fixing wrong artist matches already made (they stay apart, for "Fix match"); merging movies.

## Decisions

- **Show from its folder when in a season folder.** The folder layout is what people organize by; scene names vary (years, languages, groups). Outside a season folder the file name still decides, unless it names the folder it's in, so a folder holding several shows keeps them apart.
- **Artist key** = normalized, accents folded, leading "The" dropped, cut at "feat./ft./featuring". "&", "," and "x" are not cut: "Simon & Garfunkel" and "Earth, Wind & Fire" are artists. Guests after those are handled by the MusicBrainz merge instead.
- **Merging by MusicBrainz id only when the tag names the artist** (first, or same words in another order): MusicBrainz search hits on single words, so an id alone would fold "Pink" into Pink Floyd.
- **Regroup at the end of every scan**, in the scan's transaction. It reads only the database (one file path per show, the artist keys), so it costs little and also catches artists matched since the last scan. Right after an artist is matched, the MusicBrainz merge also runs for its library.
- **Merge = move, not copy**: children are re-parented (or merged recursively into the same season/album/episode), files and every table pointing at the item follow it (`UPDATE OR IGNORE`, so the kept row's own entry wins on a clash); watch state is combined; the merged row is then deleted.
- **Kept row**: matched first, then most files, then oldest. Its key becomes the new one in two steps (a temporary unique key first) so keys moving between rows never clash.
- **Automatic artist matching** keeps only MusicBrainz results whose name, sort name or an alias the tag names (`tagged_artist`). Manual matching is unchanged.

## Risks / Trade-offs

- Two different shows inside one show folder with season folders (e.g. "Monster" anthology seasons in one folder) become one show: that is how the folder says it. → "Fix match" or separate folders.
- An artist correctly matched by MusicBrainz only through a name unrelated to the tag is now left unmatched. → MusicBrainz aliases and sort names count, and matching by hand offers every result.
