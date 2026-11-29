## Decisions

### Release dates

`GET /movie/{id}/release_dates` returns `{results: [{iso_3166_1, release_dates: [{type, release_date}]}]}`, where types 2 and 3 are cinema (limited or wide), 4 digital and 5 physical. The region comes from the metadata language's country part, else US. When the region has no date of a type, the earliest date of that type in any country is used. Dates are kept as `YYYY-MM-DD`.

### My calendar

The calendar takes the wanted episodes with `air_date` in the range, plus wanted movies with any of the three dates in the range (one entry per date type). Status:
- a date after today is `upcoming`;
- otherwise the target's status from `monitor::targets`: `available`, while `upgradable` shows as available here, or `downloading`, or `missing`.

`targets` is computed once per wanted entry in the range. The range is capped at 62 days to keep the query and the status work bounded.

### Discover

- **Movies:** TMDB `/discover/movie` with `region`, `release_date.gte/lte`, `with_release_type=2|3|4` and `sort_by=popularity.desc`, two pages (up to 40). Genre names come from `/genre/movie/list`.
- **Shows:** TVmaze `/schedule?country=<region>&date=` and `/schedule/web?date=` for each day. Episodes are grouped by show and day. Premieres (episode 1) and new shows rank first, then the rest by show weight. The list is capped at 60 per day.
- **Cache:** an in-memory map `(kind, date, region) → (fetched at, entries)` with a 1 h lifetime. Both providers rate-limit, and the page is browsed back and forth.

  `shortcut:` the cache is unbounded within its lifetime. A full solution would cap its size, but in practice it holds at most a few weeks of days.

### Access

Admin-only, like Wanted.
