-- Listening histories each person linked (see scrobble): their account name there and their
-- token (ListenBrainz) or session key (Last.fm), sealed.
CREATE TABLE user_scrobblers (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('listenbrainz', 'lastfm')),
    name TEXT NOT NULL,
    secret TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    last_error TEXT,
    last_ok_at TEXT,
    -- The past plays import: running now, and what the last one did.
    importing INTEGER NOT NULL DEFAULT 0,
    imported_at TEXT,
    import_added INTEGER,
    import_missing INTEGER,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
    PRIMARY KEY (user_id, kind)
);

-- Plays and loves waiting to be sent; a play goes once to each service (`play_id`).
CREATE TABLE scrobble_queue (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('scrobble', 'love', 'unlove')),
    item_id INTEGER NOT NULL,
    play_id INTEGER,
    played_at TEXT NOT NULL,
    tries INTEGER NOT NULL DEFAULT 0,
    due_at TEXT NOT NULL,
    UNIQUE (kind, play_id)
);
CREATE INDEX scrobble_queue_due ON scrobble_queue (due_at);

-- Listens already imported (time|artist|title), so an import never adds one twice.
CREATE TABLE scrobble_imports (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    key TEXT NOT NULL,
    PRIMARY KEY (user_id, kind, key)
) WITHOUT ROWID;
