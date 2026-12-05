# Design

- **Storage**: `users.spoken_language`, `users.content_language` (nullable). Written through `ProfileFields` (`PATCH /me`, admin edits) and `PutPerson` (household people). One validator, `auth::validate_locale`, shared with the metadata language setting.
- **Client fallback**: `spokenLanguage()` / `contentLanguage()` in `lib/language.ts` return the profile's value, else `navigator.language`. Every recognizer and Discover's `locale()` read them.
- **List**: `LOCALES` in core, 20 tags with regions (recognizers and TTS want regions); names from `Intl.DisplayNames` in their own language; `bestLocale(navigator.language)` presets choices.
- **Library metadata** stays per server: at setup the owner's content language is written to `metadata_language`; per-profile metadata would need per-language storage.
- **Replies**: `voiceReplies.ts` maps reply keys to en/fr text; `voiceDone(display, spoken)` keeps the English pill and speaks `spoken`. Palette actions with no reply of their own say the translated "done"; a page opened by voice says its title.
- **Text-to-speech**: `speechSynthesis` with a voice of the language where present; Android's web view has none, so the `Speech` plugin gains `speak` on `TextToSpeech`. "Answer aloud on this device" is a device setting (localStorage), on by default: speakers belong to the device.
