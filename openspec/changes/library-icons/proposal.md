## Why
Every library shows its kind's icon, so "Dessins animés", "Kids", "Docs" and "Films" look the same in the sidebar. Admins want to tell them apart at a glance.

## What Changes
- A library may have an icon chosen from a set of about 35 (popcorn, baby, ghost, graduation cap…); without one it keeps its kind's icon.
- The library dialog (add and edit) has an Icon picker: Automatic first, then the set; it works with keys and a remote.
- The sidebar, Jump to… and the server's Libraries cards show the chosen icon.

## Impact
- Server: migration 0052 (`libraries.icon`), `Library.icon`, create and update accept it (validated name, null resets).
- Web: `lib/libraryIcons.ts`, LibraryDialog, AppNav, commandPalette, LibraryCard.
