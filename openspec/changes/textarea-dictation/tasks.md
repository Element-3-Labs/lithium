# Tasks

## 1. Dictation in the web UI

- [x] 1.1 `lib/voice.ts`: `canDictate()`, `dictate(onHeard)`, one session at a time, `Recognizer.start` options; `desktopVoice.ts` uses command hints only for commands. Verify: `tests/dictation.test.ts` (refused while a command listens; hints).
- [x] 1.2 `components/ui/textarea.tsx` with the hold-to-dictate icon, and the five textareas moved to it. Verify: `tests/dictation.test.ts` (icon hidden without a recognizer; pointer and Enter hold append live and keep final text; repeats ignored; Escape restores; maxLength), e2e `tests/e2e/dictation.mjs` in Chrome and WebKit, `feedback.mjs` still passes, `/impeccable audit`.

## 2. Android recognizer

- [x] 2.1 `SpeechPlugin.java`, registered in `MainActivity.java`, `RECORD_AUDIO` in the manifest, `lib/androidVoice.ts` installed at startup. Verify: `./gradlew assembleDebug` builds; on an Android TV emulator or device when available.

## 3. Integration

- [ ] 3.1 `pnpm typecheck && pnpm test`; servers and emulators stopped.
