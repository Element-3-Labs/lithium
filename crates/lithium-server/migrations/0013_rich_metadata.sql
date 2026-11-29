-- Rich metadata: details, scores, cast and crew, refresh tracking.
ALTER TABLE items ADD COLUMN tagline TEXT;
-- Minutes.
ALTER TABLE items ADD COLUMN runtime INTEGER;
-- JSON list of studios (movies) or networks (shows).
ALTER TABLE items ADD COLUMN studios TEXT NOT NULL DEFAULT '[]';
-- JSON list of {source, value, max, votes}.
ALTER TABLE items ADD COLUMN scores TEXT NOT NULL DEFAULT '[]';
-- Set while a refresh is queued for the item: 'missing' or 'replace'.
ALTER TABLE items ADD COLUMN refresh_mode TEXT CHECK (refresh_mode IN ('missing', 'replace'));

-- Ratings, credits and scores are now fetched together: one status for all details.
ALTER TABLE items RENAME COLUMN rating_status TO details_status;
UPDATE items SET details_status = 'pending';

CREATE TABLE people (
    id           INTEGER PRIMARY KEY,
    name         TEXT NOT NULL,
    sort_name    TEXT NOT NULL,
    -- Provider URL of the photo; downloaded into `photo` on first view.
    photo_source TEXT,
    photo        TEXT,
    tmdb_id      TEXT,
    tvmaze_id    TEXT,
    tvdb_id      TEXT,
    imdb_id      TEXT,
    updated_at   TEXT NOT NULL
);
CREATE UNIQUE INDEX people_tmdb ON people (tmdb_id) WHERE tmdb_id IS NOT NULL;
CREATE UNIQUE INDEX people_tvmaze ON people (tvmaze_id) WHERE tvmaze_id IS NOT NULL;
CREATE UNIQUE INDEX people_tvdb ON people (tvdb_id) WHERE tvdb_id IS NOT NULL;
CREATE UNIQUE INDEX people_imdb ON people (imdb_id) WHERE imdb_id IS NOT NULL;

CREATE TABLE item_credits (
    item_id   INTEGER NOT NULL REFERENCES items (id) ON DELETE CASCADE,
    person_id INTEGER NOT NULL REFERENCES people (id) ON DELETE CASCADE,
    role      TEXT NOT NULL CHECK (role IN ('actor', 'director', 'writer', 'creator')),
    character TEXT NOT NULL DEFAULT '',
    position  INTEGER NOT NULL,
    PRIMARY KEY (item_id, person_id, role, character)
);
CREATE INDEX item_credits_person ON item_credits (person_id);
