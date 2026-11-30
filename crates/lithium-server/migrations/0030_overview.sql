-- Server overview: media info read in the background, and a log of plays.
-- Why ffprobe couldn't read a file; set once, so the worker doesn't retry it.
ALTER TABLE media_files ADD COLUMN probe_error TEXT;

-- One play: a person watching an item in one sitting (reports less than 30 min apart).
CREATE TABLE plays (
    id            INTEGER PRIMARY KEY,
    user_id       INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    item_id       INTEGER NOT NULL REFERENCES items (id) ON DELETE CASCADE,
    started_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL,
    last_position REAL NOT NULL,
    duration      REAL NOT NULL,
    -- Time actually watched.
    seconds       REAL NOT NULL DEFAULT 0
);
CREATE INDEX plays_started ON plays (started_at);
CREATE INDEX plays_open ON plays (user_id, item_id, updated_at);
