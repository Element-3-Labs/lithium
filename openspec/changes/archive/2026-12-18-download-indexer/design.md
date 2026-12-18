## Decisions
- The name is read at list time from `indexers` (a subquery, like the seeding rules already are), not copied onto the download. A renamed indexer shows its new name; a removed one shows nothing. Copying it would need a migration for little gain.
- Shown as plain text in the meta line, not a link: the indexer settings page is admin-only and the Downloads page already is too, but a link adds a focus stop per row for a rare action.
