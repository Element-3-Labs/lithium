-- More release rules: sizes per media type (MB; an episode's for shows), a minimum confidence,
-- waiting for a better release, a maximum age, required words, release groups, codecs and HDR.
ALTER TABLE quality_profiles ADD COLUMN movie_min_mb INTEGER;
ALTER TABLE quality_profiles ADD COLUMN movie_max_mb INTEGER;
ALTER TABLE quality_profiles ADD COLUMN episode_min_mb INTEGER;
ALTER TABLE quality_profiles ADD COLUMN episode_max_mb INTEGER;
ALTER TABLE quality_profiles ADD COLUMN album_min_mb INTEGER;
ALTER TABLE quality_profiles ADD COLUMN album_max_mb INTEGER;
ALTER TABLE quality_profiles ADD COLUMN min_confidence INTEGER NOT NULL DEFAULT 70;
ALTER TABLE quality_profiles ADD COLUMN delay_hours INTEGER NOT NULL DEFAULT 0;
ALTER TABLE quality_profiles ADD COLUMN max_age_days INTEGER;
-- JSON lists.
ALTER TABLE quality_profiles ADD COLUMN required TEXT NOT NULL DEFAULT '[]';
ALTER TABLE quality_profiles ADD COLUMN groups_preferred TEXT NOT NULL DEFAULT '[]';
ALTER TABLE quality_profiles ADD COLUMN groups_blocked TEXT NOT NULL DEFAULT '[]';
ALTER TABLE quality_profiles ADD COLUMN codecs_blocked TEXT NOT NULL DEFAULT '[]';
ALTER TABLE quality_profiles ADD COLUMN hdr_blocked TEXT NOT NULL DEFAULT '[]';

-- The per-hour limits become sizes, at the runtimes they assumed (110 min a movie, 45 an episode).
UPDATE quality_profiles SET
    movie_min_mb = min_mb_per_hour * 110 / 60,
    movie_max_mb = max_mb_per_hour * 110 / 60,
    episode_min_mb = min_mb_per_hour * 45 / 60,
    episode_max_mb = max_mb_per_hour * 45 / 60;
ALTER TABLE quality_profiles DROP COLUMN min_mb_per_hour;
ALTER TABLE quality_profiles DROP COLUMN max_mb_per_hour;

-- When the first fitting release below the cutoff appeared for a target, to wait for a better one.
-- target: '' for a movie or album, 'S1' for a season pack, 'S1E2' for episodes.
CREATE TABLE release_waits (
    wanted_id  INTEGER NOT NULL REFERENCES wanted (id) ON DELETE CASCADE,
    target     TEXT NOT NULL,
    first_seen TEXT NOT NULL,
    PRIMARY KEY (wanted_id, target)
);

-- A movie's original and alternative titles (TMDB), JSON list, for matching release names.
ALTER TABLE wanted ADD COLUMN alt_titles TEXT NOT NULL DEFAULT '[]';
