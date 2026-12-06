# Tasks

## 1. Server
- [x] 1.1 Migration 0071: indexer languages, library languages, availability languages, people's choices.
- [x] 1.2 Release names: subtitle tags, short tags after the title (unit tests).
- [x] 1.3 Indexers: default and kept languages in every search; not searched when none is wanted (unit tests).
- [x] 1.4 Libraries: languages offered; their titles checked again on a change.
- [x] 1.5 Availability: the languages a title is available in.
- [x] 1.6 People: `GET`/`PUT /libraries/{id}/languages`; lists, search and Home filtered; Play in their languages, theirs first.
- [x] 1.7 Integration test (`streaming_languages`); OpenAPI regenerated.

## 2. Web
- [x] 2.1 Indexer form: language of untagged releases; kept languages (Advanced).
- [x] 2.2 Library dialog: languages offered.
- [x] 2.3 Library page: one toggle per language offered.
- [x] 2.4 Vitest (`languageChoice`); e2e `streaming.mjs` extended (also brought up to date with the title page's menus).

## 3. Docs and checks
- [x] 3.1 Docs: indexers, streaming libraries.
- [x] 3.2 Pre-commit checks.
- [ ] 3.3 By hand: a French tracker, a library in French and English, two people with different languages.
