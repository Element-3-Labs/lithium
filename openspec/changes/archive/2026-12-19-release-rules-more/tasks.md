# Tasks

## 1. Server

- [x] 1.1 Migration `0119_release_rules.sql`: the new profile columns, per-hour limits converted then dropped, `release_waits`, `wanted.alt_titles`.
- [x] 1.2 `acquire/confidence.rs`: the confidence and its reasons, unit-tested (exact, alternative and close titles; years; a 200 MB 1080p film; an episode that doesn't exist; packs; albums).
- [x] 1.3 `decide::evaluate`: sizes per media type, minimum confidence, required words, blocked groups, codecs and HDR, maximum age; preferred groups and indexer priority in the score; unit-tested.
- [x] 1.4 `grab_best`: confidence, and the wait for a better release (not for Search now); `names()` only needs a close title.
- [x] 1.5 API: profile fields validated; `FoundRelease.confidence` and `confidence_reasons`; the releases list shows the wait. `packages/api-client` regenerated.
- [x] 1.6 `tests/it/monitoring.rs`: the conversion, bad values refused, a size minimum and a blocked group, a misspelled title below and above the minimum, the wait then the grab, Search now not waiting.

## 2. Web

- [x] 2.1 Settings → Release rules: sizes in GB per media type, Match, Words and groups, Formats, Timing.
- [x] 2.2 Releases list: confidence and its reasons.

## 3. Website

- [x] 3.1 `docs/quality.md`, the catalog ("Quality profiles", "Decisions explained", new "Confidence score") and the automation feature page.

## 4. e2e

- [x] 4.1 `apps/web/tests/e2e/release-to-library.mjs`: a movie size range, a required word and a minimum confidence; the list shows confidence and the new rejections.
- [x] 4.2 `apps/web/tests/e2e/server-settings.mjs`: the new fields saved and read back.
