## Why
Grabbing a release showed nothing, so it was unclear whether it worked. Releases already downloading could be grabbed again. "Search now" ran in the background and gave no answer. A wanted title being downloaded only said "Downloading".

## What Changes
- Grab shows "Adding…", then "Added", plus a toast with "Open Downloads". A refusal shows its reason and leaves Grab as it was.
- Release searches (on a wanted title and in the indexers' "Try a search") mark the releases already in Downloads, matched by torrent hash or by an earlier grab. Their button reads "In Downloads" and is disabled.
- `POST /wanted/{id}/search` runs the search and returns `{grabbed: [release titles]}`. The page shows "Searching…", then a toast with what was added, or one saying nothing fits yet.
- A wanted title, or an episode, being downloaded shows its download's progress, speeds, time left, peers and seeds in place of "Downloading".

## Impact
- Server: `api/indexers.rs` (`in_downloads`, `mark_downloading`), `api/wanted.rs` (releases, search now).
- Web: `GrabButton`, `ReleaseList`, the indexers settings page, the wanted page, `DownloadStats` (moved out of the Downloads page).
