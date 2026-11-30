-- Albums on the wanted list (MusicBrainz release groups). SQLite cannot change a CHECK, so the
-- table is rebuilt; migrations run with foreign keys off (see db::open), so episodes, downloads
-- and grab history keep pointing at their entries.
CREATE TABLE wanted_new (
    id                 INTEGER PRIMARY KEY,
    library_id         INTEGER NOT NULL REFERENCES libraries (id) ON DELETE CASCADE,
    kind               TEXT NOT NULL CHECK (kind IN ('movie', 'show', 'album')),
    -- tmdb for movies, tvmaze for shows, musicbrainz for albums.
    provider           TEXT NOT NULL,
    provider_id        TEXT NOT NULL,
    title              TEXT NOT NULL,
    year               INTEGER,
    external_ids       TEXT NOT NULL DEFAULT '{}',
    poster_url         TEXT,
    quality_profile_id INTEGER REFERENCES quality_profiles (id) ON DELETE SET NULL,
    -- Shows: all | future | none. Movies and albums: all | none.
    monitor            TEXT NOT NULL DEFAULT 'all',
    added_at           TEXT NOT NULL,
    refreshed_at       TEXT,
    cinema_date        TEXT,
    digital_date       TEXT,
    physical_date      TEXT,
    -- Albums: the artist's name.
    artist             TEXT,
    UNIQUE (kind, provider, provider_id)
);
INSERT INTO wanted_new (id, library_id, kind, provider, provider_id, title, year, external_ids, poster_url,
                        quality_profile_id, monitor, added_at, refreshed_at, cinema_date, digital_date, physical_date)
SELECT id, library_id, kind, provider, provider_id, title, year, external_ids, poster_url,
       quality_profile_id, monitor, added_at, refreshed_at, cinema_date, digital_date, physical_date
FROM wanted;
DROP TABLE wanted;
ALTER TABLE wanted_new RENAME TO wanted;

INSERT OR IGNORE INTO quality_profiles (name, qualities, cutoff, created_at) VALUES
    ('Music: Lossless', '["flac","flac-24"]', 'flac', strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    ('Music: Any', '["mp3","aac","mp3-v0","mp3-320","flac","flac-24"]', 'flac', strftime('%Y-%m-%dT%H:%M:%SZ', 'now'));

-- Music libraries got the video default ("Any HD") when profiles were added; music needs its own.
UPDATE libraries SET quality_profile_id = (SELECT id FROM quality_profiles WHERE name = 'Music: Any')
WHERE kind = 'music'
  AND (quality_profile_id IS NULL OR quality_profile_id = (SELECT id FROM quality_profiles WHERE name = 'Any HD'));
