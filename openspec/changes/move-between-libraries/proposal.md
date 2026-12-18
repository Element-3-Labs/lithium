## Why
An admin can't move a title from one library to another (Movies → Kids). Moving the files by hand and rescanning
makes it a new title: its watched state, history, favorites and playlists are lost, and it's announced as new.

## What Changes
- `POST /api/v1/items/move` (admins): movies, shows (whole) and albums move to another folder library of their kind.
- Their files go to the target library's folder under the same path they had in theirs, names kept: the title's own folder whole, or its files with those named after them (subtitles, artwork) when it shares a folder.
- Renamed in place when on the same disk or share, else copied, checked and removed; never overwriting. A refusal (already there, its place taken, a network share moving elsewhere) leaves the title where it was and says why.
- Records follow: the title keeps its id, so its play state, history, favorites, playlists, markers and artwork stay. A monitored title's new parts land in the new library; an album joins the same artist there (or brings it, or a copy).
- Web UI (every app built on it; not Apple TV, which has no admin title actions): "Move to library…" in a title's menus and in the selection bar, with a dialog to choose the library (and folder).

## Impact
- Server: `library/move_title.rs`, `api/items.rs`, the API client.
- Web: `MoveDialog`, `lib/moveTitles.ts`, `ItemMenu`, the title page, `SelectionBar`, `lib/selection.ts`.
- Website: catalog entry "Move between libraries", the library feature page.
- E2E: `apps/web/tests/e2e/move-library.mjs`.
