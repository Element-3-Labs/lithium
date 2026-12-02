# Tasks

## 1. Server
- [x] 1.1 Songs skip the subtitle lookup and the share check when known; a missing file asks for a scan; tests
- [x] 1.2 Measured on a copy of Claudy's data: the item and progress queries take < 1 ms; the 0.5 s seen on Claudy are waits there (pool or locks during background work), left for later

## 2. Web
- [x] 2.1 The audio element owned by the music bar (AudioSlot)
- [x] 2.2 Next-up preloader and its use on Next and at a song's end (gapless); e2e step
- [x] 2.3 Crossfade setting, rule (unit tests), fader, early advance; Settings → Playback; e2e step

## 3. Checks
- [ ] 3.1 Full checks; the desktop app against Claudy redeployed from main
