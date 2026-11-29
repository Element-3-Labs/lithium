# Design: add-quality-profiles

- **Quality ids** are stable strings (`bluray-1080p`, `webdl-2160p`, `remux-2160p`, `hdtv-720p`, `dvd`, `sdtv`, `cam`, `unknown`), each with a rank. `acquire::quality::of(&ReleaseInfo)` maps a release to one:
  - `remux` without a resolution counts as 1080p;
  - an unknown resolution with a known HD source counts as 720p;
  - a 480p WEB release ranks above DVD.
- **Table:** `quality_profiles(id, name, qualities JSON (allowed ids), cutoff, languages JSON, min_mb_per_hour, max_mb_per_hour, min_seeders, preferred JSON [{term, score}], rejected JSON [term], created_at)`.
  - `libraries.quality_profile_id` points to one.
  - Profiles in use can't be deleted (`409`).
- **`acquire::decide::evaluate(release, profile, runtime_minutes, existing: Option<quality>) -> Decision {accepted, rejections, score, quality}`.** The size per hour uses the runtime when known (default 110 min for movies, 45 for episodes, times the episode count for packs).
- **Score:** quality rank × 1000, plus preferred-term scores, +50 for proper or repack, plus seeders capped at 100. Ties go to the higher-priority indexer, via the search order.
