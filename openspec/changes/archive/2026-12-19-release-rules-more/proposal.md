# Proposal

## Why

Release rules had one size limit, in MB per hour of an assumed runtime, and a release counted as the right title only on an exact title match (and the year within one for movies); everything else was dropped silently. The owner wants sizes per media type (an episode's, not a season's), a confidence score that says how sure Lithium is that a release is the wanted movie, show or album, a minimum confidence for automatic grabs, and more rules: wait for a better release, release groups, codecs and HDR, required words, a maximum age, and the indexer priority as a tie-break.

## What Changes

- Profiles: optional min and max size in MB for a movie, one episode (a pack's size shared by its episodes) and an album, replacing the per-hour limits (migration 0119 converts them at 110 and 45 minutes).
- A confidence (0–100) on each release found for a wanted title: title 45 (alternative TMDB titles 40, close spelling 10), year 35, size against the runtime 10, season/episode fit 10. Shown with its reasons in the releases list.
- New rules, all optional with defaults that change nothing: `min_confidence` (70), `delay_hours` (0), `max_age_days`, `required`, `groups_preferred`, `groups_blocked`, `codecs_blocked`, `hdr_blocked`.
- The indexer priority breaks ties between equal releases.
- Every rule must pass for an automatic grab; a person can still grab any release from the list, which shows each reason.
- Movies keep their TMDB original and alternative titles (`wanted.alt_titles`), fetched at add and refresh.

## Non-goals

- Alternative titles for shows (TVmaze akas) and close spellings for albums.
- Apple TV: it has no release rules or releases list.
