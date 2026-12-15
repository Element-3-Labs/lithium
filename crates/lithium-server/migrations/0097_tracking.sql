-- Watch histories a person links (Trakt, Simkl, Letterboxd's diary): watched titles, ratings and
-- the watchlist go both ways (Letterboxd: read from its RSS feed).
CREATE TABLE user_trackers (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('trakt', 'simkl', 'letterboxd')),
    -- The account name there.
    name TEXT NOT NULL,
    -- Sealed tokens (JSON); empty for Letterboxd, which is read from its public feed.
    secret TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    -- When the last sync started: what changed here after it is sent next time.
    synced_at TEXT,
    last_error TEXT,
    -- What the last sync brought here and sent there.
    sync_added INTEGER,
    sync_sent INTEGER,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    PRIMARY KEY (user_id, kind)
);
