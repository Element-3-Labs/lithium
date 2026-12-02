# Design

## Context

Two calls cover every indexer read today:
- `api/indexers.rs::search_all` serves user searches, the monitor's searches, RSS for wanted titles and streaming libraries, and the availability checks;
- `check` runs the Test button.

Both call `acquire/indexer.rs`: `params` builds the Torznab query from `Caps`, `fetch` goes through `access::get` (credentials, challenge solver, 429 handling), and `parse_feed` turns the XML into `Release`s. Budgets (`acquire/budget.rs`) are keyed by indexer id. Grabs fetch `.torrent` links through `access::get` with the indexer's `Auth`, sending credentials only to its host.

The `indexers` table holds `kind` (`torznab` | `newznab`), `url`, `api_key`, `username`, `password`, `cookie`, `categories`, `caps`, `priority`, `enabled`, `searches_per_hour` and the seeding rules.

Cardigann definitions (Jackett's and Prowlarr's YAML files) declare:
- `id`, `name`, `description`, `language` and `type`;
- `links`;
- `caps`: category mappings and search modes with their parameters;
- `settings`: typed fields;
- `login`: method, path, inputs, error selectors, a test path;
- `search`: paths, inputs, keyword filters, `rows` and `fields` with `selector`, `attribute`, `filters`, `optional`, `default`, `text`;
- `download`: selectors to find the link on a details page.

Values are Go `text/template` strings, such as `{{ .Keywords }}`, `{{ if .Config.x }}…{{ else }}…{{ end }}` and `{{ re_replace .Query.Keywords "a" "b" }}`.

## Goals / Non-Goals

**Goals:**
- Run the public and sign-in torrent sites whose definitions use the common subset of the format.
- Unknown constructs are found when a definition loads, never mid-search.
- Sites plug into the existing indexer paths: budgets, the challenge solver, de-duplication, the monitor and streaming.

**Non-Goals:**
- Full Go-template compatibility.
- JavaScript-rendered sites.
- Captcha solving beyond the existing challenge solver.

## Decisions

**1. An engine in the server, not a sidecar or the addon protocol.** It sits in a new `acquire/cardigann/` module:
- `definition.rs`: the serde model, plus a validation pass that returns "unsupported: <reason>";
- `template.rs`: the template subset;
- `filters.rs`: the filters;
- `search.rs`: building requests and reading rows;
- `login.rs`: sign-in;
- `catalog.rs`: the source, the list and the refresh.

*Alternatives:*
- Bundle Jackett as a sidecar: it's an external tool in disguise, and a .NET runtime.
- Build the §6.1 addon protocol first: it's larger and still needs someone to host a Cardigann addon.

**2. Dispatch on `IndexerKind::Cardigann` in `search_all` and `check`.**
- The definition's caps are converted to the existing `Caps` (search, movie, tv and audio modes with their parameters), so `params` still decides between id search and text search.
- The engine turns those Torznab-style params into the definition's inputs, and returns `Vec<Release>`.
- Everything after the fetch stays shared: de-duplication, budgets, `last_error`, judging.

*Alternative:* a trait object per kind. That's one more layer for two cases; a `match` is enough.

**3. The template subset is our own small interpreter.** It supports:
- variables `.Keywords`, `.Query.*`, `.Config.*`, `.Categories`, `.Today.Year` and `.Result.*` (fields read earlier);
- `if`, `else if`, `else`, `end` with `and`, `or`, `not`, `eq` and `ne`;
- `range` over categories;
- the functions `re_replace`, `join`, `replace`, `trim`, `lower`, `upper` and `urlencode`.

Anything else marks the definition unsupported when it loads. Definitions are untrusted data: there are no loops beyond `range` over a finite list, and the output is capped at 64 KB.

*Alternative:* a Go-template crate (e.g. `gtmpl`). It's unmaintained, and its errors only show at render time.

**4. Filters are a fixed table.** It covers:
- `replace`, `re_replace`, `regexp`, `split`, `trim`, `prepend`, `append`, `tolower`, `toupper`, `urldecode`, `urlencode`, `querystring`;
- `dateparse`, `timeago`, `fuzzytime`;
- `diacritics`, `validfilename`, `validate`, `andmatch`, `strdump`.

An unknown filter makes the definition unsupported. Regular expressions use the `regex` crate (linear time) with a size limit. Go's regex syntax is close enough; patterns that use backreferences or lookaround fail validation and are reported.

**5. HTML through `scraper` (CSS selectors), JSON through `serde_json`.** For JSON, a dotted path is walked by hand (`rows.selector` with `$`-relative fields, `attribute` unused). Bodies are capped at 8 MB.

