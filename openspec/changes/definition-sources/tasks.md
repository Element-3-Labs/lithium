## 1. Server

- [x] 1.1 Migration: the sources table, the former source as its first row, definitions per source, the `indexer_catalog` view. Tried on a database with a source and sites.
- [x] 1.2 Each source refreshed with its own error; added sites follow the catalog's version.
- [x] 1.3 `GET`/`POST /indexers/sources`, `PUT`/`DELETE /indexers/sources/{id}`, in the activity log; tests in `tests/it/indexer_catalog.rs`.

## 2. Web

- [x] 2.1 Site definitions lists the sources with Edit and Remove, and adds one; "Add a site" asks for the first.
- [x] 2.2 `apps/web/tests/e2e/indexer-catalog.mjs` adds, changes and removes sources.

## 3. Words

- [x] 3.1 Website: the Indexers guide, the catalog, the automation page. `docs/PRD.md`.
