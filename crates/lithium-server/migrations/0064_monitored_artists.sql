-- Artists followed for new albums: a daily check adds their albums to the wanted list.
CREATE TABLE monitored_artists (
    id                 INTEGER PRIMARY KEY,
    library_id         INTEGER NOT NULL REFERENCES libraries (id) ON DELETE CASCADE,
    -- MusicBrainz artist id.
    mbid               TEXT NOT NULL UNIQUE,
    name               TEXT NOT NULL,
    quality_profile_id INTEGER REFERENCES quality_profiles (id) ON DELETE SET NULL,
    -- all: every album of theirs; future: those released since they were added.
    monitor            TEXT NOT NULL DEFAULT 'future' CHECK (monitor IN ('all', 'future')),
    added_at           TEXT NOT NULL,
    checked_at         TEXT
);
