-- Content ratings (movies and shows) and kids profiles.
ALTER TABLE items ADD COLUMN content_rating TEXT;
-- Minimum age derived from the rating; NULL is unrated.
ALTER TABLE items ADD COLUMN min_age INTEGER;
-- 'manual' ratings are never replaced by providers.
ALTER TABLE items ADD COLUMN rating_source TEXT CHECK (rating_source IN ('provider', 'manual'));
-- pending, done or failed (retried on the next metadata run).
ALTER TABLE items ADD COLUMN rating_status TEXT NOT NULL DEFAULT 'pending';

-- Kids profiles: the highest minimum age they may watch. Only for role 'user'.
ALTER TABLE users ADD COLUMN max_age INTEGER
    CHECK (max_age IS NULL OR (role = 'user' AND max_age BETWEEN 0 AND 21));
