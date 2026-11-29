-- Per-library artwork storage: 'cache' (server data folder), 'media' (next to the media files)
-- or 'none' (fetched from the provider when shown).
ALTER TABLE libraries ADD COLUMN artwork_storage TEXT NOT NULL DEFAULT 'cache'
    CHECK (artwork_storage IN ('cache', 'media', 'none'));
-- JPEG quality of stored artwork; NULL keeps the provider's originals.
ALTER TABLE libraries ADD COLUMN artwork_quality INTEGER DEFAULT 85
    CHECK (artwork_quality IS NULL OR artwork_quality BETWEEN 40 AND 100);
ALTER TABLE libraries ADD COLUMN write_nfo INTEGER NOT NULL DEFAULT 0;

-- Provider image URLs, kept in every mode so artwork can be fetched again.
ALTER TABLE items ADD COLUMN poster_remote TEXT;
ALTER TABLE items ADD COLUMN backdrop_remote TEXT;
-- Quality the stored copies were encoded at; NULL is the original.
ALTER TABLE items ADD COLUMN artwork_quality INTEGER;
-- Set when stored artwork (or a written NFO) must follow a changed library setting.
ALTER TABLE items ADD COLUMN artwork_pending INTEGER NOT NULL DEFAULT 0;

-- Every file Lithium writes into a library folder, with its content hash. Only these files,
-- and only while unchanged, are ever replaced or removed.
CREATE TABLE written_files (
    path       TEXT PRIMARY KEY,
    library_id INTEGER NOT NULL REFERENCES libraries (id) ON DELETE CASCADE,
    item_id    INTEGER REFERENCES items (id) ON DELETE SET NULL,
    kind       TEXT NOT NULL CHECK (kind IN ('poster', 'backdrop', 'nfo')),
    sha256     TEXT NOT NULL,
    written_at TEXT NOT NULL
);
CREATE INDEX written_files_item ON written_files (item_id);
