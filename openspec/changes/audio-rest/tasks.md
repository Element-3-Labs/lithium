# Tasks

- [x] 1.1 The music's context sleeps while nothing plays (`equalizer.ts`). Verify: `pnpm --filter web exec vitest run src/lib/equalizer.test.ts`
- [x] 1.2 The navigation tick's too (`navSound.ts`). Verify: `pnpm --filter web exec vitest run src/lib/navSound.test.ts`
- [x] 2.1 e2e: `now-playing-membrane.mjs` (every context sleeps once paused, Play wakes the song's); `equalizer.mjs`, `instant-music.mjs` and `wake-pause.mjs` still pass
- [x] 2.2 On a Mac: the page's process frozen while paused in a WebKit view, the sound measured at the output after Play, before and after the change
- [x] 3.1 The website's text doesn't change: no feature does. The changelog's entry is written with the release (its text is in the commit)
