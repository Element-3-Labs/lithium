## 1. Blocks
- [x] 1.1 `TitleHeader` + `Facts`, `TrackList`, `AlbumGrid`, `SeasonList` under `components/title/`
- [x] 1.2 `CastRow` takes Discover's cast too
- [x] 1.3 The library title page rebuilt from them (behaviour unchanged)

## 2. Not-here view
- [x] 2.1 NotHere rebuilt from the blocks: Request to add, Play previews, Play trailer, one "More actions"
- [x] 2.2 An artist's albums as Discover tiles with badges and menus
- [x] 2.3 Its own tracks, seasons, album rows and cast markup removed

## 3. Previews in the queue
- [x] 3.1 `previewEntry`, `entryImage`; `PreviewBar` in the bar; "Preview" tag in the bar, the panel and the rows; Go to album
- [x] 3.2 Unit tests: a mixed queue, a preview ending, the same preview recognised, covers, restoring

## 4. Checks
- [x] 4.1 e2e: a Discover album's rows match a library album's, and a preview plays in the bar and pauses from its row
