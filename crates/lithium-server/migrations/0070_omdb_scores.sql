-- OMDb scores (IMDb, Rotten Tomatoes, Metacritic) come from a pass of their own: when a title
-- was last scored by OMDb (NULL: never), so titles missed during OMDb's daily limit are asked again.
ALTER TABLE items ADD COLUMN omdb_checked_at TEXT;
-- Titles that already have an OMDb score count as scored (asked again once 90 days old).
UPDATE items SET omdb_checked_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-60 days')
WHERE kind IN ('movie', 'show')
  AND EXISTS (SELECT 1 FROM json_each(items.scores) s
              WHERE json_extract(s.value, '$.source') IN ('imdb', 'rotten_tomatoes', 'metacritic'));

-- OMDb scores of titles no server item has (Discover, search, requests), by IMDb id.
CREATE TABLE provider_scores (
    imdb TEXT PRIMARY KEY,
    scores TEXT NOT NULL,
    fetched_at TEXT NOT NULL
);
