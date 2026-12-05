# Proposal

## Why

Speech recognition and Discover's descriptions follow each device's language setting. A French speaker on a TV set to English can't dictate or give voice commands in French, and a household sharing one TV can't each have their own language. Voice commands also answer only on screen, which a person across the room can't read.

## What Changes

- Each profile has a **spoken language** (what Lithium listens for and speaks in) and a **content language** (descriptions and metadata), kept on the server. Until chosen, the device's language is used. The UI stays in English.
- The setup wizard asks the owner for both in the account step; each person added in the household step gets a language (both set to it). Everyone can change them in Settings → Your account → Languages.
- The owner's content language becomes the server's library metadata language at setup.
- Voice commands answer aloud in the spoken language (English and French replies; other languages hear English), on by default per device ("Answer aloud on this device"). Android speaks through the device's text-to-speech; elsewhere through the browser's.

## Non-goals

- Translating the UI.
- Library metadata per profile (it is fetched once per server).
- Spoken replies in languages other than English and French.

## PRD references

Voice commands (`voice-commands`), dictation (`textarea-dictation`), first launch (`first-launch-guide`), households.

## Capabilities

### New Capabilities
- `languages`: spoken and content languages per profile, their choice in the wizard and settings, and spoken replies to voice commands.

### Modified Capabilities

## Impact

- Server: migration `0063_user_languages.sql`, `auth.rs`, `api/me.rs`, `api/household.rs`, `api/settings.rs`; generated client.
- Core: `languages.ts`, `voiceReplies.ts`.
- Web: `pages/setup.tsx`, `pages/settings/index.tsx`, household people editor, `lib/household.ts`, `lib/voice.ts`, `lib/desktopVoice.ts`, `lib/androidVoice.ts`, `lib/discover/tmdb.ts`, `components/CommandPalette.tsx`, new `lib/language.ts`, `lib/speak.ts`.
- Android: `SpeechPlugin.java` (text-to-speech).
