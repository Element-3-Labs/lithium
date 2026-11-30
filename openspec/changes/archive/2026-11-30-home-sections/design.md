## Decisions
- **One endpoint per server, merged on the client.** Each server knows only its own plays and libraries. The client already merges titles across servers with `mergeTitles` (by provider id). `?sections=` skips the rows a device turned off.
- **Ranking uses the `plays` table** (from `server-overview`), so it counts from when that shipped.
- **Badges** come from `users.share_activity`. Opting out hides the avatar, not the play, so the ranking stays honest without saying who.
- **Next episode:** the pure `latest_per_show` picks where the person is in each show (latest watched; ties go to the later episode). One small ordered query per show finds the following episode. Specials (season 0) are skipped.
- **Daily shuffle:** `ORDER BY (id * 1103515245 + day) % 2147483647`. SQLite has no seeded random, and this keeps the row stable for a day.
- **Device-only preferences:** row choices live in `localStorage`. Each screen (TV, phone, computer) can differ, and there's no question of which server stores them.
- **Same person on two servers:** badges are deduplicated by display name. Shortcut: two different people with the same name would show one badge. Accounts have no shared identity across servers to do better.
