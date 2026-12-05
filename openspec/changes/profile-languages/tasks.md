# Tasks

## 1. Server
- [x] 1.1 Migration, `User` fields, `validate_locale`, `ProfileFields`, `PutPerson`; `pnpm generate:api`. Verify: `tests/it/` cases (set, clear, refuse, household put); `cargo fmt/clippy/nextest`.

## 2. Core
- [x] 2.1 `languages.ts` (`LOCALES`, `localeName`, `bestLocale`) and `voiceReplies.ts` (`reply`). Verify: vitest.

## 3. Web
- [x] 3.1 `lib/language.ts`; recognizers and Discover use it. Verify: vitest (fallback; recognizer lang).
- [x] 3.2 Wizard account and household steps; household people editor; Settings Languages card with "Answer aloud". Verify: e2e `tests/e2e/languages.mjs` in Chrome and WebKit; `/impeccable audit`.
- [x] 3.3 Spoken replies: `lib/speak.ts`, `voiceDone(display, spoken)`, palette replies. Verify: vitest; e2e fake `speechSynthesis` gets French.

## 4. Android
- [x] 4.1 `SpeechPlugin.speak` on TextToSpeech; `speak.ts` uses it on Android. Verify: APK builds; emulator `Speech.speak` resolves.

## 5. Wrap-up
- [ ] 5.1 Full checks; servers and emulator stopped.