**6. Sizes, dates and categories are normalized as the format defines them.**
- Sizes: "1.2 GiB", "700 MB", bytes.
- Dates: `dateparse` with Go layouts translated to `chrono`-free parsing via a small layout mapper; `timeago` handles "3 hours ago".
- Categories: `caps.categorymappings` map site category ids to the standard Newznab ids, which drive kind detection.

`release::parse` runs on titles as for feeds. Info hashes come from the `infohash` field or from the magnet link.

**7. Requests use `access::get`.**
- The definition's first link is the base; alternates are tried when the first is unreachable.
- Session cookies from the sign-in live in memory per indexer, like the challenge clearances. They are persisted in `indexers.cookie` only when the definition's sign-in is the `cookie` method.
- Only the definition's link hosts get the session. Download links on other hosts get none, which matches the feed rule.

**8. Download resolution at grab time.** When the definition has a `download` block, the release's `download` holds the details URL, marked to be resolved. `torrents.rs` calls `cardigann::resolve_download(indexer_id, url)` before adding:
1. open the page with the site's session;
2. apply `download.selectors`, then `download.infohash` when present;
3. return the magnet or `.torrent` URL.

Streaming's `prepare_stream` takes the same path.

**9. Catalog source: a link to a folder.** Two forms are accepted:
- **A GitHub folder link** (`github.com/{owner}/{repo}/tree/{ref}/{path}`). It's listed with one contents API call, and each `.yml` is fetched from `raw.githubusercontent.com`. Files are cached by their git SHA, so a daily refresh downloads only the files that changed (one API call plus the changed files, within GitHub's anonymous limits).
- **A folder on the server** (an absolute path), for self-hosted copies.

A plain `https://…/x.yml` link adds that single definition to the list.

*Alternatives:*
- A repo zip download: it's large for repos that hold more than definitions.
- An index JSON format: no source publishes one.

**10. Storage.** One migration adds:
- `indexers.definition_id`, `indexers.definition` (the YAML text in use) and `indexers.settings` (JSON). Secret fields are stored like `password` and never returned; the API reports `<name>_set`.
- `indexer_definitions(id, sha, yaml, name, description, language, type, supported, reason, fetched_at)`: the cached catalog.
- Two settings rows: `definitions_source`, and the last refresh's time and error.

`url` holds the site's first link, for display. `api_key` stays null.

**11. The daily refresh** runs in the existing `acquire` background loop, like the catalog and availability tasks: once on startup when stale, then every 24 hours. An added site whose definition changed takes the new YAML only if it still validates. Otherwise it keeps the old one and records the reason in `last_error`.

**12. UI** (`pages/server/[key]/settings/indexers.tsx`):
- **"Add a site"** opens a dialog:
  - with no source set, it shows the definitions-link field;
  - otherwise, a search box and a list (name, type badge, language; unsupported entries dimmed with their reason);
  - choosing an entry shows the form generated from its settings (Input, password Input, Switch, Choice, info text), then Test and Add.
- **The definitions link** is also editable in the Advanced section of the page. "Add feed" stays for Torznab and Newznab.
- Everything is reachable with a D-pad: the list rows are buttons, and focus moves to the form on choose and back on Back.

## Risks / Trade-offs

- **[Format drift: Jackett and Prowlarr extend the format]** → The validator reports unsupported constructs with names. Tests run the engine on a corpus of fixture definitions written for the tests: only synthetic sites, no real definitions in the repo.
- **[Go regex and layout incompatibilities]** → Reported at load ("unsupported: regex lookahead"), never as wrong results.
- **[Sites change their HTML]** → The daily refresh picks up fixed definitions. `last_error` shows failing selectors ("no rows matched").
- **[GitHub API rate limit, 60 requests an hour anonymously]** → The refresh uses one listing call per day and raw files for content. On a 403 from the API, the last good list stays.
- **[Untrusted definitions issue requests]** → Only to the definition's own hosts and the links its pages name, through the same client, timeouts and budgets. The admin chose the source, and only admins can set it.
- **[Scope creep in the template language]** → It's a fixed subset, and anything else is unsupported. Widening it is a later change driven by which definitions people need.

## Migration Plan

The migration is additive (new columns and a new table); existing feeds are untouched. Rollback: older servers ignore the `cardigann` rows only if they don't read them. `IndexerKind` decoding would fail, so a downgrade requires deleting site indexers first. This is noted in the release notes.

## Open Questions

- How many of the definitions in a typical public source the first subset runs. This is measured once the validator exists; it steers which constructs come next, without changing this design.
