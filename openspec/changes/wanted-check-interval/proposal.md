## Why
The server checks the indexers' newest releases for wanted items every 15 minutes, fixed. Owners want to choose: sooner for new releases, or less often for sites that limit requests.

## What Changes
- A download setting, `rss_minutes` (5 to 1440, 15 by default), sets how often the server checks the indexers' newest releases.
- The monitor reads it every minute, so a change applies without waiting out the old interval.
- Download settings get an Advanced card, "Looking for releases", with a choice from every 5 minutes to every day.
- The Wanted guide says where to change it.

## Impact
- Server: `acquire/torrents.rs` (setting), `api/downloads.rs` (check and save), `acquire/monitor.rs` (loop), tests.
- Web: download settings page; API client regenerated. Site: wanted guide.
