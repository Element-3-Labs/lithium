-- What downloads brought in, waiting to be told: a show's episodes together once its downloads go
-- quiet. Kept apart from downloads and wanted, which can be gone by then.
CREATE TABLE downloads_told_pending (
    wanted_id INTEGER NOT NULL,
    title     TEXT NOT NULL,
    -- NULL: a movie. With no episode: a season pack.
    season    INTEGER,
    episode   INTEGER,
    -- The episode's title.
    name      TEXT,
    at        TEXT NOT NULL
);
-- The same episode imported twice is told once.
CREATE UNIQUE INDEX downloads_told_pending_part
    ON downloads_told_pending (wanted_id, coalesce(season, -1), coalesce(episode, -1));
