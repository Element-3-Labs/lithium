-- 0070 counted an IMDb score from an NFO file as scored by OMDb: those titles would wait 30 days
-- for their Rotten Tomatoes score. Titles it marked (60 days back) without one are asked now.
UPDATE items SET omdb_checked_at = NULL
WHERE omdb_checked_at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-59 days')
  AND NOT EXISTS (SELECT 1 FROM json_each(items.scores) s
                  WHERE json_extract(s.value, '$.source') = 'rotten_tomatoes');
