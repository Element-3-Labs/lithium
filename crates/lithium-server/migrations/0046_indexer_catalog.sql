-- Sites run from Cardigann definitions (acquire/cardigann): a third indexer kind, with the
-- definition in use and the admin's values for its settings, and the catalog of definitions
-- from the source the admin set (none by default).

-- The kind's CHECK changes: SQLite rebuilds the table (foreign keys are off during migrations).
CREATE TABLE indexers_new (
    id                INTEGER PRIMARY KEY,
    name              TEXT NOT NULL,
    kind              TEXT NOT NULL CHECK (kind IN ('torznab', 'newznab', 'cardigann')),
    url               TEXT NOT NULL,
    api_key           TEXT,
    categories        TEXT NOT NULL DEFAULT '[]',
    enabled           INTEGER NOT NULL DEFAULT 1,
    priority          INTEGER NOT NULL DEFAULT 25,
    caps              TEXT NOT NULL DEFAULT '{}',
    last_error        TEXT,
    last_checked_at   TEXT,
    created_at        TEXT NOT NULL,
    username          TEXT,
    password          TEXT,
    cookie            TEXT,
    seed_ratio        REAL,
    seed_minutes      INTEGER,
    searches_per_hour INTEGER NOT NULL DEFAULT 60,
    -- Sites: the definition's id, its YAML (kept, so the site works without the source), and
    -- the admin's values for its settings ({name: value}; secrets are never returned).
    definition_id     TEXT,
    definition        TEXT,
    settings          TEXT NOT NULL DEFAULT '{}'
);
INSERT INTO indexers_new (id, name, kind, url, api_key, categories, enabled, priority, caps, last_error,
    last_checked_at, created_at, username, password, cookie, seed_ratio, seed_minutes, searches_per_hour)
SELECT id, name, kind, url, api_key, categories, enabled, priority, caps, last_error,
    last_checked_at, created_at, username, password, cookie, seed_ratio, seed_minutes, searches_per_hour
FROM indexers;
DROP TABLE indexers;
ALTER TABLE indexers_new RENAME TO indexers;

-- The definitions from the source, refreshed daily. `sha` tells an unchanged file (git's blob id).
CREATE TABLE indexer_definitions (
    id          TEXT PRIMARY KEY,
    sha         TEXT,
    yaml        TEXT NOT NULL,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    language    TEXT NOT NULL DEFAULT '',
    type        TEXT NOT NULL DEFAULT '',
    -- Why the engine can't run it; NULL: supported.
    unsupported TEXT,
    fetched_at  TEXT NOT NULL
);
