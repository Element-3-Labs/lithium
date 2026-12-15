## 1. Web
- [x] 1.1 `NowPlaying.tsx`: a held Down closes the full player; its repeats are swallowed (`swallowHeldKey` exported from `lib/longPress.ts`)
- [x] 1.2 e2e: `apps/web/tests/e2e/now-playing.mjs` covers a short and a held Down

## 2. Apple TV
- [x] 2.1 `MusicPlayer.tsx`: a held Down (`longDown`) closes the full player instead of leaving focus in it
- [x] 2.2 A held Down acts once per hold (react-native-tvos and `HoldDown.swift`, now `HeldArrows.swift`, may both report it; `holdDown` in `lib/control.ts`, unit tested) and focus returns to Play/Pause at its end; `HoldDown.swift` takes the held press from the focus engine, whose repeated moves could carry focus off Play/Pause
- [x] 2.3 e2e: `apps/web/tests/e2e/appletv.mjs` holds Down in the full player and, three times (1, 2, 3 s), from the album page
