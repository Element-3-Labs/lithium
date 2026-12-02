# Tasks

## 1. Definitions and validation
- [x] 1.1 Add the `serde_yaml_ng` and `scraper` dependencies. Write `acquire/cardigann/definition.rs`, the serde model of a definition: id, name, description, language, type, links, caps with category mappings and modes, settings, login, search with paths, inputs, keyword filters, rows and fields, and download. Verify with unit tests that parse fixture definitions written for the tests (synthetic sites only, under `tests/fixtures/cardigann/`): one HTML site, one JSON site, one with a form sign-in.
- [x] 1.2 `template.rs`, the template subset:
  - variables, if/else/end with and/or/not/eq/ne, range, and the listed functions;
  - parse-time errors for anything else;
  - a 64 KB output cap.

  Verify with unit tests for each construct, an unknown function, and the cap.
- [x] 1.3 `filters.rs`, the filter table (regex via `regex` with a size limit, dates and "ago" times, sizes). Verify with unit tests per filter, including Go date layouts and a rejected lookahead pattern.
- [x] 1.4 Validation: a definition is supported, or unsupported with a reason. The checks cover templates, filters, regexes, the response type, captcha sign-ins and unknown fields. Verify with tests on the fixtures, plus one unsupported case per reason.

## 2. Searching a site
- [x] 2.1 Migration `0046_indexer_catalog.sql`:
  - `indexers.definition_id`, `definition` and `settings`;
  - the `cardigann` kind;
  - the `indexer_definitions` table;
  - the source settings rows.

  Verify that `cargo nextest run` passes, and that existing indexers still list and search.
- [x] 2.2 `search.rs`:
  - Torznab-style params (from `indexer::params`) become the definition's paths, inputs and categories;
  - HTML rows go through `scraper`, JSON rows through dotted paths;
  - fields and filters become `Release`s (info hash from the field or the magnet);
  - an 8 MB body cap; a non-results page gives a short error.

  Verify with unit tests on fixture pages and JSON for each fixture definition.
- [x] 2.3 Dispatch in `search_all` and `check`, plus caps from the definition. A keyword-less search is the RSS, and Test runs one. Verify with tests in `tests/it/indexers.rs` against a local mock site serving the fixture pages:
  - search, the RSS feeding the monitor, id search falling back to text;
  - de-duplication with a Torznab mock;
  - the budget spent;
  - a broken page recorded in `last_error`.
- [x] 2.4 `login.rs`: the form, POST and cookie methods, error selectors, the test path, session cookies kept in memory per indexer, and one sign-in and retry when a search lands on the sign-in page. Verify with tests on a mock site with a sign-in: wrong password reported; session expiry triggers a new sign-in; cookies never sent to another host.
- [x] 2.5 Download resolution: `resolve_download` opens the details page and applies the download selectors. It's used by grabs in `torrents.rs` and by streaming. Verify with a test: grabbing a release from a details-only mock site starts the download from the page's magnet, and a page without a link fails with its reason.

## 3. Catalog and API
- [x] 3.1 `catalog.rs`:
  - the source forms (a GitHub folder via one contents call and raw files, cached by SHA; a server folder; a single `.yml` link);
  - parsing and validating every file into `indexer_definitions`;
  - the daily refresh in the acquire loop, keeping the last good list;
  - added sites move to newer valid versions.

  Verify with tests against a mock "GitHub" serving a listing and files: an unchanged SHA isn't refetched; an unreachable source keeps the list and reports the error; an updated definition reaches its added site.
- [x] 3.2 Endpoints:
  - `PUT /api/v1/indexers/settings` gets `definitions_source`;
  - `GET /api/v1/indexers/catalog` and `GET /api/v1/indexers/catalog/{id}` (admins only);
  - `POST` and `PATCH /api/v1/indexers` with `kind: "cardigann"`, `definition_id` and `settings` (validated against the definition; secret fields write-only with `<name>_set`; unsupported refused).

  Then `pnpm generate:api`. Verify with tests in `tests/it/indexers.rs` for each spec scenario of "Site catalog" and "Adding a site", and a non-admin refused.

## 4. Web UI
- [ ] 4.1 The definitions-link field (in "Add a site" when unset, and in Advanced), with the last refresh time and error. Verify with `pnpm typecheck` and a unit test of the link-form detection, if the client checks it.
- [ ] 4.2 The "Add a site" dialog:
  - search plus a list (name, type, language, already added; unsupported dimmed with the reason);
  - the settings form generated from the definition (text, password, checkbox, select, info);
  - Test and Add; site rows in the indexer list show their site name and an "Edit settings" form.

  Verify with `pnpm typecheck`, the web unit tests, and a D-pad pass (`/impeccable audit` on the page).
- [ ] 4.3 e2e `apps/web/tests/e2e/indexer-catalog.mjs` against a local mock source and site served by the script:
  - set the link, find the site, add it with its settings, Test;
  - a search shows its releases;
  - an unsupported site can't be added.

  Verify that it passes in Chrome (`BROWSERS=chrome`).

## 5. Docs
- [ ] 5.1 `docs/PRD.md`: §6.2 lists the Cardigann engine among the built-in generic connectors, with no definitions or source links in the core; §6.3 drops the separate Cardigann addon; G4 points to §6.2. Verify by review: no site names or source URLs appear anywhere in the repo (`git grep -i` for known tracker hosts returns nothing).
