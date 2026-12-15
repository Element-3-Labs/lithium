## 1. Tiles
- [x] 1.1 Server: titles named in a reply without tiles become tiles; the reply loses their list lines and markdown; the prompt asks for plain text
- [x] 1.2 Test in `api/assistant.rs`
- [x] 1.4 Items keep their scores for the model; the prompt asks for `sort: rating` for the best rated
- [x] 1.3 `get_title` returns an artist's albums, an album's tracks, a show's seasons, a season's episodes, and credits; tested in `tests/it/assistant.rs`

## 2. Silence
- [x] 2.1 Web: no speech (voice commands, assistant), the setting removed; core `saidAloud` removed
- [x] 2.2 Android: text-to-speech removed from `SpeechPlugin`
- [x] 2.3 Server: `said` and `spoken` removed; regenerate `@lithium/api-client`

## 3. Focus ring
- [x] 3.1 The assistant's tile rows leave room for a focused tile (web and Apple TV)

## 4. Checks
- [x] 4.1 e2e: `apps/web/tests/e2e/assistant.mjs` still passes
- [x] 4.2 Website: no spoken replies promised
