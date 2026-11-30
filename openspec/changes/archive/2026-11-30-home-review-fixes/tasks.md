# Tasks

## 1. Fixes
- [x] 1.1 Badge photos load for anyone signed in when the person shares and has watched something. Verify: `tests/home.rs` (a plain user gets 200 for a badge photo and 404 for someone who doesn't share).
- [x] 1.2 Rediscover ordered by a per-day hash (`daily_rank`). Verify: unit test (same day = same order; next day moves more than 40 of 50).
- [x] 1.3 New episodes for you follows the furthest episode. Verify: unit test with a rewatched S01E01 after S01E05.
- [x] 1.4 One access rule (`library::item_visible`, `library_access`) in search, continue watching, people, libraries and Home; the season comes with the next-episode query. Verify: all 298 server tests pass.
