-- Site definitions come from several sources the admin manages, not one (settings' former
-- `indexer_definitions_source`, kept here as the first one).
CREATE TABLE indexer_definition_sources (
    id           INTEGER PRIMARY KEY,
    -- A link to a folder of definitions or to one definition, or a folder on the server.
    url          TEXT NOT NULL UNIQUE,
    refreshed_at TEXT,
    -- Why the last refresh failed; its last list stays.
    error        TEXT,
    created_at   TEXT NOT NULL
);
INSERT INTO indexer_definition_sources (id, url, refreshed_at, error, created_at)
SELECT 1, value,
    (SELECT value FROM settings WHERE key = 'indexer_definitions_refreshed_at'),
    (SELECT value FROM settings WHERE key = 'indexer_definitions_error'),
    strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
FROM settings WHERE key = 'indexer_definitions_source' AND value IS NOT NULL;

CREATE TABLE indexer_definitions_new (
    id          TEXT NOT NULL,
    source_id   INTEGER NOT NULL REFERENCES indexer_definition_sources (id) ON DELETE CASCADE,
    sha         TEXT,
    yaml        TEXT NOT NULL,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    language    TEXT NOT NULL DEFAULT '',
    type        TEXT NOT NULL DEFAULT '',
    -- Why the engine can't run it; NULL: supported.
    unsupported TEXT,
    fetched_at  TEXT NOT NULL,
    PRIMARY KEY (id, source_id)
);
INSERT INTO indexer_definitions_new (id, source_id, sha, yaml, name, description, language, type, unsupported, fetched_at)
SELECT id, 1, sha, yaml, name, description, language, type, unsupported, fetched_at
FROM indexer_definitions WHERE EXISTS (SELECT 1 FROM indexer_definition_sources);
DROP TABLE indexer_definitions;
ALTER TABLE indexer_definitions_new RENAME TO indexer_definitions;
DELETE FROM settings WHERE key IN ('indexer_definitions_source', 'indexer_definitions_refreshed_at', 'indexer_definitions_error');

-- Each site once: when several sources define it, the first one added that this engine can run.
CREATE VIEW indexer_catalog AS
SELECT * FROM indexer_definitions AS d
WHERE d.source_id = (SELECT o.source_id FROM indexer_definitions AS o WHERE o.id = d.id
                     ORDER BY o.unsupported IS NOT NULL, o.source_id LIMIT 1);
