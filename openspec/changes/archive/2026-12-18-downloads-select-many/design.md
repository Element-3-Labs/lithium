## Context

Library lists select through `useSelection` (`lib/selection.ts`) and `SelectionBar`; both are typed to library items (`Picked`). Downloads are a different row type, with their own actions and per-download endpoints (`POST /downloads/{id}/pause|resume|recheck`, `DELETE /downloads/{id}?delete_files=`).

## Goals / Non-Goals

**Goals:** the same way to pick (Select, ⌘/Ctrl-click, Shift range, Escape, D-pad) and the same bar on the Downloads page; actions offered by what the picked downloads allow.

**Non-Goals:** a bulk server endpoint; moving several in the queue; changing several downloads' library at once; downloads from linked servers.

## Decisions

- `useSelection` becomes generic: `useSelection(list, keyOf)`, defaulting to the library item key, so existing callers don't change.
- The bar's frame (count, Select all, Clear, the buttons that fit and More, Done, its place above the bottom bars) moves into `SelectionFrame`, taking `{ id, label, icon, run }` buttons. `SelectionBar` keeps the library actions and renders the frame. One bar, one look.
- Rows get a round check box at their start while selecting (a `role="checkbox"` button a remote reaches with the arrows); a click elsewhere on the row ticks it, ignoring its own buttons and links.
- Actions call the existing endpoints four at a time, like the library bar, and report "Paused N downloads" / "X of N paused" with up to three reasons.
- The picked rows are looked up again in the latest list before acting, so states from live updates count.

## Risks / Trade-offs

- Many requests for a large selection → four at a time keeps the server responsive; the list reloads once at the end.
- Select all takes the rows shown (filter and search applied), as on library pages.
