# Tasks

## 1. Server
- [x] 1.1 `metadata/scoring.rs` (normalize, score, confidence, reasons) with unit tests; providers return the fields it needs (TMDB popularity, votes, original title, runtime; TVmaze weight; MusicBrainz score).
- [x] 1.2 Automatic matching scores candidates for movies, shows, artists and albums; migration `0032_match_confidence.sql`; manual match = checked, 100.
- [x] 1.3 `GET /items/{id}/metadata/candidates`, `POST /items/{id}/metadata/confirm`, `GET /matches`; `ItemDetail.match_confidence/match_notes`. Verify: integration tests with a fake TMDB.

## 2. Web
- [x] 2.1 FixMatchDialog (search with posters; id under Advanced) on the title page.
- [x] 2.2 Matches section (Looks right, Use alternative, Fix…), title page note, Overview link. Verify: `tests/e2e/matches.mjs`.
