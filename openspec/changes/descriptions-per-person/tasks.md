## 1. Server
- [x] 1.1 Migration `item_translations(item_id, language, title, overview, tagline, fetched_at)`
- [x] 1.2 `item_columns()` takes title, overview, tagline and show title from the person's language
- [x] 1.3 `metadata/translations.rs`: the job (wanted languages, titles missing or stale, TMDB movie / find / tv / season), one at a time (the fetch parsing is covered by 1.5)
- [x] 1.4 Started at launch, on `PATCH /me` with a new `content_language`, and after a match or refresh
- [x] 1.5 Integration test in `tests/it/`: a fake TMDB gives a French summary; a French speaker gets it, another person the English one; a missing translation falls back

## 2. Clients
- [x] 2.1 The setting's hint (web Settings → Languages, Apple TV): libraries and Discover

## 3. Checks
- [x] 3.1 e2e `description-language.mjs`: Sam chooses French in Settings → Languages; Heat's summary turns French for Sam, stays English for Alex
