# Tasks

## 1. Shared logic

- [x] 1.1 `packages/core/src/queue.ts`: `Entry.queued`; `insertNext` marks; `addQueued` after the person's additions; `append` stays for the queue's own tracks; `queueSections` and `queueHeadings`.
- [x] 1.2 `packages/core/tests/queue.test.ts`: the example step by step, order of two additions, none yet, all the person's, headings (album, artist, radio, none), kept across a restore.

## 2. Apps

- [x] 2.1 Web `lib/queue.ts`: `addToQueue` uses `addQueued`; `continueWith` for the queue's own tracks; `lib/sonic.ts` uses it.
- [x] 2.2 Web `components/QueuePanel.tsx`: the two headings.
- [x] 2.3 Apple TV `lib/queue.ts`, `lib/sonic.ts`, `components/music/QueueSheet.tsx`: the same (headed rows taller in the list's fixed layout).

## 3. Website

- [x] 3.1 `apps/site/src/data/catalog.ts` ("One queue for everything"), `content/media/music.yaml`, `content/docs/music.md`.

## 4. e2e

- [x] 4.1 `apps/web/tests/e2e/queue.mjs`: Add to queue and Play next from an album's tracks play before the rest of the album; the panel's headings "Next in queue" and "Then, from <album>".
