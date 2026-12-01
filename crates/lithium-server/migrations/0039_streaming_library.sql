-- Streaming libraries: movies or shows whose titles come from metadata and whose files come from
-- the server's indexers, streamed through the torrent engine (see acquire/catalog.rs,
-- acquire/availability.rs).

-- Where a library's titles come from: its folders (scanned), or the indexers (never scanned).
ALTER TABLE libraries ADD COLUMN source TEXT NOT NULL DEFAULT 'folders' CHECK (source IN ('folders', 'indexers'));
-- Streaming libraries: which catalog sources add titles.
ALTER TABLE libraries ADD COLUMN catalog_lists INTEGER NOT NULL DEFAULT 1;
ALTER TABLE libraries ADD COLUMN catalog_rss INTEGER NOT NULL DEFAULT 1;

-- A top-level item of a streaming library with no playable release: hidden everywhere.
ALTER TABLE items ADD COLUMN unavailable INTEGER NOT NULL DEFAULT 0;

-- The best release found for a streaming library's title, and when to look again.
CREATE TABLE availability (
    item_id       INTEGER PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
    state         TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'available', 'unavailable')),
    release_title TEXT,
    download      TEXT,
    info_hash     TEXT,
    size          INTEGER,
    quality       TEXT,
    seeders       INTEGER,
    indexer_id    INTEGER REFERENCES indexers (id) ON DELETE SET NULL,
    checked_at    TEXT,
    next_check_at TEXT NOT NULL,
    misses        INTEGER NOT NULL DEFAULT 0,
    -- Who added the title on demand: they see it while its first check runs.
    added_by      INTEGER REFERENCES users (id) ON DELETE SET NULL
);
CREATE INDEX availability_due ON availability (next_check_at);

-- Release names from RSS feeds already looked up in the metadata providers (empty provider: no match).
CREATE TABLE catalog_names (
    kind        TEXT NOT NULL,
    name        TEXT NOT NULL,
    year        INTEGER,
    provider    TEXT NOT NULL DEFAULT '',
    provider_id TEXT NOT NULL DEFAULT '',
    looked_at   TEXT NOT NULL,
    PRIMARY KEY (kind, name, year)
);

-- Searches the server makes on its own, per rolling hour.
ALTER TABLE indexers ADD COLUMN searches_per_hour INTEGER NOT NULL DEFAULT 60;

-- Downloads started to stream a streaming library's title: a cache, removed when idle.
ALTER TABLE downloads ADD COLUMN purpose TEXT NOT NULL DEFAULT 'download' CHECK (purpose IN ('download', 'stream'));
ALTER TABLE downloads ADD COLUMN item_id INTEGER REFERENCES items (id) ON DELETE SET NULL;
ALTER TABLE downloads ADD COLUMN last_played_at TEXT;
