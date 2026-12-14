## Why
A title's header row had grown crowded (Play, From the start, Play on…, Watch trailer), the copies on linked servers were hidden in "⋯", and a title on several servers stopped Play with a "Play from" picker. People want one Play that just plays, and the other ways to play gathered in one place.

## What Changes
- Play is a split button: a press plays at once (the person's own copy first, then the most pixels, then HDR, never an unreachable copy); its ▾, a long press, holding OK or Enter, a right-click or the Menu key open the other ways to play.
- That menu: From the start; on a show or season, From the first episode and A random episode; one row per copy (on the person's other servers or a linked one) when there is a choice or a copy is a linked server's, the default marked and an unreachable one disabled; Play with… (audio, subtitles, quality chosen before it starts); Play from the server instead of this device's kept copy; Play on…; Watch trailer.
- "From the start", the "Play on…" button and "Watch trailer" leave the header row; the "Play from" picker and the "⋯" copy rows go.

## Impact
- Core: `bestCopy` in `titles.ts`.
- Web: `lib/playMenu.ts`, `PlayMenuButton` (ItemMenu), `PlayWithDialog`, MediaPlayer's `initial` prop, the title page; `SourcePicker` removed (`StreamButton` keeps its version line).
- Apple TV unchanged (a later change).
