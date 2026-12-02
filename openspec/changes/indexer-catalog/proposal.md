# Proposal

## Why

Today Lithium only reads Torznab and Newznab feeds. To search a site like a public torrent tracker, a user must install, run and wire up Prowlarr or Jackett. That's the multi-product setup Lithium exists to remove (PRD §1, G4). Admins want to pick a site from a list in Lithium's own settings, with nothing else to install, while the core stays content-neutral (PRD G-principle "No bundled content sources", §6).

## What Changes

- **A built-in Cardigann engine.** Cardigann is the YAML site-definition format Jackett and Prowlarr use. It's a generic protocol interpreter, like the Torznab client, and holds no site knowledge. A definition describes:
  - the site's links;
  - its search paths and inputs;
  - how to read result rows (HTML selectors or JSON paths, with filters);
  - its categories;
  - its settings;
  - optionally, a sign-in form.
- **A definitions source, set once by an admin, with no default.** It is one link to a folder of Cardigann YAML files. Lithium lists the folder, keeps a cached copy of the list, and refreshes it daily. The repo ships no definitions and no link.
- **"Add a site" in Settings → Indexers.** The admin:
  1. searches the list (name, description, language, public or private);
  2. picks a site;
  3. fills the settings the definition declares (a form generated from them);
  4. tests it and adds it.

  Definitions the engine can't run are shown as unsupported, with the reason.
- **A site is an indexer like any other**, with the new kind `cardigann`. It works everywhere indexers work today:
  - search, including id searches when the definition supports them;
  - RSS (a search with no keywords);
  - Test;
  - priority, categories, enabled, search budgets and seeding rules;
  - the challenge solver;
  - streaming libraries.
- **Each added site keeps its definition.** It keeps working when the source is unreachable, and is updated when the source has a newer version of the same site.
- **Sign-in:** sites whose definition has a sign-in form (form or POST login with fields, or a cookie) can be signed into. The username, password and cookie stay write-only, like the existing indexer credentials.
- **Downloads:** a release whose definition says to open its details page for the magnet or `.torrent` link is resolved when it's grabbed or streamed.
- **PRD update:** §6.2 lists the Cardigann engine among the built-in generic connectors, next to Torznab and Newznab. §6.3 drops the separate "Cardigann-definition indexer addon". The rule stays: no definitions and no source links ship with the core.

## Non-goals

- Shipping any site definition, definitions link or suggested source in the repo, docs or UI copy.
- Sites behind picture captchas or two-factor sign-in (they stay a job for Prowlarr or Jackett, through their Torznab feeds).
- Indexers that Jackett or Prowlarr implement in code instead of YAML.
- Usenet definitions (Cardigann is torrent-only); Newznab stays as is.
- The general addon protocol (§6.1: manifests, catalog/stream/meta resources); this change only covers indexers.
- Editing definitions inside Lithium.

## Capabilities

### New Capabilities
- `indexer-catalog`: the definitions source, the site list and its refresh, adding a site from a definition with its settings, the Cardigann engine (search, rows, filters, categories, sign-in, download resolution), and what makes a definition unsupported.

### Modified Capabilities
- `indexers`: "Indexer configuration" adds the `cardigann` kind (a definition and its settings instead of a URL and an API key). "Release search" and "Indexer credentials" cover sites as well as feeds. The core still ships no indexer definitions, and now no definitions source either.

## Impact

- **Server** (`crates/lithium-server`):
  - a new `acquire/cardigann/` module: definition model, template subset, selectors and filters, row parsing, sign-in, download resolution;
  - `acquire/indexer.rs` and `api/indexers.rs`: dispatch by kind in `search_all` and `check`, plus new catalog endpoints;
  - `acquire/torrents.rs` and `access.rs`: resolving a details-page download;
  - a migration: indexer `definition_id`, `definition`, `settings`, and the catalog settings.
- **New dependencies:** a YAML parser (`serde_yaml_ng`) and an HTML selector library (`scraper`). `regex`, `reqwest` and `serde_json` are already used.
- **API:**
  - `GET /api/v1/indexers/catalog` (the site list; the source link is set through the indexer settings);
  - `GET /api/v1/indexers/catalog/{id}` (a site's settings form);
  - `POST /api/v1/indexers` accepts `kind: "cardigann"` with `definition_id` and `settings`.
  - Regenerate `packages/api-client`.
- **Web:** `pages/server/[key]/settings/indexers.tsx`: the definitions-link field, the "Add a site" picker, and the settings form generated from a definition. It must work with a D-pad.
- **Docs:** `docs/PRD.md` §6.2 and §6.3; the `indexers` spec.
- **PRD:** G4 (public and private trackers) and FR-6 (monitoring searches).
