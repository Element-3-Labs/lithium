## Why
People keep their viewing history on Trakt, Simkl or Letterboxd. Without a link, what they watch in Lithium is missing there, and what they watched elsewhere is missing here. Jellyfin offers this through plugins; Plex through Trakt's own scrobbler.

## What Changes
- Settings → Watch history (per person, on each server): link **Trakt** or **Simkl** with a device code (a short code and a QR, usable on a TV), turn a link off, sync now, unlink.
- Trakt and Simkl sync both ways every 15 minutes, and about 20 seconds after a title is finished: watched movies and episodes, movie and show ratings, and the watchlist (Later). Only titles in the person's libraries are matched (TMDB, IMDb or TheTVDB id).
- **Letterboxd** has no public write API: link a username to read its diary RSS (new entries are marked watched, with the rating); import its export (zip or CSV, watched films and optionally the watchlist); export what was watched here in Letterboxd's import format.
- Admins add the Trakt and Simkl app keys in the server's Posters and info settings (or `LITHIUM_TRAKT_ID`, `LITHIUM_TRAKT_SECRET`, `LITHIUM_SIMKL_ID`); without them the services say an admin must add one.
- Web: the Watch history settings page and the admin keys. Apple TV: the same page for Trakt, Simkl and the Letterboxd username; Letterboxd files are computer-only (tvOS has no files) and Apple TV has no admin settings.

## Impact
- Migration `0097_tracking.sql` (`user_trackers`).
- `src/tracking/` (new: sync, Trakt, Simkl, Letterboxd), `api/tracking.rs` (new), `api/playback.rs` (wake after a finished play), `api/settings.rs` (keys), `metadata::ProviderUrls` (service addresses).
- `@lithium/core` `tracking.ts`, the settings list; web `settings/WatchHistory.tsx`; Apple TV `settings/WatchHistory.tsx`.
- Not covered (shortcuts): titles marked watched without a play aren't sent; removals aren't synced; episode ratings; Simkl anime; live "watching now" scrobbles.
