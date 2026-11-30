## 1. Server

- [x] 1.1 Migration `0028_organize_runs.sql`; `naming::library_parts`; `Scanner::hold`
- [x] 1.2 `library/organize.rs`: plan (videos, sidecars, folder files, statuses), apply (checks, rename, records, empty folders, progress events), undo, resume at startup
- [x] 1.3 `api/organize.rs`: preview, get, list, apply, undo (admins)
- [x] 1.4 Integration tests: dry run changes nothing; apply keeps items and watched state; skips changed files and taken targets; undo restores the snapshot; resume
- [x] 1.5 Regenerate the API client

## 2. UI

- [x] 2.1 `OrganizeDialog.vue`: explain, preview, apply with confirmation, progress, undo
- [x] 2.2 "Organize files…" in the library menu; "Organizing · N left" on the card
