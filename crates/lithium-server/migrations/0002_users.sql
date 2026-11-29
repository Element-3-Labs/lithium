CREATE TABLE users (
    id            INTEGER PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name  TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'user')),
    created_at    TEXT NOT NULL
);

-- Exactly one owner: a second insert with role 'owner' fails.
CREATE UNIQUE INDEX users_one_owner ON users (role) WHERE role = 'owner';

-- Device sessions. Only a SHA-256 hash of each token is stored.
CREATE TABLE sessions (
    id           INTEGER PRIMARY KEY,
    user_id      INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    token_hash   TEXT NOT NULL UNIQUE,
    created_at   TEXT NOT NULL,
    last_used_at TEXT NOT NULL
);

CREATE INDEX sessions_user_id ON sessions (user_id);
