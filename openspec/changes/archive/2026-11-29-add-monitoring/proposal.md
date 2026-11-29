## Why

Lithium can search indexers, judge releases against quality profiles and download torrents, but only when an admin acts by hand. The PRD's acquisition promise (FR-5, FR-6) is that you say what you want once and Lithium gets it, then upgrades it until it reaches the profile's cutoff.

## What Changes

- **Wanted list.** Admins add movies (TMDB search, needs the TMDB key) and shows (TVmaze search, no key) to a library. Each entry stores its provider ids, title, year, poster and an optional quality profile override (the library's profile otherwise).
- **Shows track episodes.** Episodes come from TVmaze and are refreshed daily. Monitoring covers all episodes, future episodes only, or none, and each episode can be toggled.
- **Status from the library.** A wanted movie or episode is *missing*, *downloading*, *available* or *upgradable*, derived from library items with the same provider id. The existing file's quality comes from its file name.
- **Automatic search:**
  - when an entry is added (on by default);
  - on demand, for one entry or for everything missing;
  - every 15 minutes through the indexers' recent-releases (RSS) feeds.

  The best accepted release is grabbed. A release already downloaded or tried (by info hash) is never grabbed again. Season packs are taken when they cover a season whose aired, monitored episodes are all missing.
- **Manual search.** Per movie or episode, it lists releases with the decision and its reasons, and grabs the chosen one.
- **Downloads remember their target** (wanted entry, season, episodes). The next change uses this to import finished downloads.
- **UI:** a Wanted page (movies and shows), an Add dialog with search, and a detail page with seasons, episode toggles, "Search now" and manual search.

Non-goals:
- importing and renaming (`add-import-rename`);
- calendar (M4);
- Usenet grabs;
- lists and collections;
- a periodic backlog sweep. RSS and on-demand search cover it; this is marked as a shortcut.

## Capabilities

### New Capabilities
- `monitoring`: wanted movies and shows, episode monitoring, status, automatic, RSS and manual search.

### Modified Capabilities
- `downloads`: downloads record the wanted entry, season and episodes they were grabbed for.

## Impact

- Migration 0020 adds `wanted` and `wanted_episodes`, and `downloads.wanted_id`, `season` and `episodes`.
- New `acquire::monitor` (targets, title matching, search and grab, RSS loop).
- New `api::wanted` and `GET /discover/search`.
- TMDB and TVmaze multi-result searches.
- UI pages `/wanted` and `/wanted/[id]`; README section; e2e step.
