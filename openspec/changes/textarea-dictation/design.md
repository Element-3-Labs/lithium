# Design

## Context

See proposal.md. `lib/voice.ts` defines `Recognizer` (`start(onHeard) → { stop, cancel }`), backed by the browser's Web Speech API or by the macOS app (`lib/desktopVoice.ts`, Tauri `voice_*` commands). Voice commands keep their own session and the `voice` store for the pill. The Android shell's plugins are `@CapacitorPlugin` classes registered in `MainActivity.java`, called through `registerPlugin` (`lib/nativePlayer.ts`).

## Decisions

**Reuse `Recognizer`, separate session.** `dictate(onHeard)` starts a session on the current recognizer without the `voice` store (no pill, no acting on the words). One session at a time across commands and dictation. `canDictate()` is "a recognizer exists"; `canListen()` stays as is (the desktop app always shows the command mic).

**No command hints when dictating.** `Recognizer.start(onHeard, options?)` takes `{ hints?: string[] }`; the desktop recognizer uses the command words only for commands, since they bias free text.

**Shared `Textarea` component.** One `components/ui/textarea.tsx` replaces the five raw textareas, so every field behaves the same. Its value stays controlled by the page (`value` + `onChange`); dictation reports through a synthetic change via the native value setter and an `input` event, so pages keep their `onChange={(e) => set(e.target.value)}` unchanged.

**Hold, not toggle (owner's choice).** Pointer: down/up/cancel/leave. Keys: Enter/Space/OK keydown without `repeat` starts, keyup stops. TV remotes send OK as Enter. Escape cancels.

**Android: SpeechRecognizer.** Created and called on the main thread; partial results on; results go to the page as `heard` events `{ text, final, error }`. `available()` uses `SpeechRecognizer.isRecognitionAvailable` (false on Fire TV). The `RECORD_AUDIO` permission is asked through Capacitor's permission API at the first start.

## Risks / Trade-offs

- [Remote mic not routed to apps on some Android TV devices] → recognition errors are shown; the system keyboard's mic remains.
- [Web Speech in Safari needs a user gesture] → starting happens inside the pointer/key handler.
