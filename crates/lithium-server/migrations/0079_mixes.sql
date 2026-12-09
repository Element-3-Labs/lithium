-- Radios ("mixes"): endless music picked by rules, kept in Radio libraries next to stations. A
-- radio is an item (kind 'mix'); its rules (JSON, see `radio::mix::MixRules`) are here.
CREATE TABLE mixes (
    item_id INTEGER PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
    rules   TEXT NOT NULL
);

-- Artists ListenBrainz finds similar to an artist (by MusicBrainz id): a JSON array of MusicBrainz
-- ids, kept 30 days; NULL when ListenBrainz couldn't be asked (tried again an hour later).
CREATE TABLE similar_artists (
    mbid       TEXT PRIMARY KEY,
    similar    TEXT,
    fetched_at TEXT NOT NULL
);
