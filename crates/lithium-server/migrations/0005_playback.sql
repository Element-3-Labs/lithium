-- Normalized ffprobe output (JSON), filled on first request. A changed file gets a new row.
ALTER TABLE media_files ADD COLUMN probe TEXT;

CREATE TABLE user_item_state (
    user_id        INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    item_id        INTEGER NOT NULL REFERENCES items (id) ON DELETE CASCADE,
    -- Resume position in seconds; 0 when not started or finished.
    position       REAL NOT NULL DEFAULT 0,
    watched        INTEGER NOT NULL DEFAULT 0,
    play_count     INTEGER NOT NULL DEFAULT 0,
    last_played_at TEXT,
    PRIMARY KEY (user_id, item_id)
);

CREATE INDEX user_item_state_continue ON user_item_state (user_id, last_played_at)
    WHERE position > 0 AND watched = 0;
