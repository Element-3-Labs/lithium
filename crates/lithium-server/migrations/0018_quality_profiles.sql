-- What releases to accept, and when to stop upgrading.
CREATE TABLE quality_profiles (
    id              INTEGER PRIMARY KEY,
    name            TEXT NOT NULL UNIQUE,
    -- JSON list of allowed quality ids (see acquire::quality::LADDER).
    qualities       TEXT NOT NULL,
    cutoff          TEXT NOT NULL,
    -- JSON list of accepted audio languages (ISO 639-2); empty accepts any.
    languages       TEXT NOT NULL DEFAULT '[]',
    min_mb_per_hour INTEGER,
    max_mb_per_hour INTEGER,
    min_seeders     INTEGER NOT NULL DEFAULT 1,
    -- JSON [{term, score}] and [term].
    preferred       TEXT NOT NULL DEFAULT '[]',
    rejected        TEXT NOT NULL DEFAULT '[]',
    created_at      TEXT NOT NULL
);

INSERT INTO quality_profiles (name, qualities, cutoff, min_mb_per_hour, max_mb_per_hour, created_at) VALUES
    ('Any HD',
     '["hdtv-720p","webrip-720p","webdl-720p","bluray-720p","hdtv-1080p","webrip-1080p","webdl-1080p","bluray-1080p"]',
     'webdl-1080p', 300, 20000, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    ('1080p',
     '["webrip-1080p","webdl-1080p","bluray-1080p","remux-1080p"]',
     'bluray-1080p', 1000, 40000, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    ('4K',
     '["webdl-2160p","bluray-2160p","remux-2160p"]',
     'remux-2160p', 4000, 100000, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'));

-- The profile monitoring uses for a library's titles by default.
ALTER TABLE libraries ADD COLUMN quality_profile_id INTEGER REFERENCES quality_profiles (id);
UPDATE libraries SET quality_profile_id = (SELECT id FROM quality_profiles WHERE name = 'Any HD');
