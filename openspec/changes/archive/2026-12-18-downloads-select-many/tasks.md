## 1. Selection, reusable

- [x] 1.1 `useSelection(list, keyOf)` generic, library callers unchanged (`apps/web/src/lib/selection.ts`)
- [x] 1.2 `SelectionFrame` out of `SelectionBar`, used by it (`apps/web/src/components/SelectionBar.tsx`)

## 2. Downloads page

- [x] 2.1 Select button, row check boxes, ⌘/Ctrl-click and Shift range (`apps/web/src/pages/server/[key]/downloads.tsx`)
- [x] 2.2 Bar actions by what fits: Pause, Resume, Check files again, Remove from list, Delete with files; confirm dialog with count and size; toasts with failures
- [x] 2.3 A row's Pause/Resume says why it failed; the list reloads after any action, failed or not
- [x] 2.4 Escape while selecting is handled: it doesn't also go back a page (`lib/selection.ts`)

## 3. Website and tests

- [x] 3.1 Catalog entry "Act on several downloads" and a point on the downloads feature page (`apps/site`)
- [x] 3.2 e2e: `apps/web/tests/e2e/grab.mjs` walks selecting, Pause, a failed Resume, keyboard ticks, Delete with files, Escape, Remove from list; `coverage.ts`
- [x] 3.3 Checks from AGENTS.md
