# Proposal

## Why

Typing a paragraph with a TV remote is impractical, yet "Declare an issue", "Request a feature", requests and playlist descriptions ask for one. Voice commands already turn speech into words in browsers and the macOS app, but nothing can listen on Android/Google TV, and text fields can't take dictation anywhere.

## What Changes

- Every multi-line text field shows a speech icon when the device can recognize speech. Holding it (mouse, touch, or OK/Enter on a remote or keyboard) dictates: the words appear in the field as they are heard; releasing stops; Escape while holding cancels.
- The Android app gets a speech recognizer (Android's SpeechRecognizer, through a Capacitor plugin, with the microphone permission). Voice commands start working on Android/Google TV as well.
- Devices without a recognizer apps can use (Fire TV, Samsung, LG, Xbox, the desktop app on Windows and Linux) show no icon; their on-screen keyboard's own microphone still works.

## Non-goals

- Dictation in single-line fields (search, titles, names).
- Recognizers for Tizen, webOS, Xbox, Windows or Linux.
- Punctuation commands, editing by voice, or offline models.

## PRD references

TV-usable principle (AGENTS.md: every UI works with a D-pad); voice commands (`voice-commands` change).

## Capabilities

### New Capabilities
- `dictation`: holding a speech icon in multi-line text fields to dictate, and the Android speech recognizer it needs.

### Modified Capabilities

## Impact

- `apps/web`: `components/ui/textarea.tsx` (new), `lib/voice.ts` (`canDictate`, `dictate`), `lib/desktopVoice.ts` (hints optional), `lib/androidVoice.ts` (new), the five textareas.
- `apps/android`: `SpeechPlugin.java` (new), `MainActivity.java`, `AndroidManifest.xml` (`RECORD_AUDIO`).
