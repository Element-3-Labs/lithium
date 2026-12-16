## 1. iPhone
- [x] 1.1 CarPlay's scene gets its own delegate; the page moves between the phone's window and the car's
- [x] 1.2 Tabs, covers with the sign-in, errors with "Try again", Now Playing once it sounds, Shuffle

## 2. Android
- [x] 2.1 Shuffle on Android Auto's player; it compiles

## 3. Web
- [x] 3.1 `lib/car.ts`: picks answered, Shuffle's state; a cover address per song on iOS

## 4. Checks
- [x] 4.1 e2e: `apps/web/tests/e2e/car.mjs` (a pick answered once it plays, Shuffle, a pick that can't play)
- [x] 4.2 By hand: CarPlay in the iOS 26.5 and 17.5 simulators (`apps/ios/README.md`)
- [ ] 4.3 By hand: a real iPhone in a car, once Apple grants the entitlement (the cover on Now Playing too); Android Auto's Desktop Head Unit

## 5. Website
- [x] 5.1 Music page: starts from the car's screen, Shuffle
