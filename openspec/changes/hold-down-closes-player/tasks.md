## 1. Web
- [x] 1.1 `NowPlaying.tsx`: a held Down closes the full player; its repeats are swallowed (`swallowHeldKey` exported from `lib/longPress.ts`)
- [x] 1.2 e2e: `apps/web/tests/e2e/now-playing.mjs` covers a short and a held Down

## 2. Apple TV
- [x] 2.1 `MusicPlayer.tsx`: a held Down (`longDown`) closes the full player instead of leaving focus in it
