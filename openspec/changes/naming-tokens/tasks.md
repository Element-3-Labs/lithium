# Tasks

## 1. Server
- [x] 1.1 `acquire/naming.rs`: dotted tokens with their kinds, aliases for the old names, per-kind checks, music values, and an album folder fallback. Verified by the unit tests `dotted_tokens_kinds_and_aliases` and `unsafe_or_unknown_templates_are_refused`.
- [x] 1.2 The Tracks template setting, defaults, and the preview's `track`. Verified by the `monitoring` template test: the default, the preview, and a refusal.
- [x] 1.3 Migration `0049_naming_tokens.sql`. Verified by the `saved_templates_move_to_the_dotted_names` test.
- [x] 1.4 Album imports renamed by the template, from tags, file names or position; covers keep their names. Verified by `albums_are_found_grabbed_in_the_best_format_and_imported` (renaming off, then on) and `tracks_read_from_their_names`.

## 2. Web
- [x] 2.1 `TemplateField` with the dotted tokens per kind, and a Tracks field on Settings → Downloads. Verified by `pnpm typecheck` and in Chrome: the preview, the refusal, and token insertion.
