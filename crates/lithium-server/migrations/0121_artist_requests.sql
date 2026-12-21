-- People can ask for an artist (MusicBrainz id): accepted, the artist is followed for their albums.
-- The kind's CHECK changes: SQLite rebuilds the table (foreign keys are off during migrations).
CREATE TABLE requests_new (
    id                INTEGER PRIMARY KEY,
    user_id           INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind              TEXT NOT NULL CHECK (kind IN ('movie', 'show', 'album', 'artist')),
    provider          TEXT NOT NULL,
    provider_id       TEXT NOT NULL,
    title             TEXT NOT NULL,
    year              INTEGER,
    artist            TEXT,
    poster_url        TEXT,
    message           TEXT,
    status            TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'refused')),
    -- Why it was refused.
    reason            TEXT,
    -- Movies, shows, albums: the wanted entry the request became (artists have none).
    wanted_id         INTEGER REFERENCES wanted (id) ON DELETE SET NULL,
    decided_by        INTEGER REFERENCES users (id) ON DELETE SET NULL,
    decided_at        TEXT,
    created_at        TEXT NOT NULL,
    -- When the person dismissed "Now available" for it.
    seen_at           TEXT,
    available_told_at TEXT
);
INSERT INTO requests_new (id, user_id, kind, provider, provider_id, title, year, artist, poster_url,
    message, status, reason, wanted_id, decided_by, decided_at, created_at, seen_at, available_told_at)
SELECT id, user_id, kind, provider, provider_id, title, year, artist, poster_url,
    message, status, reason, wanted_id, decided_by, decided_at, created_at, seen_at, available_told_at
FROM requests;
DROP TABLE requests;
ALTER TABLE requests_new RENAME TO requests;
CREATE UNIQUE INDEX requests_one_open ON requests (user_id, kind, provider, provider_id) WHERE status = 'pending';
CREATE INDEX requests_status ON requests (status, created_at);
