-- Servers a local user was invited to as a friend (see api/federation.rs): their apps use the
-- token to talk to that server directly over iroh.
-- shortcut: the token is stored unencrypted; a full solution would encrypt it at rest.
CREATE TABLE connections (
    id          INTEGER PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    server_key  TEXT NOT NULL,
    server_name TEXT NOT NULL,
    public_name TEXT,
    token       TEXT NOT NULL,
    -- active | revoked
    status      TEXT NOT NULL DEFAULT 'active',
    error       TEXT,
    created_at  TEXT NOT NULL,
    checked_at  TEXT,
    UNIQUE (user_id, server_key)
);
