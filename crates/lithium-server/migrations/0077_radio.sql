-- Radio libraries: web radio stations, picked from a station directory or entered by hand.

-- The kind's CHECK changes: SQLite rebuilds the table (foreign keys are off during migrations).
CREATE TABLE libraries_new (
    id                  INTEGER PRIMARY KEY,
    name                TEXT NOT NULL,
    kind                TEXT NOT NULL CHECK (kind IN ('movies', 'shows', 'music', 'other', 'radio')),
    created_at          TEXT NOT NULL,
    last_scan_at        TEXT,
    last_scan_error     TEXT,
    artwork_storage     TEXT NOT NULL DEFAULT 'cache'
        CHECK (artwork_storage IN ('cache', 'media', 'none')),
    artwork_quality     INTEGER DEFAULT 85
        CHECK (artwork_quality IS NULL OR artwork_quality BETWEEN 40 AND 100),
    write_nfo           INTEGER NOT NULL DEFAULT 0,
    quality_profile_id  INTEGER REFERENCES quality_profiles (id),
    replace_upgrades    INTEGER NOT NULL DEFAULT 0,
    movie_template      TEXT,
    episode_template    TEXT,
    last_deep_scan_at   TEXT,
    check_every_minutes INTEGER,
    allow_downloads     INTEGER NOT NULL DEFAULT 1,
    source              TEXT NOT NULL DEFAULT 'folders' CHECK (source IN ('folders', 'indexers')),
    catalog_lists       INTEGER NOT NULL DEFAULT 1,
    catalog_rss         INTEGER NOT NULL DEFAULT 1,
    indexer_ids         TEXT,
    icon                TEXT,
    languages           TEXT NOT NULL DEFAULT '[]'
);
INSERT INTO libraries_new SELECT id, name, kind, created_at, last_scan_at, last_scan_error,
    artwork_storage, artwork_quality, write_nfo, quality_profile_id, replace_upgrades,
    movie_template, episode_template, last_deep_scan_at, check_every_minutes, allow_downloads,
    source, catalog_lists, catalog_rss, indexer_ids, icon, languages
FROM libraries;
DROP TABLE libraries;
ALTER TABLE libraries_new RENAME TO libraries;

-- A station is an item (kind 'station') with its stream. `directory_id`: the station directory's
-- id (Radio Browser's stationuuid) when it was picked there.
CREATE TABLE stations (
    item_id      INTEGER PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
    url          TEXT NOT NULL,
    homepage     TEXT,
    logo_url     TEXT,
    country      TEXT,
    codec        TEXT,
    bitrate      INTEGER,
    directory_id TEXT
);
