-- Optimized versions: copies converted ahead of time for phones or TVs, so playback needn't convert.
ALTER TABLE libraries ADD COLUMN optimize TEXT CHECK (optimize IN ('phone', 'tv'));

CREATE TABLE optimized_versions (
    id              INTEGER PRIMARY KEY,
    file_id         INTEGER NOT NULL REFERENCES media_files (id) ON DELETE CASCADE,
    target          TEXT NOT NULL CHECK (target IN ('phone', 'tv')),
    status          TEXT NOT NULL DEFAULT 'waiting'
                    CHECK (status IN ('waiting', 'making', 'ready', 'failed', 'not_needed', 'removed')),
    -- 'removed': an admin removed it, so a library kept optimized doesn't make it again.
    -- The library file's modified_at it was made from: a changed file is made again.
    source_modified INTEGER,
    size            INTEGER,
    -- Media info of the copy (JSON), and the library file's audio stream of each of its tracks.
    info            TEXT,
    audio           TEXT,
    error           TEXT,
    created_at      TEXT NOT NULL,
    UNIQUE (file_id, target)
);
