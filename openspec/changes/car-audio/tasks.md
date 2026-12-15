## 1. Shared
- [x] 1.1 `@lithium/core` `car.ts` (ids, the top lists, titles as car nodes) with tests
- [x] 1.2 Web `lib/car.ts`: lists from the active server, playing a pick, the `Car` plugin

## 2. Android
- [x] 2.1 `CarPlugin`, `CarBrowserService` (car hosts only), the shared media session playing from an id
- [x] 2.2 Manifest and `automotive_app_desc.xml`; it compiles

## 3. iOS
- [x] 3.1 `CarPlugin` and `CarPlaySceneDelegate` (lists, Now Playing), the CarPlay scene in `Info.plist`
- [x] 3.2 `CarPlay.entitlements` for simulator builds, and the entitlement request text in `apps/ios/README.md`; it builds

## 4. Checks
- [x] 4.1 e2e: `apps/web/tests/e2e/car.mjs`
- [ ] 4.2 By hand: Android Auto's Desktop Head Unit, and CarPlay in the simulator and in a car once Apple grants the entitlement

## 5. Website
- [x] 5.1 A "CarPlay and Android Auto" entry in the catalog, and a section on the music page
