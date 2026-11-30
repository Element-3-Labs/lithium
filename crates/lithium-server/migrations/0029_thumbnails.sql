-- Seek preview thumbnails: JPEG sheets of tiles in data_dir/thumbnails/<file_id>/sheetNNN.jpg.
CREATE TABLE thumbnails (
    file_id    INTEGER PRIMARY KEY REFERENCES media_files (id) ON DELETE CASCADE,
    -- ready | failed
    state      TEXT NOT NULL,
    -- Seconds between tiles.
    interval   INTEGER NOT NULL DEFAULT 0,
    width      INTEGER NOT NULL DEFAULT 0,
    height     INTEGER NOT NULL DEFAULT 0,
    columns    INTEGER NOT NULL DEFAULT 0,
    rows       INTEGER NOT NULL DEFAULT 0,
    -- Tiles in all sheets; clients clamp the tile index to it.
    count      INTEGER NOT NULL DEFAULT 0,
    sheets     INTEGER NOT NULL DEFAULT 0,
    error      TEXT,
    created_at TEXT NOT NULL
);
