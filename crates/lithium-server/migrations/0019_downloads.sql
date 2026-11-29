-- Torrents handled by the embedded engine (librqbit keeps its own resume data in <data>/torrents).
CREATE TABLE downloads (
    id            INTEGER PRIMARY KEY,
    info_hash     TEXT NOT NULL UNIQUE,
    name          TEXT NOT NULL,
    -- Magnet link or .torrent URL, to add it again if the server stopped before the engine had it.
    source        TEXT NOT NULL,
    release_title TEXT,
    indexer_id    INTEGER REFERENCES indexers (id) ON DELETE SET NULL,
    size          INTEGER,
    -- queued, downloading, seeding, paused, completed (done seeding) or failed.
    state         TEXT NOT NULL DEFAULT 'queued',
    error         TEXT,
    added_at      TEXT NOT NULL,
    completed_at  TEXT
);
