-- Movies and shows Lithium fetches by itself (see acquire/monitor.rs).
CREATE TABLE wanted (
    id                 INTEGER PRIMARY KEY,
    library_id         INTEGER NOT NULL REFERENCES libraries (id) ON DELETE CASCADE,
    kind               TEXT NOT NULL CHECK (kind IN ('movie', 'show')),
    -- tmdb for movies, tvmaze for shows.
    provider           TEXT NOT NULL,
    provider_id        TEXT NOT NULL,
    title              TEXT NOT NULL,
    year               INTEGER,
    -- JSON object: provider name -> id.
    external_ids       TEXT NOT NULL DEFAULT '{}',
    poster_url         TEXT,
    -- NULL: the library's profile.
    quality_profile_id INTEGER REFERENCES quality_profiles (id) ON DELETE SET NULL,
    -- Shows: all | future | none. Movies: all | none.
    monitor            TEXT NOT NULL DEFAULT 'all',
    added_at           TEXT NOT NULL,
    -- When the episode list was last fetched (shows).
    refreshed_at       TEXT,
    UNIQUE (kind, provider, provider_id)
);

CREATE TABLE wanted_episodes (
    wanted_id INTEGER NOT NULL REFERENCES wanted (id) ON DELETE CASCADE,
    season    INTEGER NOT NULL,
    episode   INTEGER NOT NULL,
    title     TEXT,
    air_date  TEXT,
    monitored INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (wanted_id, season, episode)
);

-- What a download was grabbed for.
ALTER TABLE downloads ADD COLUMN wanted_id INTEGER REFERENCES wanted (id) ON DELETE SET NULL;
ALTER TABLE downloads ADD COLUMN season INTEGER;
-- JSON array of episode numbers; NULL with a season means a season pack.
ALTER TABLE downloads ADD COLUMN episodes TEXT;

-- Releases grabbed for a wanted entry, kept after their download is removed so they are never grabbed again.
CREATE TABLE grab_history (
    id         INTEGER PRIMARY KEY,
    wanted_id  INTEGER REFERENCES wanted (id) ON DELETE CASCADE,
    info_hash  TEXT,
    guid       TEXT,
    title      TEXT NOT NULL,
    grabbed_at TEXT NOT NULL
);
CREATE INDEX grab_history_hash ON grab_history (info_hash);
CREATE INDEX grab_history_guid ON grab_history (guid);
