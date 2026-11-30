-- Whether a person may ask for titles: not at all, for an admin to accept, or added at once.
ALTER TABLE users ADD COLUMN requests TEXT NOT NULL DEFAULT 'allowed'
    CHECK (requests IN ('none', 'allowed', 'auto'));

-- A title someone asked for. Accepted requests point at the wanted entry they became.
CREATE TABLE requests (
    id          INTEGER PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind        TEXT NOT NULL CHECK (kind IN ('movie', 'show', 'album')),
    provider    TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    title       TEXT NOT NULL,
    year        INTEGER,
    artist      TEXT,
    poster_url  TEXT,
    message     TEXT,
    status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'refused')),
    -- Why it was refused.
    reason      TEXT,
    wanted_id   INTEGER REFERENCES wanted (id) ON DELETE SET NULL,
    decided_by  INTEGER REFERENCES users (id) ON DELETE SET NULL,
    decided_at  TEXT,
    created_at  TEXT NOT NULL,
    -- When the person dismissed "Now available" for it.
    seen_at     TEXT
);
CREATE UNIQUE INDEX requests_one_open ON requests (user_id, kind, provider, provider_id) WHERE status = 'pending';
CREATE INDEX requests_status ON requests (status, created_at);
