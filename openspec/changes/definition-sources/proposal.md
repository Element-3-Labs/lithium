## Why
Site definitions come from one link. Someone whose sites are spread over two folders, or who keeps their own definitions beside a shared folder, has to choose one.

## What Changes
- Settings → Indexers → Site definitions is a list of sources: add one, change its link, remove it. Each shows its number of sites and when it was checked, or why it couldn't be read.
- A site several sources define is listed once, from the first source whose version Lithium can run.
- The source set before becomes the first of the list. Sites already added always stay.
- **BREAKING** (API): `definitions_*` leave `GET`/`PUT /settings/indexers`; `/indexers/sources` replaces them. An older app can no longer change the source of an updated server until it updates too.
- Still none included, none suggested.

## Capabilities
### Modified Capabilities
- `indexer-catalog`: several sources in place of one.

## Impact
- Migration `0108_definition_sources.sql`; `acquire/cardigann/source.rs`, `api/indexers.rs`, the activity log; the generated API client.
- `apps/web/src/components/IndexerSites.tsx` and the Indexers page. The Apple TV app has no server settings.
- The website's Indexers guide, catalog and automation page; `docs/PRD.md`.
