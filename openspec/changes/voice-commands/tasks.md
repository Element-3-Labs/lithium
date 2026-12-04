# Tasks

## 1. Understanding and the quick finder

- [x] 1.1 `packages/core/src/voice.ts` `interpret()` (English and French, player commands, fillers); table of phrases tested.
- [x] 1.2 Quick finder takes spoken words and runs a clear match (`clearMatch`, tested); player commands act at once.
- [x] 1.3 Browser recognition, ⌥ Space held, the mic button and the pill; e2e `voice.mjs` with a stand-in recognizer (Chrome, WebKit).

## 2. Desktop

- [x] 2.1 On-device recognition (Speech framework) behind Tauri commands, as the desktop's recognizer.
- [x] 2.2 ⌥ Space from any app (global shortcut), the floating pill window, what comes forward; Settings → Voice (on or off, the key).

## 3. Android and Android TV

- [ ] 3.1 `VoicePlugin` (SpeechRecognizer), the mic button, the remote's Search key.

## 4. Apple TV

- [ ] 4.1 A voice field on the search screen (Siri dictation), with core `interpret` and the same resolution.
