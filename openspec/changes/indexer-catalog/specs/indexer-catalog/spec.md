## Purpose
Lets an admin add torrent sites as indexers from a list in Lithium's settings. Each site is run from a Cardigann site definition taken from a source the admin chooses, with no indexer proxy to install and no definitions in the core.

## ADDED Requirements

### Requirement: Definitions source
Admins SHALL be able to set one definitions source: a link to a folder of Cardigann YAML definitions. There SHALL be no default, and none SHALL be suggested.

When a source is set or changed, Lithium SHALL:
- fetch its list of definitions and parse each;
- keep the list, so the catalog shows even while the source is unreachable;
- refresh it once a day.

An unreachable source or an unreadable list SHALL be reported with its reason, and the last good list SHALL stay. Removing the source SHALL empty the catalog and keep the sites already added.

#### Scenario: Set the source
- **WHEN** an admin sets a definitions link to a folder of 300 definitions
- **THEN** the catalog lists them, each with its name, description, language and type (public, semi-private or private)

#### Scenario: Source unreachable
- **WHEN** the daily refresh can't reach the source
- **THEN** the catalog keeps the last list, and the settings page says when it was last refreshed and why the refresh failed

#### Scenario: No source
- **WHEN** no definitions source is set
- **THEN** "Add a site" asks for a definitions link first, and suggests none

### Requirement: Site catalog
`GET /api/v1/indexers/catalog` SHALL list the source's definitions, for admins only. Each entry SHALL have:
- its id, name, description, language and type;
- whether it is already added;
- whether the engine supports it, with the reason when it doesn't.

`GET /api/v1/indexers/catalog/{id}` SHALL return the settings the definition declares, as typed fields (text, password, checkbox, select with options, information), each with its default.

A definition SHALL be unsupported when it uses something the engine doesn't run. That includes a picture captcha, an unknown filter or template function, and an unknown response type. An unsupported definition SHALL be listed but SHALL NOT be addable.

#### Scenario: Unsupported definition
- **WHEN** a definition's sign-in requires a picture captcha
- **THEN** the catalog lists it as unsupported, says why, and adding it is refused

### Requirement: Adding a site
Admins SHALL add a site by choosing a catalog entry, filling its settings and saving. Saving SHALL validate the settings against the definition: required fields set, and select values among the options.

The site SHALL keep a copy of its definition, so it works without the source. Secret settings (password and cookie fields) SHALL be write-only, as indexer credentials are. When a refresh brings a newer version of an added site's definition, the site SHALL use it from then on, and keep its settings where the new version still declares them.

#### Scenario: Add a site with a sign-in
- **WHEN** an admin adds a private site whose definition has a form sign-in, entering a username and password
- **THEN** Lithium signs in and the test succeeds, and the site's response shows `password_set: true` without the password

#### Scenario: Definition updated
- **WHEN** the source publishes a fixed version of an added site's definition
- **THEN** after the next refresh, searches on that site use the fixed version

### Requirement: Site searches
A search on a site SHALL follow its definition:
- the paths and inputs for the search mode;
- the keywords, after the definition's keyword filters;
- the site's categories mapped from the standard ones asked for.

Results SHALL be read from the site's answer, HTML or JSON, with the definition's row and field selectors and filters. Each result becomes a release with title, details link, download (magnet or `.torrent`), size, seeders, peers, publish date, categories and info hash when known.

A search with no keywords SHALL return the site's latest releases (its RSS). Rows that lack a title or a download SHALL be skipped. A site answering with a page that isn't results, such as a sign-in page or an error page, SHALL fail that site's search with a short reason.

#### Scenario: JSON site
- **WHEN** a site answering in JSON is searched for "The Matrix 1999"
- **THEN** each result has its title, magnet link, info hash, size, seeders and date, and is parsed like any release

#### Scenario: Latest releases
- **WHEN** the monitor reads RSS from a site
- **THEN** it gets the site's latest releases, and they reach wanted titles and streaming libraries as feed releases do

### Requirement: Site access
A site's requests SHALL go only to its definition's links, or to the links its answers name for downloads. They SHALL use:
- the server's HTTP client and the challenge solver, as feeds do;
- its search budget and rest-after-failure, as feeds do.

A sign-in SHALL happen before the first search when the definition requires it, and again when an answer shows the session ended. Each search SHALL be bounded by the same timeout as feeds.

A definition SHALL NOT run code. Its templates, filters and regular expressions SHALL be bounded in time and size, and a page or JSON answer over the size limit SHALL fail the search.

#### Scenario: Session expired
- **WHEN** a signed-in site answers a search with its sign-in page
- **THEN** Lithium signs in again and retries the search once

#### Scenario: Behind a challenge
- **WHEN** a site answers with an anti-bot challenge and a solver is set
- **THEN** the solver's cookies are used, and the search succeeds

### Requirement: Download resolution
When a release's download is a page that the definition says to open for the actual link, Lithium SHALL open it with the site's session, take the magnet or `.torrent` link it names, and use that link to grab or stream. A page without one SHALL fail the grab with a short reason.

#### Scenario: Magnet on the details page
- **WHEN** a release from a site whose results only link to details pages is grabbed
- **THEN** Lithium opens the details page, takes its magnet link, and the download starts
