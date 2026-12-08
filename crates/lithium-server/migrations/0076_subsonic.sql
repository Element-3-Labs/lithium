-- Subsonic API (src/subsonic): each person's app password for music apps, sealed with the
-- server's secrets key (share::secrets), and the play queue those apps save.
CREATE TABLE subsonic_passwords (
    user_id      INTEGER PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    secret       TEXT NOT NULL,
    created_at   TEXT NOT NULL,
    last_used_at TEXT
);

CREATE TABLE subsonic_queues (
    user_id    INTEGER PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    -- JSON array of item ids, in order.
    items      TEXT NOT NULL,
    current    INTEGER,
    -- Milliseconds into `current`.
    position   INTEGER NOT NULL DEFAULT 0,
    changed_at TEXT NOT NULL,
    -- The client (`c`) that saved it.
    changed_by TEXT NOT NULL
);
