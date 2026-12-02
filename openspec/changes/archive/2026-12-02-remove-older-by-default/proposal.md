## Why
Downloads piled up next to older versions and kept their raw release names unless the owner found two options; and a per-library naming override added a choice few need.

## What Changes
- New libraries have "Rename downloaded files" and "Remove the older version after an upgrade" on (server and library dialog). Existing libraries keep their choices.
- The safety rule for upgrades is unchanged: only a file Lithium imported itself, unchanged since, is ever deleted.
- The library dialog no longer offers "Name this library its own way": libraries use the server's naming (shown, with a link to change it), and saving a library clears naming it had of its own.

## Capabilities
### Modified Capabilities
- `media-import`: Optional renaming, Safe upgrades, Library naming.

## Impact
`api/libraries.rs` (create), `components/LibraryDialog.tsx`, a server test. The API keeps per-library templates (`shortcut:`-free: nothing else sets them now).
