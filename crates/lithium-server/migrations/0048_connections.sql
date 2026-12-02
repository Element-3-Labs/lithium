-- Other media apps Lithium syncs from, one way (Plex, Sonarr, Radarr, Lidarr).
CREATE TABLE app_connections (
    id           INTEGER PRIMARY KEY,
    kind         TEXT NOT NULL CHECK (kind IN ('plex', 'sonarr', 'radarr', 'lidarr')),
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

-- A Plex person and the Lithium account their state goes to (none: not synced).
CREATE TABLE app_connection_users (
    connection_id INTEGER NOT NULL REFERENCES app_connections (id) ON DELETE CASCADE,
    external_id   TEXT NOT NULL,
    external_name TEXT NOT NULL,
    user_id       INTEGER REFERENCES users (id) ON DELETE SET NULL,
    PRIMARY KEY (connection_id, external_id)
);

-- What a connection already applied, by external key: re-runs only apply what changed.
CREATE TABLE app_sync_marks (
    connection_id INTEGER NOT NULL REFERENCES app_connections (id) ON DELETE CASCADE,
    key           TEXT NOT NULL,
    value         TEXT NOT NULL,
    PRIMARY KEY (connection_id, key)
);

-- Each person's own rating of a title, 0–10.
CREATE TABLE user_ratings (
    user_id  INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    item_id  INTEGER NOT NULL REFERENCES items (id) ON DELETE CASCADE,
    rating   REAL NOT NULL CHECK (rating >= 0 AND rating <= 10),
    rated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, item_id)
);
