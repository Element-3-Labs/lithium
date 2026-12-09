-- Navidrome and Jellyfin, imported once: the kind's CHECK changes, so SQLite rebuilds the table
-- (foreign keys are off during migrations; the tables that reference it keep its name).
CREATE TABLE app_connections_new (
    id           INTEGER PRIMARY KEY,
    kind         TEXT NOT NULL CHECK (kind IN ('plex', 'sonarr', 'radarr', 'lidarr', 'jellyfin', 'navidrome')),
    name         TEXT NOT NULL,
    url          TEXT NOT NULL,
    -- The API key or token, sealed with the server's secrets key; never sent back.
    secret       TEXT,
    -- What syncs and where (see `connections::Options`).
    options      TEXT NOT NULL DEFAULT '{}',
    created_at   TEXT NOT NULL,
    last_sync_at TEXT,
    -- Counts and unmatched titles of the last run (JSON).
    last_result  TEXT,
    last_error   TEXT
);
INSERT INTO app_connections_new
    SELECT id, kind, name, url, secret, options, created_at, last_sync_at, last_result, last_error
      FROM app_connections;
DROP TABLE app_connections;
ALTER TABLE app_connections_new RENAME TO app_connections;

-- A Navidrome person's own password (sealed; never sent back): Subsonic reads each person's data
-- with their own sign-in.
ALTER TABLE app_connection_users ADD COLUMN secret TEXT;
