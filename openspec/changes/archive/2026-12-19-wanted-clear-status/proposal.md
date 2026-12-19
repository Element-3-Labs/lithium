## Why
A wanted movie whose download finished but was never added to its library (the import failed, or hasn't run yet) reads "Downloading" forever: the status counts every linked download not yet imported. The owner can't tell a download under way from one that is done and stuck, nor why it is stuck.

## What Changes
- Each wanted title, and each episode of a show, carries where its download is: `download` with a `stage` (`queued`, `downloading`, `paused`, `stalled`, `importing`, `import_failed`), its progress, the library it goes to and the import error. A show's entry carries one episode's, a failed import first. Each entry also carries its library's name.
- The `status` values stay as they are (`downloading` still means "a download is on it, don't search again"), so older apps, the calendar and the search loop keep working; the new fields say which stage.
- The Wanted tiles, the wanted title page and its episode rows say it plainly: "Looking for a release", "Not wanted for now", "Downloading 42%", "Waiting its turn", "Paused at 42%", "Stalled at 42%, no peers", "Downloaded, adding to Movies", "Couldn’t add to Movies", "In Movies · WEB-DL 1080p", "In Movies, looking for better".
- A title whose import failed shows the error on its page, with Try again (`POST /downloads/{id}/import`) and a link to Downloads.
- The command palette's Wanted list uses the same lines.

## Capabilities
### Modified Capabilities
- `monitoring`: the wanted status says where a title's download is, and a failed import says why.

## Impact
- Server: `acquire/monitor.rs` (`TargetStatus.download`, `Stage`, `attach_downloads`), `api/wanted.rs` (`WantedEntry.download`, `library_name`). OpenAPI and `@lithium/api-client` regenerated. Additive.
- Web: `lib/wanted.ts`, `pages/server/[key]/wanted/index.tsx` and `[id].tsx`. Core: `wantedLine` in `packages/core/src/wanted.ts`, used by the command palette too.
- Apple TV: shows no wanted statuses (no Wanted page); the command palette it shares gets the new lines through core.
- e2e: `apps/web/tests/e2e/grab.mjs`. Website: the "Wanted list" catalog entry and the automation page.
