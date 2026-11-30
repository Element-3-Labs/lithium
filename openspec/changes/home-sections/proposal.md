## Why
Home shows Continue watching, then each library's first titles alphabetically. It doesn't say what's new, what others are watching, or what to watch next, and it doesn't use what the person's other servers hold.

## What Changes
- **New rows**, each merged across all the person's servers:
  - Top watched, with avatar badges of the people who watched;
  - Recently added, with "3 new episodes" on shows;
  - New episodes for you;
  - Rediscover.
- **Library shelves** on Home show the newest titles first (`sort=added`).
- **Customize home:** every row and every library shelf can be switched off, remembered on the device.
- **Badges are opt-out:** "Show what I watch to others" in Settings → Account, on by default (`users.share_activity`). People who switch it off still count in the ranking, without a badge.
- **New endpoint:** `GET /api/v1/home?sections=…`, for any signed-in user, limited to what they may see.

## Capabilities
### New Capabilities
- `home-sections`: the Home rows, the `/home` endpoint and activity sharing.

### Modified Capabilities
None. The `web-ui` "Content from every server" requirement still holds: these rows are added beside it.

## Impact
- **Server:**
  - new `src/api/home.rs`;
  - `src/api/items.rs` (`sort`, `NEWEST`);
  - `auth.rs`/`me.rs` (`share_activity`);
  - migration `0031_share_activity.sql`;
  - `seekable-hls` moves its migration to `0032`.
- **Web:**
  - `pages/index.tsx`, new `lib/home.ts`, `lib/homeSections.ts`, `components/ViewerBadges.tsx`;
  - `PosterTile` (badge slot);
  - Settings → Account.
