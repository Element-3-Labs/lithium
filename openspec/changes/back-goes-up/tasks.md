## 1. Shared
- [x] 1.1 `packages/core/src/parents.ts`: `pageParent(pathname)` and `titleParent(ref, item, server)`, with `tests/parents.test.ts`

## 2. Web
- [x] 2.1 `lib/parentPage.ts`: parents told by pages (by address), aliases, `goBack` (kept → history.go, else replace with `state.up`)
- [x] 2.2 Every Back goes through it: `BackButton`, Escape and Backspace (`lib/tv.ts`), ⌘[ / Alt+← and the mouse's back button (`main.tsx`)
- [x] 2.3 The title page tells its parent and its `s-` addresses
- [x] 2.4 `PageStack` (phones only, after a benchmark: at every width it tripled the DOM and slowed Back on desktop): kept pages' history indexes, Back several pages at once, `up` steps back; slides (and native slides) at phone width only; wider, pages change at once (the view-transition cross-fade and the poster morph removed: they slowed every page change), and Back steps through history when the page above is the entry before (`useHistoryTrail`), so Forward comes back
- [x] 2.4b `lib/pageMemory.ts`: Home, a library and a title page keep their data per history entry; Back shows them as they were (a library without loading again; Home and titles refresh in place, clearing nothing first); `ServerImg` draws pictures shown lately at once at their size
- [x] 2.5 `ItemMenu`: Go to artist (track), Go to show (episode), Go to <library>
- [x] 2.6 Tests: `parentPage.test.tsx`, `pageStack.test.ts`, `goToMenu.test.ts`, `backspaceBack.test.ts`
- [x] 2.7 e2e `tests/e2e/back-goes-up.mjs` (desktop and iPad sizes); `phone-page-stack`, `keyboard-focus` and `library` follow the new behaviour

## 3. Apple TV (lithium-c6)
- [x] 3.1 Back goes to the page above, through `pageParent` / `titleParent` (dismissTo when in the stack, else replace); `appletv.mjs` checks episode → season → show
- [x] 3.2 Only a held Back leaves the app; Back on Home goes to its top (0bd30f6e)
- [x] 3.3 ItemMenu: Go to artist, Go to show, Go to <library> (0bd30f6e)
- [ ] 3.4 Check on a real remote that holding Back still leaves the app
